package com.netstar.common;

import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.os.Handler;
import android.os.Looper;

import org.json.JSONObject;

import java.io.File;
import java.util.concurrent.CountDownLatch;

/**
 * Hands NetStar app updates to Obtainium ({@code dev.imranr.obtainium}).
 *
 * <p>Each app opens an {@code obtainium://app/...} link with the app's package name, GitHub
 * repository and APK filename filter. Obtainium shows its import confirmation and then checks
 * GitHub Releases, downloads the right APK and installs it. Prereleases are included because the
 * NetStar Android builds publish as release candidates. NetStar itself no longer checks for
 * updates or downloads APKs.
 */
public final class Obtainium {

    public static final String PACKAGE = "dev.imranr.obtainium";
    public static final String DOWNLOAD_URL =
            "https://github.com/ImranR98/Obtainium/releases/latest";

    private Obtainium() {}

    /** One NetStar app that Obtainium can track. */
    public static final class App {
        public final String packageName;
        public final String title;
        public final String author;
        public final String repo;
        public final String apkFile;

        public App(String packageName, String title, String author, String repo, String apkFile) {
            this.packageName = packageName;
            this.title = title;
            this.author = author;
            this.repo = repo;
            this.apkFile = apkFile;
        }
    }

    /** Removes update cache files left by older builds with the built-in updater. */
    public static void cleanupOldUpdater(Context context) {
        try {
            File files = context.getApplicationContext().getFilesDir();
            File cache = new File(files, "updates_cache.json");
            if (cache.exists()) {
                cache.delete();
            }
            File updates = new File(context.getApplicationContext().getCacheDir(), "updates");
            File[] entries = updates.listFiles();
            if (entries != null) {
                for (File entry : entries) {
                    entry.delete();
                }
            }
            context.getApplicationContext()
                    .getSharedPreferences("updates", Context.MODE_PRIVATE)
                    .edit()
                    .clear()
                    .apply();
        } catch (Exception ignored) {
            // A failed cleanup leaves no updater behind; the app still works.
        }
    }

    public static boolean isInstalled(Context context) {
        try {
            context.getPackageManager().getPackageInfo(PACKAGE, 0);
            return true;
        } catch (Exception error) {
            return false;
        }
    }

    private static String quoteRegex(String text) {
        StringBuilder out = new StringBuilder();
        for (int i = 0; i < text.length(); i++) {
            char c = text.charAt(i);
            if ("\\.^$|?*+()[]{}".indexOf(c) >= 0) {
                out.append('\\');
            }
            out.append(c);
        }
        return out.toString();
    }

    private static String deepLink(App app) throws Exception {
        JSONObject settings = new JSONObject();
        // NetStar Android releases are GitHub prereleases, so Obtainium must include them.
        settings.put("includePrereleases", true);
        // Release tags look like android-1.1.0-rc30 while the APKs report version name
        // 1.1.0-rc30. Remove the prefix so Obtainium compares equal versions correctly.
        settings.put("versionExtractionRegEx", "^android-(.+)$");
        settings.put("matchGroupToUse", "$1");
        if (app.apkFile != null && !app.apkFile.trim().isEmpty()) {
            settings.put("apkFilterRegEx", "^" + quoteRegex(app.apkFile.trim()) + "$");
        }
        JSONObject config = new JSONObject();
        config.put("id", app.packageName);
        config.put("url", "https://github.com/" + app.author + "/" + app.repo);
        config.put("author", app.author);
        config.put("name", app.title);
        config.put("preferredApkIndex", 0);
        config.put("additionalSettings", settings.toString());
        return "obtainium://app/" + Uri.encode(config.toString(), "");
    }

    private static void runOnMainSync(Runnable action) {
        if (Looper.myLooper() == Looper.getMainLooper()) {
            action.run();
            return;
        }
        Handler handler = new Handler(Looper.getMainLooper());
        CountDownLatch latch = new CountDownLatch(1);
        handler.post(new Runnable() {
            @Override
            public void run() {
                try {
                    action.run();
                } finally {
                    latch.countDown();
                }
            }
        });
        try {
            latch.await();
        } catch (InterruptedException ignored) {
            Thread.currentThread().interrupt();
        }
    }

    /**
     * Opens Obtainium on the app's import screen. If Obtainium is not installed, opens its
     * download page in the browser. Returns {@code {ok, started, message}}.
     */
    public static JSONObject open(Context context, App app) {
        JSONObject response = new JSONObject();
        if (app == null || app.repo == null || app.repo.trim().isEmpty()) {
            try {
                response.put("ok", false);
                response.put("message", "This app has no Obtainium source.");
            } catch (Exception ignored) {
                // Not reachable.
            }
            return response;
        }
        final boolean installed = isInstalled(context);
        final String link;
        try {
            link = installed ? deepLink(app) : DOWNLOAD_URL;
        } catch (Exception error) {
            try {
                response.put("ok", false);
                response.put("message", "Could not open Obtainium.");
            } catch (Exception ignored) {
                // Not reachable.
            }
            return response;
        }
        final Context appContext = context.getApplicationContext();
        final String[] startError = new String[1];
        runOnMainSync(new Runnable() {
            @Override
            public void run() {
                try {
                    Intent intent = new Intent(Intent.ACTION_VIEW, Uri.parse(link));
                    intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                    appContext.startActivity(intent);
                } catch (Exception error) {
                    startError[0] = installed
                            ? "Could not open Obtainium."
                            : "Obtainium is not installed. Install it first.";
                }
            }
        });
        try {
            if (startError[0] != null) {
                response.put("ok", false);
                response.put("message", startError[0]);
                return response;
            }
            response.put("ok", true);
            response.put("started", true);
            response.put("message", installed
                    ? "Confirm the import in Obtainium. Obtainium will check for updates."
                    : "Obtainium is not installed. Opening its download page.");
        } catch (Exception ignored) {
            // Not reachable.
        }
        return response;
    }
}
