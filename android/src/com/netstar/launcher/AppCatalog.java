package com.netstar.launcher;

import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ActivityInfo;
import android.content.pm.ApplicationInfo;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.content.pm.ResolveInfo;
import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.drawable.Drawable;
import android.util.Base64;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.text.Collator;
import java.util.ArrayList;
import java.util.Collections;
import java.util.Comparator;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;

/**
 * Keeps the phone's launchable apps in memory and on disk. The list is built once and reused on
 * every Home return; it is rebuilt only when the launcher reports a package change or the saved
 * list does not match the apps on the phone. App icons are made only for the home apps that need
 * them, so a cold start does not wait for every app icon.
 */
final class AppCatalog {

    private static final int ICON_PX = 72;
    private static final String CACHE_FILE = "apps.json";

    /** The saved list together with the signature of the app list it was built from. */
    private static final class SavedCache {
        final String signature;
        final String appsJson;

        SavedCache(String signature, String appsJson) {
            this.signature = signature;
            this.appsJson = appsJson;
        }
    }

    private final Context context;
    private final Map<String, String> iconCache = new HashMap<>();
    private final Object lock = new Object();
    private String cachedJson;
    private int version;
    private Set<String> hiddenPackages = Collections.emptySet();
    private Set<String> hiddenKeys = Collections.emptySet();

    AppCatalog(Context context) {
        this.context = context.getApplicationContext();
    }

    String getAppsJson() {
        synchronized (lock) {
            if (cachedJson != null) {
                return cachedJson;
            }
            PackageManager packageManager = context.getPackageManager();
            List<ResolveInfo> resolved = queryLauncherApps(packageManager);
            String signature = resolved == null
                    ? null
                    : computeSignature(packageManager, resolved);
            SavedCache saved = readCache();
            if (saved != null && signature != null && signature.equals(saved.signature)) {
                cachedJson = saved.appsJson;
                return cachedJson;
            }
            // A missing, old-format or mismatched cache is rebuilt from the phone's apps.
            List<ResolveInfo> list = resolved == null
                    ? Collections.<ResolveInfo>emptyList()
                    : resolved;
            String json = loadAppsJson(packageManager, list);
            if (signature != null) {
                writeCache(signature, json);
            }
            cachedJson = json;
            iconCache.clear();
            version++;
            return cachedJson;
        }
    }

    int getVersion() {
        synchronized (lock) {
            return version;
        }
    }

    /**
     * Sets the extension packages and hidden component keys removed from Home and Add apps.
     * Returns true when the sets changed (and the saved list was dropped).
     */
    boolean setHiddenApps(Set<String> packages, Set<String> keys) {
        Set<String> nextPackages = packages == null
                ? Collections.<String>emptySet() : new HashSet<>(packages);
        Set<String> nextKeys = keys == null
                ? Collections.<String>emptySet() : new HashSet<>(keys);
        boolean changed;
        synchronized (lock) {
            changed = !hiddenPackages.equals(nextPackages) || !hiddenKeys.equals(nextKeys);
            if (!changed) {
                return false;
            }
            hiddenPackages = nextPackages;
            hiddenKeys = nextKeys;
        }
        invalidate();
        return true;
    }

    /**
     * Applies the hidden sets saved from the last run at startup, before the page reads the app
     * list. The saved app list is kept: its signature is checked against these sets on first read.
     */
    void setInitialHiddenApps(Set<String> packages, Set<String> keys) {
        synchronized (lock) {
            hiddenPackages = packages == null
                    ? Collections.<String>emptySet() : new HashSet<>(packages);
            hiddenKeys = keys == null
                    ? Collections.<String>emptySet() : new HashSet<>(keys);
        }
    }

    /** Drops the cached list so the next read finds newly installed, removed or updated apps. */
    void invalidate() {
        synchronized (lock) {
            cachedJson = null;
            iconCache.clear();
            version++;
            deleteCache();
        }
    }

    /** One app icon as a data URL, made on demand and kept for this process. Blocking. */
    String getIcon(String key) {
        if (key == null || key.isEmpty()) {
            return "";
        }
        synchronized (lock) {
            String saved = iconCache.get(key);
            if (saved != null) {
                return saved;
            }
        }
        String icon = "";
        try {
            ComponentName component = ComponentName.unflattenFromString(key);
            if (component != null) {
                Drawable drawable = context.getPackageManager().getActivityIcon(component);
                icon = drawableToDataUrl(drawable);
            }
        } catch (Exception error) {
            icon = "";
        }
        synchronized (lock) {
            iconCache.put(key, icon);
        }
        return icon;
    }

    private List<ResolveInfo> queryLauncherApps(PackageManager packageManager) {
        Intent launcher = new Intent(Intent.ACTION_MAIN);
        launcher.addCategory(Intent.CATEGORY_LAUNCHER);
        try {
            return packageManager.queryIntentActivities(launcher, 0);
        } catch (Exception error) {
            return null;
        }
    }

    /**
     * A digest of the launchable apps the phone has now: component, label and last update time of
     * each app's package, plus the language. A saved list is used only when its digest matches.
     */
    @SuppressWarnings("deprecation")
    private String computeSignature(PackageManager packageManager, List<ResolveInfo> resolved) {
        String ownPackage = context.getPackageName();
        Set<String> seen = new HashSet<>();
        Map<String, Long> updatedAt = new HashMap<>();
        List<String> entries = new ArrayList<>();
        for (ResolveInfo info : resolved) {
            ActivityInfo activity = info.activityInfo;
            if (activity == null || activity.packageName == null || activity.name == null) {
                continue;
            }
            if (ownPackage.equals(activity.packageName)) {
                continue;
            }
            String key = activity.packageName + "/" + activity.name;
            if (!seen.add(key)) {
                continue;
            }
            synchronized (lock) {
                if (hiddenPackages.contains(activity.packageName) || hiddenKeys.contains(key)) {
                    continue;
                }
            }
            String label = "";
            try {
                CharSequence rawLabel = info.loadLabel(packageManager);
                if (rawLabel != null) {
                    label = rawLabel.toString().trim();
                }
            } catch (Exception ignored) {
                // Keep the empty label in the digest.
            }
            Long updated = updatedAt.get(activity.packageName);
            if (updated == null) {
                long time = 0;
                try {
                    PackageInfo packageInfo = packageManager.getPackageInfo(activity.packageName, 0);
                    time = packageInfo.lastUpdateTime;
                } catch (Exception ignored) {
                    // A missing package info still leaves the key and label in the digest.
                }
                updated = time;
                updatedAt.put(activity.packageName, updated);
            }
            entries.add(key + "|" + label + "|" + updated);
        }
        Collections.sort(entries);
        StringBuilder text = new StringBuilder();
        text.append(Locale.getDefault().toString()).append('\n');
        for (String entry : entries) {
            text.append(entry).append('\n');
        }
        try {
            MessageDigest digest = MessageDigest.getInstance("SHA-256");
            byte[] hash = digest.digest(text.toString().getBytes(StandardCharsets.UTF_8));
            StringBuilder hex = new StringBuilder(hash.length * 2);
            for (byte value : hash) {
                hex.append(String.format(Locale.US, "%02x", value & 0xff));
            }
            return hex.toString();
        } catch (Exception error) {
            return text.toString();
        }
    }

    private File cacheFile() {
        return new File(context.getFilesDir(), CACHE_FILE);
    }

    private SavedCache readCache() {
        File file = cacheFile();
        if (!file.isFile()) {
            return null;
        }
        FileInputStream in = null;
        try {
            in = new FileInputStream(file);
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            byte[] buffer = new byte[8192];
            int count;
            while ((count = in.read(buffer)) != -1) {
                out.write(buffer, 0, count);
            }
            String text = new String(out.toByteArray(), StandardCharsets.UTF_8);
            if (!text.startsWith("{")) {
                // An older cache file has no signature, so it cannot be trusted.
                return null;
            }
            JSONObject root = new JSONObject(text);
            String signature = root.optString("signature", "");
            JSONArray apps = root.optJSONArray("apps");
            if (signature.isEmpty() || apps == null) {
                return null;
            }
            return new SavedCache(signature, apps.toString());
        } catch (Exception error) {
            return null;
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

    private void writeCache(String signature, String json) {
        FileOutputStream out = null;
        try {
            JSONObject root = new JSONObject();
            root.put("signature", signature);
            root.put("apps", new JSONArray(json));
            out = new FileOutputStream(cacheFile());
            out.write(root.toString().getBytes(StandardCharsets.UTF_8));
        } catch (Exception ignored) {
            // A failed cache write only means the next cold start builds the list again.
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

    private void deleteCache() {
        try {
            File file = cacheFile();
            if (file.exists()) {
                file.delete();
            }
        } catch (Exception ignored) {
            // A leftover cache file is overwritten the next time the list is built.
        }
    }

    private String loadAppsJson(PackageManager packageManager, List<ResolveInfo> resolved) {
        final class Row {
            final String key;
            final String packageName;
            final String activityName;
            final String label;
            final boolean system;

            Row(String key, String packageName, String activityName, String label, boolean system) {
                this.key = key;
                this.packageName = packageName;
                this.activityName = activityName;
                this.label = label;
                this.system = system;
            }
        }

        List<Row> rows = new ArrayList<>();
        Set<String> seen = new HashSet<>();
        String ownPackage = context.getPackageName();

        for (ResolveInfo info : resolved) {
            ActivityInfo activity = info.activityInfo;
            if (activity == null || activity.packageName == null || activity.name == null) {
                continue;
            }
            if (ownPackage.equals(activity.packageName)) {
                continue;
            }
            String key = activity.packageName + "/" + activity.name;
            if (!seen.add(key)) {
                continue;
            }
            synchronized (lock) {
                if (hiddenPackages.contains(activity.packageName) || hiddenKeys.contains(key)) {
                    continue;
                }
            }

            String label = "";
            try {
                CharSequence rawLabel = info.loadLabel(packageManager);
                if (rawLabel != null) {
                    label = rawLabel.toString().trim();
                }
            } catch (Exception ignored) {
                // Fall back to the package name below.
            }
            if (label.isEmpty()) {
                label = activity.packageName;
            }

            boolean system = activity.applicationInfo != null
                    && (activity.applicationInfo.flags & ApplicationInfo.FLAG_SYSTEM) != 0;

            rows.add(new Row(key, activity.packageName, activity.name, label, system));
        }

        final Collator collator = Collator.getInstance();
        collator.setStrength(Collator.PRIMARY);
        Collections.sort(rows, new Comparator<Row>() {
            @Override
            public int compare(Row left, Row right) {
                int result = collator.compare(left.label, right.label);
                if (result != 0) {
                    return result;
                }
                return left.key.compareTo(right.key);
            }
        });

        try {
            JSONArray array = new JSONArray();
            for (Row row : rows) {
                JSONObject object = new JSONObject();
                object.put("key", row.key);
                object.put("package", row.packageName);
                object.put("activity", row.activityName);
                object.put("label", row.label);
                object.put("system", row.system);
                array.put(object);
            }
            return array.toString();
        } catch (Exception error) {
            return "[]";
        }
    }

    private static String drawableToDataUrl(Drawable drawable) {
        if (drawable == null) {
            return "";
        }
        Bitmap bitmap = Bitmap.createBitmap(ICON_PX, ICON_PX, Bitmap.Config.ARGB_8888);
        Canvas canvas = new Canvas(bitmap);
        drawable.setBounds(0, 0, ICON_PX, ICON_PX);
        drawable.draw(canvas);
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        bitmap.compress(Bitmap.CompressFormat.PNG, 100, out);
        return "data:image/png;base64,"
                + Base64.encodeToString(out.toByteArray(), Base64.NO_WRAP);
    }
}
