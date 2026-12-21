package com.netstar.launcher;

import android.Manifest;
import android.app.Activity;
import android.app.WallpaperInfo;
import android.app.WallpaperManager;
import android.content.BroadcastReceiver;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.graphics.PixelFormat;
import android.graphics.drawable.ColorDrawable;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.view.View;
import android.view.WindowManager;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Toast;
import android.window.OnBackInvokedCallback;
import android.window.OnBackInvokedDispatcher;

import com.netstar.common.Updater;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.ArrayList;
import java.util.List;

/**
 * NetStar Launcher as a single local WebView.
 *
 * <p>The screen is one HTML page in android/assets (index.html, style.css, theme.js, ui.js,
 * data.js). This activity hosts it and answers the WebView bridge (LauncherBridge). The app list
 * and icons live in AppCatalog and stay cached until a package changes.
 */
public class MainActivity extends Activity {

    private static final String NETSTAR_REMOTE_PACKAGE = "com.netstar.remote";
    private static final String NETSTAR_ADAPT_PACKAGE = "com.netstar.adapt";
    // The published NetStar Adapt APK still uses its Phone2Net package name, so the launcher
    // opens whichever of the two is installed.
    private static final String PHONE2NET_PACKAGE = "com.example.usbnetworkadapter";
    private static final String NETSTAR_REMOTE_RELEASES =
            "https://github.com/theskysanctum/netstar-remote/releases/latest";
    private static final String NETSTAR_ADAPT_RELEASES =
            "https://github.com/theskysanctum/netstar-adapt/releases/latest";
    private static final String ESCAPES_PACKAGE = "com.netstar.escapes";
    private static final String ESCAPES_RELEASES =
            "https://github.com/theskysanctum/netstar-escapes-android/releases/latest";

    static final String PREFS = "home";
    private static final String KEY_PINNED = "pinned_components";
    static final String KEY_PALETTE = "palette";
    private static final String HOME_URL = "file:///android_asset/index.html";
    private static final int REQUEST_NOTIFICATIONS = 501;
    private static final int TEST_NOTIFICATION_ID = 2001;

    private WebView webView;
    private SharedPreferences prefs;
    private AppCatalog catalog;
    private ExtensionCatalog extensions;
    private ExtensionCatalog.HiddenState hiddenState;
    private BroadcastReceiver packageReceiver;
    private boolean wallpaperModeKnown = false;
    private boolean escapesWallpaperActive = false;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        // An opaque black window is the default. With an Escapes live wallpaper the window
        // starts translucent so the wallpaper shows from the first frame.
        boolean startWithWallpaper = isEscapesWallpaperActive();
        if (startWithWallpaper) {
            getWindow().addFlags(WindowManager.LayoutParams.FLAG_SHOW_WALLPAPER);
            getWindow().setFormat(PixelFormat.TRANSLUCENT);
            getWindow().setBackgroundDrawable(new ColorDrawable(Color.TRANSPARENT));
        } else {
            getWindow().setFormat(PixelFormat.OPAQUE);
            getWindow().setBackgroundDrawable(new ColorDrawable(Color.BLACK));
        }
        prefs = getSharedPreferences(PREFS, Context.MODE_PRIVATE);
        catalog = new AppCatalog(this);
        extensions = new ExtensionCatalog(this);
        refreshExtensionState();
        Notifications.ensureChannel(this);

        // Installing, removing or updating any app drops the cached app list and icons.
        packageReceiver = new BroadcastReceiver() {
            @Override
            public void onReceive(Context context, Intent intent) {
                Updater.clearCache(MainActivity.this);
                catalog.invalidate();
                refreshExtensionState();
                refreshPage();
            }
        };
        IntentFilter packageFilter = new IntentFilter();
        packageFilter.addAction(Intent.ACTION_PACKAGE_ADDED);
        packageFilter.addAction(Intent.ACTION_PACKAGE_REMOVED);
        packageFilter.addAction(Intent.ACTION_PACKAGE_CHANGED);
        packageFilter.addAction(Intent.ACTION_PACKAGE_REPLACED);
        packageFilter.addDataScheme("package");
        if (Build.VERSION.SDK_INT >= 33) {
            registerReceiver(packageReceiver, packageFilter, Context.RECEIVER_NOT_EXPORTED);
        } else {
            registerReceiver(packageReceiver, packageFilter);
        }

        webView = new WebView(this);
        if (startWithWallpaper) {
            // A transparent hardware WebView keeps stale frames under scroll and dialogs.
            // Software drawing clears the whole view on every frame over the live wallpaper.
            webView.setLayerType(View.LAYER_TYPE_SOFTWARE, null);
            webView.setBackgroundColor(Color.TRANSPARENT);
        } else {
            webView.setBackgroundColor(Color.BLACK);
        }
        webView.setOverScrollMode(View.OVER_SCROLL_NEVER);
        webView.setVerticalScrollBarEnabled(false);
        webView.setHorizontalScrollBarEnabled(false);

        WebSettings settings = webView.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setAllowFileAccess(true);
        settings.setAllowContentAccess(false);
        settings.setAllowFileAccessFromFileURLs(false);
        settings.setAllowUniversalAccessFromFileURLs(false);
        settings.setSupportZoom(false);
        settings.setBuiltInZoomControls(false);
        settings.setDisplayZoomControls(false);
        settings.setCacheMode(WebSettings.LOAD_NO_CACHE);

        webView.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                return handleUrl(request.getUrl());
            }

            @Override
            @SuppressWarnings("deprecation")
            public boolean shouldOverrideUrlLoading(WebView view, String url) {
                return handleUrl(Uri.parse(url));
            }
        });
        webView.addJavascriptInterface(new LauncherBridge(this), "NetStar");

        setContentView(webView);
        wallpaperModeKnown = true;
        escapesWallpaperActive = startWithWallpaper;
        webView.loadUrl(HOME_URL);

        // Back never leaves the home screen. It closes an open dialog first, if there is one.
        if (Build.VERSION.SDK_INT >= 33) {
            getOnBackInvokedDispatcher().registerOnBackInvokedCallback(
                    OnBackInvokedDispatcher.PRIORITY_DEFAULT,
                    new OnBackInvokedCallback() {
                        @Override
                        public void onBackInvoked() {
                            handleBack();
                        }
                    });
        }
    }

    /** Only the local asset page stays in the WebView; links open in the phone's browser. */
    private boolean handleUrl(Uri uri) {
        if (uri == null) {
            return true;
        }
        String url = uri.toString();
        if (url.startsWith("file:///android_asset/")) {
            return false;
        }
        String scheme = uri.getScheme();
        if ("http".equals(scheme) || "https".equals(scheme)) {
            openUrlExternally(url);
        }
        return true;
    }

    private void handleBack() {
        if (webView == null) {
            return;
        }
        // The page closes the keyboard or a dialog first. If it has nothing to close, Back leaves
        // the launcher when it was opened as a normal app; as the home screen it stays put.
        webView.evaluateJavascript(
                "window.netstarHandleBack && window.netstarHandleBack()",
                new android.webkit.ValueCallback<String>() {
                    @Override
                    public void onReceiveValue(String handled) {
                        if (!"true".equals(handled) && !isHomeScreen()) {
                            finish();
                        }
                    }
                });
    }

    /** True when this activity is the phone's home screen, either by role or by launch intent. */
    private boolean isHomeScreen() {
        Intent launch = getIntent();
        if (launch != null && launch.hasCategory(Intent.CATEGORY_HOME)) {
            return true;
        }
        try {
            if (Build.VERSION.SDK_INT >= 29) {
                android.app.role.RoleManager roles = getSystemService(android.app.role.RoleManager.class);
                if (roles != null && roles.isRoleAvailable(android.app.role.RoleManager.ROLE_HOME)) {
                    return roles.isRoleHeld(android.app.role.RoleManager.ROLE_HOME);
                }
            }
            Intent home = new Intent(Intent.ACTION_MAIN);
            home.addCategory(Intent.CATEGORY_HOME);
            android.content.pm.ResolveInfo info = getPackageManager()
                    .resolveActivity(home, PackageManager.MATCH_DEFAULT_ONLY);
            return info != null && info.activityInfo != null
                    && getPackageName().equals(info.activityInfo.packageName);
        } catch (Exception error) {
            return false;
        }
    }

    @Override
    @SuppressWarnings("deprecation")
    public void onBackPressed() {
        handleBack();
    }

    private void refreshPage() {
        if (webView != null) {
            webView.post(new Runnable() {
                @Override
                public void run() {
                    if (webView != null) {
                        webView.evaluateJavascript(
                                "window.netstarOnResume && window.netstarOnResume()", null);
                    }
                }
            });
        }
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        refreshPage();
    }

    @Override
    protected void onResume() {
        super.onResume();
        refreshExtensionState();
        applyWallpaperMode();
        refreshPage();
        // A paired computer gets a live link again after a reboot or if Android stopped the service.
        LinkService.ensureStarted(this);
    }

    @Override
    public void onRequestPermissionsResult(int requestCode, String[] permissions, int[] grantResults) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults);
        refreshPage();
    }

    @Override
    protected void onDestroy() {
        if (packageReceiver != null) {
            try {
                unregisterReceiver(packageReceiver);
            } catch (Exception ignored) {
                // Already unregistered.
            }
            packageReceiver = null;
        }
        if (webView != null) {
            webView.removeJavascriptInterface("NetStar");
            webView.destroy();
            webView = null;
        }
        super.onDestroy();
    }

    // ---------------------------------------------------------------------------------------------
    // Helpers called by LauncherBridge
    // ---------------------------------------------------------------------------------------------

    AppCatalog catalog() {
        return catalog;
    }

    /**
     * Reads extension packages and hidden-app keys from installed providers, drops hidden apps
     * from the catalog, and removes hidden keys from the pinned Home list.
     */
    synchronized void refreshExtensionState() {
        if (extensions == null || catalog == null) {
            return;
        }
        ExtensionCatalog.HiddenState next = extensions.readHiddenState();
        boolean changed = hiddenState == null || !hiddenState.equals(next);
        hiddenState = next;
        if (changed) {
            catalog.setHiddenApps(next.packages, next.keys);
        }
        removeHiddenFromPinned(next);
    }

    private void removeHiddenFromPinned(ExtensionCatalog.HiddenState state) {
        List<String> pinned = readPinned();
        List<String> kept = new ArrayList<>();
        for (String key : pinned) {
            ComponentName component = ComponentName.unflattenFromString(key);
            if (component == null) {
                continue;
            }
            if (state.packages.contains(component.getPackageName())
                    || state.keys.contains(key)) {
                continue;
            }
            kept.add(key);
        }
        if (kept.size() != pinned.size()) {
            StringBuilder raw = new StringBuilder();
            for (String key : kept) {
                if (raw.length() > 0) {
                    raw.append('\n');
                }
                raw.append(key);
            }
            prefs.edit().putString(KEY_PINNED, raw.toString()).apply();
        }
    }

    /** Update targets: this launcher plus every installed extension or known NetStar app. */
    private JSONArray updateTargets() {
        JSONArray targets = new JSONArray();
        try {
            targets.put(new JSONObject()
                    .put("id", "launcher")
                    .put("title", "NetStar Launcher")
                    .put("package", getPackageName())
                    .put("repo", "theskysanctum/netstar-launcher")
                    .put("asset", "NetStarLauncher.apk"));
        } catch (Exception ignored) {
            // Not reachable.
        }
        JSONArray extensionTargets = extensions.updateTargets();
        for (int i = 0; i < extensionTargets.length(); i++) {
            JSONObject target = extensionTargets.optJSONObject(i);
            if (target == null || getPackageName().equals(target.optString("package", ""))) {
                continue;
            }
            targets.put(target);
        }
        return targets;
    }

    String checkUpdates(boolean force) {
        return Updater.checkAll(this, updateTargets(), force).toString();
    }

    String installUpdate(String packageName) {
        return Updater.install(this, updateTargets(), packageName).toString();
    }

    List<String> readPinned() {
        String raw = prefs.getString(KEY_PINNED, "");
        List<String> list = new ArrayList<>();
        if (raw == null || raw.isEmpty()) {
            return list;
        }
        for (String line : raw.split("\n")) {
            String key = line.trim();
            if (!key.isEmpty() && !list.contains(key)
                    && ComponentName.unflattenFromString(key) != null) {
                list.add(key);
            }
        }
        return list;
    }

    void writePinned(String joined) {
        List<String> clean = new ArrayList<>();
        if (joined != null) {
            for (String line : joined.split("\n")) {
                String key = line.trim();
                if (key.isEmpty() || clean.contains(key)) {
                    continue;
                }
                if (ComponentName.unflattenFromString(key) != null) {
                    clean.add(key);
                }
            }
        }
        StringBuilder raw = new StringBuilder();
        for (String line : clean) {
            if (raw.length() > 0) {
                raw.append('\n');
            }
            raw.append(line);
        }
        prefs.edit().putString(KEY_PINNED, raw.toString()).apply();
    }

    String getSavedPalette() {
        return prefs.getString(KEY_PALETTE, "");
    }

    void savePalette(String hex) {
        if (hex != null && hex.matches("^#[0-9a-fA-F]{6}$")) {
            prefs.edit().putString(KEY_PALETTE, hex.toLowerCase()).apply();
        }
    }

    boolean isPackageInstalled(String packageName) {
        if (packageName == null) {
            return false;
        }
        try {
            getPackageManager().getApplicationInfo(packageName, 0);
            return true;
        } catch (Exception error) {
            return false;
        }
    }

    boolean isEscapesWallpaperActive() {
        try {
            WallpaperInfo info = WallpaperManager.getInstance(this).getWallpaperInfo();
            return info != null && ESCAPES_PACKAGE.equals(info.getPackageName());
        } catch (Exception error) {
            return false;
        }
    }

    /** Lets the phone wallpaper show through the home screen while an Escapes wallpaper is set. */
    private void applyWallpaperMode() {
        boolean active = isEscapesWallpaperActive();
        if (wallpaperModeKnown && active == escapesWallpaperActive) {
            return;
        }
        wallpaperModeKnown = true;
        escapesWallpaperActive = active;
        if (active) {
            getWindow().addFlags(WindowManager.LayoutParams.FLAG_SHOW_WALLPAPER);
            getWindow().setFormat(PixelFormat.TRANSLUCENT);
            getWindow().setBackgroundDrawable(new ColorDrawable(Color.TRANSPARENT));
            if (webView != null) {
                // A transparent hardware WebView keeps stale frames under scroll and dialogs.
                // Software drawing clears the whole view on every frame over the live wallpaper.
                webView.setLayerType(View.LAYER_TYPE_SOFTWARE, null);
                webView.setBackgroundColor(Color.TRANSPARENT);
                webView.invalidate();
            }
        } else {
            getWindow().clearFlags(WindowManager.LayoutParams.FLAG_SHOW_WALLPAPER);
            getWindow().setFormat(PixelFormat.OPAQUE);
            getWindow().setBackgroundDrawable(new ColorDrawable(Color.BLACK));
            if (webView != null) {
                webView.setLayerType(View.LAYER_TYPE_NONE, null);
                webView.setBackgroundColor(Color.BLACK);
                webView.invalidate();
            }
        }
    }

    void openTile(String which) {
        if ("netstar-adapt".equals(which)) {
            openAppOrRelease(
                    new String[]{NETSTAR_ADAPT_PACKAGE, PHONE2NET_PACKAGE},
                    NETSTAR_ADAPT_RELEASES);
        } else if ("netstar-remote".equals(which)) {
            openAppOrRelease(new String[]{NETSTAR_REMOTE_PACKAGE}, NETSTAR_REMOTE_RELEASES);
        } else if ("escapes".equals(which)) {
            openAppOrRelease(new String[]{ESCAPES_PACKAGE}, ESCAPES_RELEASES);
        }
    }

    /** Opens an extension entry from the NetStar menu, or its release page when missing. */
    void openExtension(final String id) {
        runOnUiThread(new Runnable() {
            @Override
            public void run() {
                String release = extensions.launchUrlOrNull(id);
                if (release != null && !release.isEmpty()) {
                    openUrlExternallyNow(release);
                }
            }
        });
    }

    String getExtensionsJson() {
        return extensions.toJson();
    }

    void launchApp(String key, final String label) {
        final ComponentName component = ComponentName.unflattenFromString(key == null ? "" : key);
        if (component == null) {
            return;
        }
        final Intent intent = new Intent(Intent.ACTION_MAIN);
        intent.addCategory(Intent.CATEGORY_LAUNCHER);
        intent.setComponent(component);
        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_RESET_TASK_IF_NEEDED);
        runOnUiThread(new Runnable() {
            @Override
            public void run() {
                try {
                    startActivity(intent);
                } catch (Exception error) {
                    showToast("Could not open " + (label == null ? "app" : label));
                }
            }
        });
    }

    void appInfo(final String packageName, final String label) {
        if (packageName == null || packageName.isEmpty()) {
            return;
        }
        final Intent intent = new Intent(
                android.provider.Settings.ACTION_APPLICATION_DETAILS_SETTINGS,
                Uri.fromParts("package", packageName, null));
        runOnUiThread(new Runnable() {
            @Override
            public void run() {
                try {
                    startActivity(intent);
                } catch (Exception error) {
                    showToast("Could not open " + (label == null ? "app" : label));
                }
            }
        });
    }

    void uninstall(final String packageName, final String label) {
        if (packageName == null || packageName.isEmpty()) {
            return;
        }
        final Intent intent = new Intent(
                Intent.ACTION_DELETE,
                Uri.fromParts("package", packageName, null));
        runOnUiThread(new Runnable() {
            @Override
            public void run() {
                try {
                    startActivity(intent);
                } catch (Exception error) {
                    showToast("Could not open " + (label == null ? "app" : label));
                }
            }
        });
    }

    void showToast(final String message) {
        final String text = message == null ? "" : message;
        runOnUiThread(new Runnable() {
            @Override
            public void run() {
                Toast.makeText(MainActivity.this, text, Toast.LENGTH_SHORT).show();
            }
        });
    }

    void requestNotificationPermission() {
        if (Build.VERSION.SDK_INT >= 33
                && checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS)
                != PackageManager.PERMISSION_GRANTED) {
            runOnUiThread(new Runnable() {
                @Override
                public void run() {
                    requestPermissions(
                            new String[]{Manifest.permission.POST_NOTIFICATIONS},
                            REQUEST_NOTIFICATIONS);
                }
            });
        } else {
            openNotificationSettings();
        }
    }

    void openNotificationSettings() {
        runOnUiThread(new Runnable() {
            @Override
            public void run() {
                try {
                    Intent intent = new Intent(
                            android.provider.Settings.ACTION_APP_NOTIFICATION_SETTINGS);
                    intent.putExtra(android.provider.Settings.EXTRA_APP_PACKAGE, getPackageName());
                    startActivity(intent);
                } catch (Exception error) {
                    try {
                        startActivity(new Intent(
                                android.provider.Settings.ACTION_APPLICATION_DETAILS_SETTINGS,
                                Uri.fromParts("package", getPackageName(), null)));
                    } catch (Exception ignored) {
                        showToast("Could not open notification settings");
                    }
                }
            }
        });
    }

    void openRelayNotificationSettings() {
        runOnUiThread(new Runnable() {
            @Override
            public void run() {
                try {
                    startActivity(new Intent(
                            android.provider.Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS));
                } catch (Exception error) {
                    // An unusual build without that screen has nothing to open.
                    showToast("Could not open notification access settings");
                }
            }
        });
    }

    void sendTestNotification() {
        runOnUiThread(new Runnable() {
            @Override
            public void run() {
                if (!Notifications.canPost(MainActivity.this)) {
                    showToast("Turn on notifications first.");
                    return;
                }
                Notifications.post(MainActivity.this, "NetStar",
                        "Test notification from NetStar Launcher.", TEST_NOTIFICATION_ID);
            }
        });
    }

    private void openAppOrRelease(String[] packageNames, final String releasesUrl) {
        Intent launch = null;
        for (String packageName : packageNames) {
            launch = getPackageManager().getLaunchIntentForPackage(packageName);
            if (launch != null) {
                break;
            }
        }
        if (launch == null) {
            openUrlExternally(releasesUrl);
            return;
        }
        final Intent target = launch;
        runOnUiThread(new Runnable() {
            @Override
            public void run() {
                try {
                    startActivity(target);
                } catch (Exception error) {
                    openUrlExternallyNow(releasesUrl);
                }
            }
        });
    }

    private void openUrlExternally(final String url) {
        runOnUiThread(new Runnable() {
            @Override
            public void run() {
                openUrlExternallyNow(url);
            }
        });
    }

    private void openUrlExternallyNow(String url) {
        try {
            startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(url)));
        } catch (Exception error) {
            showToast("No app found to open the link");
        }
    }
}
