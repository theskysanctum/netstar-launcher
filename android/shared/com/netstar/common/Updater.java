package com.netstar.common;

import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.content.pm.Signature;
import android.content.pm.SigningInfo;
import android.net.Uri;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.provider.Settings;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.atomic.AtomicReference;

/**
 * Plain HttpURLConnection updater shared by NetStar Launcher and NetStar Games.
 *
 * <p>It checks GitHub Releases for a target's repository, downloads the APK asset into the app
 * cache, reads the package name and version code from the APK, and opens Android's own install
 * prompt when a newer version is found. Check results are cached for ten minutes to stay well
 * under GitHub's unauthenticated API limit.
 */
public final class Updater {

    private static final long CACHE_MS = 10 * 60 * 1000L;
    private static final String CACHE_FILE = "updates_cache.json";
    private static final String PREFS = "updates";
    private static final String KEY_API_BASE = "updater_api_base";
    private static final String DEFAULT_API_BASE = "https://api.github.com";

    private Updater() {}

    private static SharedPreferences prefs(Context context) {
        return context.getApplicationContext().getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    /** Test hook only: lets a local release stub replace api.github.com (empty restores it). */
    public static void setApiBaseForTest(Context context, String base) {
        prefs(context).edit().putString(KEY_API_BASE, base == null ? "" : base.trim()).apply();
        clearCache(context);
    }

    private static String apiBase(Context context) {
        String saved = prefs(context).getString(KEY_API_BASE, "");
        if (saved != null && !saved.trim().isEmpty()) {
            return saved.trim().replaceAll("/+$", "");
        }
        return DEFAULT_API_BASE;
    }

    public static void clearCache(Context context) {
        File file = new File(context.getApplicationContext().getFilesDir(), CACHE_FILE);
        if (file.exists()) {
            file.delete();
        }
    }

    private static JSONObject readCache(Context context) {
        File file = new File(context.getApplicationContext().getFilesDir(), CACHE_FILE);
        if (!file.isFile()) {
            return new JSONObject();
        }
        FileInputStream in = null;
        try {
            in = new FileInputStream(file);
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            byte[] buffer = new byte[4096];
            int count;
            while ((count = in.read(buffer)) != -1) {
                out.write(buffer, 0, count);
            }
            return new JSONObject(new String(out.toByteArray(), StandardCharsets.UTF_8));
        } catch (Exception error) {
            return new JSONObject();
        } finally {
            if (in != null) {
                try {
                    in.close();
                } catch (Exception ignored) {
                    // Already closed.
                }
            }
        }
    }

    private static void writeCache(Context context, JSONObject cache) {
        FileOutputStream out = null;
        try {
            out = new FileOutputStream(new File(context.getApplicationContext().getFilesDir(),
                    CACHE_FILE));
            out.write(cache.toString().getBytes(StandardCharsets.UTF_8));
        } catch (Exception ignored) {
            // A failed cache write only means the next check asks GitHub again.
        } finally {
            if (out != null) {
                try {
                    out.close();
                } catch (Exception ignored) {
                    // Already closed.
                }
            }
        }
    }

    private static long versionCode(PackageInfo info) {
        if (Build.VERSION.SDK_INT >= 28) {
            return info.getLongVersionCode();
        }
        @SuppressWarnings("deprecation")
        long code = info.versionCode;
        return code;
    }

    private static int signingFlags() {
        return Build.VERSION.SDK_INT >= 28
                ? PackageManager.GET_SIGNING_CERTIFICATES
                : PackageManager.GET_SIGNATURES;
    }

    @SuppressWarnings("deprecation")
    private static Signature[] signers(PackageInfo info) {
        if (info == null) {
            return null;
        }
        if (Build.VERSION.SDK_INT >= 28) {
            SigningInfo signing = info.signingInfo;
            return signing == null ? null : signing.getApkContentsSigners();
        }
        return info.signatures;
    }

    private static boolean sameSigner(PackageInfo installed, PackageInfo archive) {
        Signature[] oldSigners = signers(installed);
        Signature[] newSigners = signers(archive);
        if (oldSigners == null || newSigners == null
                || oldSigners.length == 0 || newSigners.length == 0) {
            return true;
        }
        if (oldSigners.length != newSigners.length) {
            return false;
        }
        for (Signature oldSigner : oldSigners) {
            boolean found = false;
            for (Signature newSigner : newSigners) {
                if (oldSigner.equals(newSigner)) {
                    found = true;
                    break;
                }
            }
            if (!found) {
                return false;
            }
        }
        return true;
    }

    private static String readText(InputStream input) throws Exception {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        byte[] buffer = new byte[8192];
        int count;
        while ((count = input.read(buffer)) != -1) {
            out.write(buffer, 0, count);
        }
        return new String(out.toByteArray(), StandardCharsets.UTF_8);
    }

    private static String readUrl(String urlText) throws Exception {
        HttpURLConnection connection = (HttpURLConnection) new URL(urlText).openConnection();
        connection.setConnectTimeout(15000);
        connection.setReadTimeout(20000);
        connection.setRequestProperty("Accept", "application/vnd.github+json");
        connection.setRequestProperty("User-Agent", "NetStar-Updater");
        int code = connection.getResponseCode();
        InputStream stream = code >= 400 ? connection.getErrorStream() : connection.getInputStream();
        String body = stream == null ? "" : readText(stream);
        connection.disconnect();
        if (code != 200) {
            if (code == 403 || code == 429) {
                throw new Exception("GitHub rate limit. Try again later.");
            }
            if (code == 404) {
                throw new Exception("Release repository not found.");
            }
            throw new Exception("GitHub returned HTTP " + code + ".");
        }
        return body;
    }

    private static File downloadFile(String urlText, File target) throws Exception {
        HttpURLConnection connection = (HttpURLConnection) new URL(urlText).openConnection();
        connection.setConnectTimeout(15000);
        connection.setReadTimeout(60000);
        connection.setRequestProperty("User-Agent", "NetStar-Updater");
        int code = connection.getResponseCode();
        if (code != 200) {
            connection.disconnect();
            throw new Exception("Download failed (HTTP " + code + ").");
        }
        File temp = new File(target.getParentFile(), target.getName() + ".part");
        InputStream input = connection.getInputStream();
        FileOutputStream out = new FileOutputStream(temp);
        try {
            byte[] buffer = new byte[16384];
            int count;
            while ((count = input.read(buffer)) != -1) {
                out.write(buffer, 0, count);
            }
        } finally {
            try {
                out.close();
            } catch (Exception ignored) {
                // Already closed.
            }
            try {
                input.close();
            } catch (Exception ignored) {
                // Already closed.
            }
            connection.disconnect();
        }
        if (target.exists()) {
            target.delete();
        }
        if (!temp.renameTo(target)) {
            throw new Exception("Could not save the update file.");
        }
        return target;
    }

    private static JSONObject checkOne(Context context, JSONObject target, boolean force,
                                       JSONObject cache, boolean allowMissing) {
        String packageName = target.optString("package", "");
        String title = target.optString("title", packageName);
        String repo = target.optString("repo", "");
        String assetName = target.optString("asset", "");
        String replacementPackage = target.optString("replacement", "");

        JSONObject result = new JSONObject();
        try {
            result.put("id", target.optString("id", packageName));
            result.put("title", title);
            result.put("package", packageName);
            result.put("repo", repo);
            result.put("asset", assetName);
        } catch (Exception ignored) {
            // JSONObject put only throws for unsupported value types.
        }

        PackageManager packageManager = context.getPackageManager();
        PackageInfo installed = null;
        try {
            installed = packageManager.getPackageInfo(packageName, signingFlags());
        } catch (Exception error) {
            if (!allowMissing) {
                try {
                    result.put("status", "missing");
                    result.put("installed", false);
                    result.put("message", "Not installed");
                } catch (Exception ignored) {
                    // Not reachable.
                }
                return result;
            }
        }

        boolean present = installed != null;
        long installedCode = present ? versionCode(installed) : -1;
        String installedName = present && installed.versionName != null ? installed.versionName : "";
        try {
            result.put("installed", present);
            result.put("installedVersion", installedName);
            result.put("installedCode", installedCode);
        } catch (Exception ignored) {
            // Not reachable.
        }

        if (repo == null || repo.trim().isEmpty()) {
            try {
                result.put("status", "no-source");
                result.put("available", false);
                result.put("availableVersion", "");
                result.put("message", "No update source");
            } catch (Exception ignored) {
                // Not reachable.
            }
            return result;
        }

        JSONObject cached = cache.optJSONObject(packageName);
        if (!force && cached != null) {
            long time = cached.optLong("time", 0);
            JSONObject saved = cached.optJSONObject("result");
            if (saved != null && saved.optLong("installedCode", -1) == installedCode
                    && System.currentTimeMillis() - time < CACHE_MS) {
                return saved;
            }
        }

        try {
            String releasesJson = readUrl(apiBase(context) + "/repos/" + repo
                    + "/releases?per_page=10");
            JSONArray releases = new JSONArray(releasesJson);
            JSONObject chosenAsset = null;
            String chosenStamp = "";
            for (int i = 0; i < releases.length(); i++) {
                JSONObject release = releases.optJSONObject(i);
                if (release == null || release.optBoolean("draft", false)) {
                    continue;
                }
                JSONArray assets = release.optJSONArray("assets");
                if (assets == null) {
                    continue;
                }
                JSONObject fallback = null;
                JSONObject match = null;
                for (int j = 0; j < assets.length(); j++) {
                    JSONObject asset = assets.optJSONObject(j);
                    if (asset == null) {
                        continue;
                    }
                    String name = asset.optString("name", "");
                    String url = asset.optString("browser_download_url", "");
                    if (url.isEmpty()) {
                        continue;
                    }
                    if (!assetName.isEmpty()) {
                        if (name.equalsIgnoreCase(assetName)) {
                            match = asset;
                            break;
                        }
                    } else if (name.toLowerCase().endsWith(".apk") && fallback == null) {
                        fallback = asset;
                    }
                }
                if (match == null && assetName.isEmpty()) {
                    match = fallback;
                }
                if (match == null) {
                    continue;
                }
                String stamp = release.optString("published_at",
                        release.optString("created_at", ""));
                if (chosenAsset == null || stamp.compareTo(chosenStamp) > 0) {
                    chosenAsset = match;
                    chosenStamp = stamp;
                }
            }

            if (chosenAsset == null) {
                result.put("status", "current");
                result.put("available", false);
                result.put("availableVersion", "");
                result.put("message", present ? "No update found" : "No release found");
                cache.put(packageName, new JSONObject()
                        .put("time", System.currentTimeMillis())
                        .put("result", result));
                writeCache(context, cache);
                return result;
            }

            String downloadUrl = chosenAsset.optString("browser_download_url", "");
            File dir = new File(context.getCacheDir(), "updates");
            if (!dir.isDirectory()) {
                dir.mkdirs();
            }
            File apk = new File(dir, packageName + ".apk");
            downloadFile(downloadUrl, apk);

            PackageInfo archive = packageManager.getPackageArchiveInfo(
                    apk.getAbsolutePath(), signingFlags());
            if (archive == null) {
                throw new Exception("Downloaded file is not a valid APK.");
            }
            if (!packageName.equals(archive.packageName)) {
                String latestName = archive.versionName == null ? "" : archive.versionName;
                boolean replaced = !replacementPackage.isEmpty()
                        && replacementPackage.equals(archive.packageName);
                result.put("status", replaced ? "replace" : "error");
                result.put("available", false);
                result.put("availableVersion", latestName);
                if (replaced) {
                    result.put("availablePackage", archive.packageName);
                    result.put("message", "The new release uses a new app package. "
                            + "Uninstall the old app, then install the new release from the NetStar menu.");
                } else {
                    result.put("message", "The release APK is for a different app package ("
                            + archive.packageName + ") and cannot update this app.");
                }
                cache.put(packageName, new JSONObject()
                        .put("time", System.currentTimeMillis())
                        .put("result", result));
                writeCache(context, cache);
                return result;
            }
            long latestCode = versionCode(archive);
            String latestName = archive.versionName == null ? "" : archive.versionName;
            result.put("availableCode", latestCode);
            result.put("availableVersion", latestName);
            result.put("assetUrl", downloadUrl);
            if (present && !sameSigner(installed, archive)) {
                result.put("status", "replace");
                result.put("available", false);
                result.put("message", "The old app has a different signing key. "
                        + "Uninstall it, then tap Install here.");
                cache.put(packageName, new JSONObject()
                        .put("time", System.currentTimeMillis())
                        .put("result", result));
                writeCache(context, cache);
                return result;
            }
            if (latestCode > installedCode) {
                result.put("status", "available");
                result.put("available", true);
                result.put("message", present ? "Update available" : "Ready to install");
            } else {
                result.put("status", "current");
                result.put("available", false);
                result.put("message", "Up to date");
            }
            cache.put(packageName, new JSONObject()
                    .put("time", System.currentTimeMillis())
                    .put("result", result));
            writeCache(context, cache);
            return result;
        } catch (Exception error) {
            try {
                result.put("status", "error");
                result.put("available", false);
                result.put("message", error.getMessage() == null
                        ? "Could not check for updates." : error.getMessage());
            } catch (Exception ignored) {
                // Not reachable.
            }
            return result;
        }
    }

    /**
     * Checks every target. Each target is {@code {id,title,package,repo,asset}}. Returns
     * {@code {ok, updates:[...]}} where each update has installedVersion, status and message.
     */
    public static JSONObject checkAll(Context context, JSONArray targets, boolean force) {
        JSONObject cache = readCache(context);
        JSONArray updates = new JSONArray();
        JSONObject response = new JSONObject();
        try {
            for (int i = 0; targets != null && i < targets.length(); i++) {
                JSONObject target = targets.optJSONObject(i);
                if (target == null) {
                    continue;
                }
                JSONObject result = checkOne(context, target, force, cache, true);
                updates.put(result);
            }
            response.put("ok", true);
            response.put("updates", updates);
        } catch (Exception error) {
            try {
                response.put("ok", false);
                response.put("message", "Could not check for updates.");
                response.put("updates", updates);
            } catch (Exception ignored) {
                // Not reachable.
            }
        }
        return response;
    }

    /** Finds one target by package name in the targets array. */
    public static JSONObject findTarget(JSONArray targets, String packageName) {
        for (int i = 0; targets != null && i < targets.length(); i++) {
            JSONObject target = targets.optJSONObject(i);
            if (target != null && packageName != null
                    && packageName.equals(target.optString("package", ""))) {
                return target;
            }
        }
        return null;
    }

    private static void runOnMainSync(Context context, Runnable action) {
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
     * Downloads and opens Android's install prompt for a target that has an update. Returns
     * {@code {ok, needPermission, message}}.
     */
    public static JSONObject install(Context context, JSONArray targets, String packageName) {
        JSONObject response = new JSONObject();
        try {
            JSONObject target = findTarget(targets, packageName);
            if (target == null) {
                response.put("ok", false);
                response.put("message", "This app has no update source.");
                return response;
            }
            JSONObject cache = readCache(context);
            JSONObject update = checkOne(context, target, true, cache, true);
            if (update == null || !update.optBoolean("available", false)) {
                response.put("ok", false);
                response.put("message", update != null
                        ? update.optString("message", "No update available.")
                        : "No update available.");
                return response;
            }

            File apk = new File(new File(context.getCacheDir(), "updates"),
                    packageName + ".apk");
            if (!apk.isFile()) {
                String url = update.optString("assetUrl", "");
                if (url.isEmpty()) {
                    response.put("ok", false);
                    response.put("message", "The update file is not available. Check again.");
                    return response;
                }
                downloadFile(url, apk);
            }
            PackageManager packageManager = context.getPackageManager();
            PackageInfo archive = packageManager.getPackageArchiveInfo(
                    apk.getAbsolutePath(), signingFlags());
            if (archive == null || !packageName.equals(archive.packageName)) {
                response.put("ok", false);
                response.put("message", "The update file is for a different app package. Check again.");
                return response;
            }
            PackageInfo installed = null;
            try {
                installed = packageManager.getPackageInfo(packageName, signingFlags());
            } catch (Exception ignored) {
                // A missing app installs fresh; an installed app must be older than the release.
            }
            boolean freshInstall = installed == null;
            if (!freshInstall && versionCode(archive) <= versionCode(installed)) {
                response.put("ok", false);
                response.put("message", "This app is already up to date.");
                return response;
            }

            if (Build.VERSION.SDK_INT >= 26 && !packageManager.canRequestPackageInstalls()) {
                runOnMainSync(context, new Runnable() {
                    @Override
                    public void run() {
                        try {
                            Intent settings = new Intent(
                                    Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                                    Uri.parse("package:" + context.getPackageName()));
                            settings.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                            context.startActivity(settings);
                        } catch (Exception error) {
                            try {
                                context.startActivity(new Intent(
                                        Settings.ACTION_SECURITY_SETTINGS)
                                        .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
                            } catch (Exception ignored) {
                                // Nothing more to open.
                            }
                        }
                    }
                });
                response.put("ok", false);
                response.put("needPermission", true);
                response.put("message", "Allow installs for "
                        + context.getString(context.getApplicationInfo().labelRes)
                        + " in Android settings, then try again.");
                return response;
            }

            final Uri uri = ApkProvider.uriFor(context, apk);
            final AtomicReference<String> startError = new AtomicReference<>();
            runOnMainSync(context, new Runnable() {
                @Override
                public void run() {
                    try {
                        Intent intent = new Intent(Intent.ACTION_INSTALL_PACKAGE);
                        intent.setDataAndType(uri, "application/vnd.android.package-archive");
                        intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION
                                | Intent.FLAG_ACTIVITY_NEW_TASK);
                        context.startActivity(intent);
                    } catch (Exception error) {
                        startError.set("Could not open the Android installer.");
                    }
                }
            });
            if (startError.get() != null) {
                response.put("ok", false);
                response.put("message", startError.get());
                return response;
            }
            response.put("ok", true);
            response.put("started", true);
            response.put("message", freshInstall
                    ? "Android will ask you to confirm the install."
                    : "Android will ask you to confirm the update.");
            return response;
        } catch (Exception error) {
            try {
                response.put("ok", false);
                response.put("message", error.getMessage() == null
                        ? "Could not install the update." : error.getMessage());
            } catch (Exception ignored) {
                // Not reachable.
            }
            return response;
        }
    }

    /** Convenience for one app that only updates itself. */
    public static JSONObject checkSelf(Context context, String title, String packageName,
                                       String repo, String asset, boolean force) {
        JSONArray targets = new JSONArray();
        try {
            targets.put(new JSONObject()
                    .put("id", packageName)
                    .put("title", title)
                    .put("package", packageName)
                    .put("repo", repo)
                    .put("asset", asset));
        } catch (Exception ignored) {
            // Not reachable.
        }
        JSONObject response = checkAll(context, targets, force);
        JSONArray updates = response.optJSONArray("updates");
        JSONObject single = new JSONObject();
        try {
            single.put("ok", response.optBoolean("ok", false));
            single.put("message", response.optString("message", ""));
            if (updates != null && updates.length() > 0) {
                single.put("update", updates.optJSONObject(0));
            }
        } catch (Exception ignored) {
            // Not reachable.
        }
        return single;
    }

    /** Returns the package names currently listed in the last cache, for test helpers. */
    public static List<String> cachedPackages(Context context) {
        List<String> names = new ArrayList<>();
        JSONObject cache = readCache(context);
        java.util.Iterator<String> keys = cache.keys();
        while (keys.hasNext()) {
            names.add(keys.next());
        }
        return names;
    }
}
