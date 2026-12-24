package com.netstar.rgsx;

import android.Manifest;
import android.app.Activity;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.graphics.PixelFormat;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.provider.Settings;
import android.view.View;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Toast;
import android.window.OnBackInvokedCallback;
import android.window.OnBackInvokedDispatcher;

import com.netstar.common.Updater;
import com.netstar.extension.ExtensionContract;

import org.json.JSONArray;
import org.json.JSONObject;

/** NetStar RGSX: a WebView app that reads an RGSX catalogue folder and downloads direct links. */
public class MainActivity extends Activity {

    private static final String HOME_URL = "file:///android_asset/index.html";
    private static final int REQUEST_FOLDER = 701;
    private static final int REQUEST_STORAGE = 702;

    private WebView webView;
    private RgsxCatalog catalog;
    private RgsxDownloader downloader;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        getWindow().setFormat(PixelFormat.OPAQUE);
        catalog = new RgsxCatalog(this);
        downloader = new RgsxDownloader(this, catalog);

        webView = new WebView(this);
        webView.setBackgroundColor(Color.BLACK);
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
        webView.addJavascriptInterface(new RgsxBridge(this), "NetStar");
        setContentView(webView);
        webView.loadUrl(HOME_URL);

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
        webView.evaluateJavascript(
                "window.netstarHandleBack && window.netstarHandleBack()",
                new android.webkit.ValueCallback<String>() {
                    @Override
                    public void onReceiveValue(String handled) {
                        if (!"true".equals(handled)) {
                            finish();
                        }
                    }
                });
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
    protected void onResume() {
        super.onResume();
        refreshPage();
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        if (requestCode == REQUEST_FOLDER && resultCode == RESULT_OK && data != null) {
            Uri uri = data.getData();
            if (uri != null) {
                catalog.setCatalogueUri(uri);
            }
        }
        refreshPage();
    }

    @Override
    public void onRequestPermissionsResult(int requestCode, String[] permissions,
                                           int[] grantResults) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults);
        refreshPage();
    }

    @Override
    protected void onDestroy() {
        if (downloader != null) {
            downloader.shutdown();
        }
        if (webView != null) {
            webView.removeJavascriptInterface("NetStar");
            webView.destroy();
            webView = null;
        }
        super.onDestroy();
    }

    // ---------------------------------------------------------------------------------------------
    // Helpers called by RgsxBridge
    // ---------------------------------------------------------------------------------------------

    RgsxCatalog catalog() {
        return catalog;
    }

    String startDownloadJson(String platformIdText, String gameIdText) {
        try {
            int platformId = Integer.parseInt(String.valueOf(platformIdText).trim());
            int gameId = Integer.parseInt(String.valueOf(gameIdText).trim());
            RgsxCatalog.Platform platform = catalog.platformById(platformId);
            RgsxCatalog.Game game = catalog.findGame(platformId, gameId);
            return downloader.start(platform, game).toString();
        } catch (Exception error) {
            try {
                return new JSONObject()
                        .put("ok", false)
                        .put("error", "That game is not in the catalogue any more.")
                        .toString();
            } catch (Exception ignored) {
                return "{\"ok\":false}";
            }
        }
    }

    String getDownloadsJson() {
        return downloader.getDownloadsJson();
    }

    void cancelDownload(String jobId) {
        downloader.cancel(jobId);
    }

    void clearDownload(String jobId) {
        downloader.clear(jobId);
    }

    /** Reads the theme colour chosen in NetStar Launcher, or an empty string if unavailable. */
    String getPalette() {
        try {
            Bundle result = getContentResolver().call(
                    Uri.parse("content://" + ExtensionContract.AUTHORITY_LAUNCHER_SETTINGS),
                    ExtensionContract.METHOD_GET_PALETTE, null, null);
            if (result != null) {
                String hex = result.getString(ExtensionContract.RESULT_PALETTE, "");
                if (hex != null && hex.matches("^#[0-9a-fA-F]{6}$")) {
                    return hex.toLowerCase();
                }
            }
        } catch (Exception ignored) {
            // The launcher or its provider is not available.
        }
        return "";
    }

    void chooseCatalogue() {
        runOnUiThread(new Runnable() {
            @Override
            public void run() {
                try {
                    Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT_TREE);
                    intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION
                            | Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION);
                    startActivityForResult(intent, REQUEST_FOLDER);
                } catch (Exception error) {
                    showToast("This phone has no folder picker.");
                }
            }
        });
    }

    void removeCatalogue() {
        catalog.clearCatalogue();
        refreshPage();
    }

    void requestStorageAccess() {
        if (Build.VERSION.SDK_INT >= 30) {
            if (Environment.isExternalStorageManager()) {
                refreshPage();
                return;
            }
            runOnUiThread(new Runnable() {
                @Override
                public void run() {
                    try {
                        Intent intent = new Intent(
                                Settings.ACTION_MANAGE_APP_ALL_FILES_ACCESS_PERMISSION,
                                Uri.parse("package:" + getPackageName()));
                        startActivity(intent);
                    } catch (Exception error) {
                        try {
                            startActivity(new Intent(Settings.ACTION_MANAGE_ALL_FILES_ACCESS_PERMISSION));
                        } catch (Exception ignored) {
                            showToast("Could not open file access settings.");
                        }
                    }
                }
            });
        } else if (checkSelfPermission(Manifest.permission.READ_EXTERNAL_STORAGE)
                != PackageManager.PERMISSION_GRANTED
                || checkSelfPermission(Manifest.permission.WRITE_EXTERNAL_STORAGE)
                != PackageManager.PERMISSION_GRANTED) {
            runOnUiThread(new Runnable() {
                @Override
                public void run() {
                    requestPermissions(new String[]{
                            Manifest.permission.READ_EXTERNAL_STORAGE,
                            Manifest.permission.WRITE_EXTERNAL_STORAGE
                    }, REQUEST_STORAGE);
                }
            });
        } else {
            refreshPage();
        }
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

    void openUrlExternally(final String url) {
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

    private JSONArray selfUpdateTarget() {
        JSONArray targets = new JSONArray();
        try {
            targets.put(new JSONObject()
                    .put("id", "rgsx")
                    .put("title", "NetStar RGSX")
                    .put("package", getPackageName())
                    .put("repo", "theskysanctum/netstar-launcher")
                    .put("asset", "NetStarRGSX.apk"));
        } catch (Exception ignored) {
            // Not reachable.
        }
        return targets;
    }

    String checkSelfUpdate(boolean force) {
        return Updater.checkSelf(this, "NetStar RGSX", getPackageName(),
                "theskysanctum/netstar-launcher", "NetStarRGSX.apk", force).toString();
    }

    String installSelfUpdate() {
        return Updater.install(this, selfUpdateTarget(), getPackageName()).toString();
    }
}
