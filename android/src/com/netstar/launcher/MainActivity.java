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

import com.netstar.common.Obtainium;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Set;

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

    // Obtainium configurations for every known NetStar app. The APK filename picks the right
    // asset from a release that holds several NetStar APKs.
    private static final Obtainium.App OBTAINIUM_LAUNCHER = new Obtainium.App(
            "com.netstar.launcher", "NetStar Launcher", "theskysanctum",
            "netstar-launcher", "NetStarLauncher.apk");
    private static final Obtainium.App OBTAINIUM_GAMES = new Obtainium.App(
            "com.netstar.games", "NetStar Games", "theskysanctum",
            "netstar-launcher", "NetStarGames.apk");
    private static final Obtainium.App OBTAINIUM_RGSX = new Obtainium.App(
            "com.netstar.rgsx", "NetStar RGSX", "theskysanctum",
            "netstar-launcher", "NetStarRGSX.apk");
    private static final Obtainium.App OBTAINIUM_ADAPTER = new Obtainium.App(
            "com.netstar.adapt", "NetStar Adapt", "theskysanctum",
            "netstar-adapt", "netstar-adapt.apk");
    private static final Obtainium.App OBTAINIUM_ESCAPES = new Obtainium.App(
            "com.netstar.escapes", "Escapes", "theskysanctum",
            "netstar-escapes-android", "NetStarEscapes.apk");
    private static final Obtainium.App OBTAINIUM_REMOTE = new Obtainium.App(
            "com.netstar.remote", "NetStar Remote", "theskysanctum",
            "netstar-remote", "netstar-remote.apk");

    static final String PREFS = "home";
    private static final String KEY_PINNED = "pinned_components";
    static final String KEY_PALETTE = "palette";
    private static final String KEY_HIDDEN_PACKAGES = "hidden_packages_cache";
    private static final String KEY_HIDDEN_KEYS = "hidden_keys_cache";
    private static final String HOME_URL = "file:///android_asset/index.html";
    private static final int REQUEST_NOTIFICATIONS = 501;
    private static final int TEST_NOTIFICATION_ID = 2001;

    private WebView webView;
    private SharedPreferences prefs;
    private AppCatalog catalog;
    private ExtensionCatalog extensions;
    private ExtensionCatalog.HiddenState hiddenState;
    private final Object extensionLock = new Object();
    private boolean extensionRefreshRunning = false;
    private boolean extensionRefreshQueued = false;
    private BroadcastReceiver packageReceiver;
    private boolean wallpaperModeKnown = false;
    private boolean escapesWallpaperActive = false;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        // An opaque black window is the default. With an Escapes live wallpaper the activity uses
        // the translucent theme so the wallpaper shows from the first frame.
        boolean startWithWallpaper = isEscapesWallpaperActive();
        if (startWithWallpaper) {
            setTheme(R.style.Theme_NetStarLauncher_Wallpaper);
        }
        super.onCreate(savedInstanceState);
        if (startWithWallpaper) {
            getWindow().addFlags(WindowManager.LayoutParams.FLAG_SHOW_WALLPAPER);
            getWindow().setFormat(PixelFormat.TRANSLUCENT);
            getWindow().setBackgroundDrawable(new ColorDrawable(Color.TRANSPARENT));
        } else {
            getWindow().setFormat(PixelFormat.OPAQUE);
            getWindow().setBackgroundDrawable(new ColorDrawable(Color.BLACK));
        }
        Obtainium.cleanupOldUpdater(this);
        prefs = getSharedPreferences(PREFS, Context.MODE_PRIVATE);
        catalog = new AppCatalog(this);
        extensions = new ExtensionCatalog(this);
        applySavedHiddenState();
        Notifications.ensureChannel(this);

        // Installing, removing or updating any app drops the cached app list and icons.
        packageReceiver = new BroadcastReceiver() {
            @Override
            public void onReceive(Context context, Intent intent) {
                catalog.invalidate();
                refreshExtensionStateAsync();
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
        // A hardware WebView keeps stale frames under scroll and dialogs over the live wallpaper,
        // and on some phones even on the black screen. The home page is small, so draw the whole
        // view in software on every frame in both modes.
        webView.setLayerType(View.LAYER_TYPE_SOFTWARE, null);
        webView.setBackgroundColor(startWithWallpaper ? Color.TRANSPARENT : Color.BLACK);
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
        // One background refresh per resume; the page is refreshed again only if the set changed.
        refreshExtensionStateAsync();
        if (applyWallpaperMode()) {
            return;
        }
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
     * Reads extension packages and hidden-app keys from installed providers in the background so
     * another app's provider (NetStar Games) never blocks Home. Called once per resume and when
     * packages change; a refresh requested while one is running is queued once. When the hidden
     * set or pinned apps change, the page is told to refresh.
     */
    private void refreshExtensionStateAsync() {
        if (extensions == null || catalog == null) {
            return;
        }
        synchronized (extensionLock) {
            if (extensionRefreshRunning) {
                extensionRefreshQueued = true;
                return;
            }
            extensionRefreshRunning = true;
        }
        Thread thread = new Thread(new Runnable() {
            @Override
            public void run() {
                boolean changed = false;
                try {
                    while (true) {
                        ExtensionCatalog.HiddenState next = null;
                        try {
                            next = extensions.readHiddenState();
                        } catch (Exception ignored) {
                            // A provider failure keeps the last known hidden set.
                        }
                        if (next != null) {
                            changed |= applyExtensionState(next);
                        }
                        synchronized (extensionLock) {
                            if (!extensionRefreshQueued) {
                                extensionRefreshRunning = false;
                                break;
                            }
                            extensionRefreshQueued = false;
                        }
                    }
                } finally {
                    synchronized (extensionLock) {
                        extensionRefreshRunning = false;
                    }
                }
                if (changed) {
                    runOnUiThread(new Runnable() {
                        @Override
                        public void run() {
                            refreshPage();
                        }
                    });
                }
            }
        }, "NetStarExtensionRefresh");
        thread.setDaemon(true);
        thread.start();
    }

    /** Applies one hidden-app result; returns true when the hidden set or pinned list changed. */
    private boolean applyExtensionState(ExtensionCatalog.HiddenState next) {
        if (next == null) {
            return false;
        }
        boolean stateChanged;
        synchronized (extensionLock) {
            stateChanged = hiddenState == null || !hiddenState.equals(next);
            hiddenState = next;
        }
        if (stateChanged) {
            catalog.setHiddenApps(next.packages, next.keys);
            saveHiddenState(next);
        }
        boolean pinnedChanged = removeHiddenFromPinned(next);
        return stateChanged || pinnedChanged;
    }

    /** Uses the last known hidden set from prefs so the first Home frame is already right. */
    private void applySavedHiddenState() {
        if (!prefs.contains(KEY_HIDDEN_PACKAGES) && !prefs.contains(KEY_HIDDEN_KEYS)) {
            return;
        }
        Set<String> packages = splitLines(prefs.getString(KEY_HIDDEN_PACKAGES, ""));
        Set<String> keys = splitLines(prefs.getString(KEY_HIDDEN_KEYS, ""));
        hiddenState = new ExtensionCatalog.HiddenState(packages, keys);
        catalog.setInitialHiddenApps(packages, keys);
        removeHiddenFromPinned(hiddenState);
    }

    private void saveHiddenState(ExtensionCatalog.HiddenState state) {
        prefs.edit()
                .putString(KEY_HIDDEN_PACKAGES, joinLines(state.packages))
                .putString(KEY_HIDDEN_KEYS, joinLines(state.keys))
                .apply();
    }

    private static Set<String> splitLines(String raw) {
        Set<String> result = new HashSet<>();
        if (raw == null || raw.isEmpty()) {
            return result;
        }
        for (String line : raw.split("\n")) {
            String value = line.trim();
            if (!value.isEmpty()) {
                result.add(value);
            }
        }
        return result;
    }

    private static String joinLines(Set<String> values) {
        StringBuilder raw = new StringBuilder();
        for (String value : values) {
            if (value == null || value.trim().isEmpty()) {
                continue;
            }
            if (raw.length() > 0) {
                raw.append('\n');
            }
            raw.append(value.trim());
        }
        return raw.toString();
    }

    private boolean removeHiddenFromPinned(ExtensionCatalog.HiddenState state) {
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
        if (kept.size() == pinned.size()) {
            return false;
        }
        StringBuilder raw = new StringBuilder();
        for (String key : kept) {
            if (raw.length() > 0) {
                raw.append('\n');
            }
            raw.append(key);
        }
        prefs.edit().putString(KEY_PINNED, raw.toString()).apply();
        return true;
    }

    private static Obtainium.App knownObtainiumApp(String id) {
        if (id == null) {
            return null;
        }
        switch (id) {
            case "launcher":
                return OBTAINIUM_LAUNCHER;
            case "games":
                return OBTAINIUM_GAMES;
            case "rgsx":
                return OBTAINIUM_RGSX;
            case "adapter":
                return OBTAINIUM_ADAPTER;
            case "escapes":
                return OBTAINIUM_ESCAPES;
            case "remote":
                return OBTAINIUM_REMOTE;
            default:
                return null;
        }
    }

    /** Builds an Obtainium target for a third-party extension that declares update metadata. */
    private Obtainium.App extensionObtainiumApp(String id) {
        ExtensionCatalog.Extension entry = extensions.entryFor(id);
        if (entry == null || entry.updateRepo == null || entry.updateRepo.trim().isEmpty()) {
            return null;
        }
        String repo = entry.updateRepo.trim();
        int slash = repo.indexOf('/');
        if (slash <= 0 || slash >= repo.length() - 1) {
            return null;
        }
        String pkg = entry.installed && entry.packageName != null
                && !entry.packageName.isEmpty()
                ? entry.packageName
                : (entry.installPackage == null ? "" : entry.installPackage);
        if (pkg.isEmpty()) {
            return null;
        }
        return new Obtainium.App(pkg, entry.title, repo.substring(0, slash),
                repo.substring(slash + 1), entry.updateAsset == null ? "" : entry.updateAsset);
    }

    private static String bridgeResult(boolean ok, String message) {
        try {
            return new JSONObject()
                    .put("ok", ok)
                    .put("message", message == null ? "" : message)
                    .toString();
        } catch (Exception ignored) {
            return ok ? "{\"ok\":true}" : "{\"ok\":false}";
        }
    }

    /** Opens Obtainium for a known app or extension, or its release page as a last resort. */
    String openObtainium(String id) {
        Obtainium.App app = knownObtainiumApp(id);
        if (app == null) {
            app = extensionObtainiumApp(id);
        }
        if (app != null) {
            return Obtainium.open(this, app).toString();
        }
        ExtensionCatalog.Extension entry = extensions.entryFor(id);
        if (entry != null && entry.releaseUrl != null && !entry.releaseUrl.isEmpty()) {
            openUrlExternally(entry.releaseUrl);
            return bridgeResult(true, "This app has no Obtainium source. Opening its release page.");
        }
        return bridgeResult(false, "This app has no Obtainium source.");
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

    /**
     * Rebuilds the activity when the Escapes wallpaper turns on or off, so the window is created
     * with the right opaque or translucent theme. Changing only the format after the window exists
     * leaves the surface opaque on some phones.
     */
    private boolean applyWallpaperMode() {
        boolean active = isEscapesWallpaperActive();
        if (!wallpaperModeKnown || active == escapesWallpaperActive) {
            return false;
        }
        wallpaperModeKnown = false;
        recreate();
        return true;
    }

    void openTile(String which) {
        if ("netstar-adapt".equals(which)) {
            openAppOrObtainium(
                    new String[]{NETSTAR_ADAPT_PACKAGE, PHONE2NET_PACKAGE},
                    "adapter", NETSTAR_ADAPT_RELEASES);
        } else if ("netstar-remote".equals(which)) {
            openAppOrObtainium(new String[]{NETSTAR_REMOTE_PACKAGE},
                    "remote", NETSTAR_REMOTE_RELEASES);
        } else if ("escapes".equals(which)) {
            openAppOrObtainium(new String[]{ESCAPES_PACKAGE},
                    "escapes", ESCAPES_RELEASES);
        }
    }

    /** Opens an installed extension, or Obtainium for it when it is missing. */
    void openExtension(final String id) {
        runOnUiThread(new Runnable() {
            @Override
            public void run() {
                String release = extensions.launchUrlOrNull(id);
                if (release == null || release.isEmpty()) {
                    return;
                }
                Obtainium.App app = knownObtainiumApp(id);
                if (app == null) {
                    app = extensionObtainiumApp(id);
                }
                if (app != null) {
                    Obtainium.open(MainActivity.this, app);
                } else {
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
        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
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
        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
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
                    // Own task: the launcher task is excluded from Recent apps.
                    intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                    startActivity(intent);
                } catch (Exception error) {
                    try {
                        Intent fallback = new Intent(
                                android.provider.Settings.ACTION_APPLICATION_DETAILS_SETTINGS,
                                Uri.fromParts("package", getPackageName(), null));
                        fallback.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                        startActivity(fallback);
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
                    Intent intent = new Intent(
                            android.provider.Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS);
                    intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                    startActivity(intent);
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

    private void openAppOrObtainium(String[] packageNames, final String obtainiumId,
                                    final String releasesUrl) {
        Intent launch = null;
        for (String packageName : packageNames) {
            launch = getPackageManager().getLaunchIntentForPackage(packageName);
            if (launch != null) {
                break;
            }
        }
        if (launch == null) {
            Obtainium.App app = knownObtainiumApp(obtainiumId);
            if (app != null) {
                Obtainium.open(this, app);
            } else {
                openUrlExternally(releasesUrl);
            }
            return;
        }
        final Intent target = launch;
        target.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        runOnUiThread(new Runnable() {
            @Override
            public void run() {
                try {
                    startActivity(target);
                } catch (Exception error) {
                    Obtainium.App app = knownObtainiumApp(obtainiumId);
                    if (app != null) {
                        Obtainium.open(MainActivity.this, app);
                    } else {
                        openUrlExternallyNow(releasesUrl);
                    }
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
                                Intent intent = new Intent(Intent.ACTION_VIEW, Uri.parse(url));
                    intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                    startActivity(intent);
        } catch (Exception error) {
            showToast("No app found to open the link");
        }
    }
}
