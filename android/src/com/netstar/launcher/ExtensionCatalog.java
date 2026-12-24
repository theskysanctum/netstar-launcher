package com.netstar.launcher;

import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ActivityInfo;
import android.content.pm.ApplicationInfo;
import android.content.pm.PackageManager;
import android.content.pm.ResolveInfo;
import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.drawable.Drawable;
import android.net.Uri;
import android.os.Bundle;
import android.text.TextUtils;
import android.util.Base64;

import com.netstar.extension.ExtensionContract;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.text.Collator;
import java.util.ArrayList;
import java.util.Collections;
import java.util.Comparator;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;

/**
 * Finds NetStar extension apps, merges the built-in NetStar entries, reads each extension's
 * hidden-apps provider, and builds the banner menu list.
 */
final class ExtensionCatalog {

    private static final int ICON_PX = 72;

    static final class Known {
        final String id;
        final String title;
        final String[] packages;
        final String releaseUrl;
        final String iconKey;
        final String updateRepo;
        final String updateAsset;

        Known(String id, String title, String[] packages, String releaseUrl, String iconKey,
              String updateRepo, String updateAsset) {
            this.id = id;
            this.title = title;
            this.packages = packages;
            this.releaseUrl = releaseUrl;
            this.iconKey = iconKey;
            this.updateRepo = updateRepo;
            this.updateAsset = updateAsset;
        }
    }

    static final class Extension {
        String id;
        String title;
        String packageName;
        ComponentName component;
        boolean installed;
        String releaseUrl;
        String iconKey;
        String iconData;
        String updateRepo;
        String updateAsset;
        String hiddenAuthority;
        String replacementPackage;
        String installPackage;
    }

    static final class HiddenState {
        final Set<String> packages;
        final Set<String> keys;

        HiddenState(Set<String> packages, Set<String> keys) {
            this.packages = packages;
            this.keys = keys;
        }

        @Override
        public boolean equals(Object other) {
            if (!(other instanceof HiddenState)) {
                return false;
            }
            HiddenState that = (HiddenState) other;
            return packages.equals(that.packages) && keys.equals(that.keys);
        }

        @Override
        public int hashCode() {
            return packages.hashCode() * 31 + keys.hashCode();
        }
    }

    private static final Known[] KNOWN = new Known[]{
            new Known("adapter", "Adapter",
                    new String[]{"com.netstar.adapt", "com.example.usbnetworkadapter"},
                    "https://github.com/theskysanctum/netstar-adapt/releases/latest",
                    "netstar-adapt",
                    "theskysanctum/netstar-adapt", ""),
            new Known("escapes", "Escapes",
                    new String[]{"com.netstar.escapes"},
                    "https://github.com/theskysanctum/netstar-escapes-android/releases/latest",
                    "escapes",
                    "theskysanctum/netstar-escapes-android", ""),
            new Known("remote", "Remote",
                    new String[]{"com.netstar.remote"},
                    "https://github.com/theskysanctum/netstar-remote/releases/latest",
                    "netstar-remote",
                    "theskysanctum/netstar-remote", ""),
            new Known("games", "Games",
                    new String[]{"com.netstar.games"},
                    "https://github.com/theskysanctum/netstar-launcher/releases/latest",
                    "games",
                    "theskysanctum/netstar-launcher", "NetStarGames.apk"),
            new Known("rgsx", "RGSX",
                    new String[]{"com.netstar.rgsx"},
                    "https://github.com/theskysanctum/netstar-launcher/releases/latest",
                    "rgsx",
                    "theskysanctum/netstar-launcher", "NetStarRGSX.apk")
    };

    private final Context context;
    private final Map<String, String> iconCache = new HashMap<>();

    ExtensionCatalog(Context context) {
        this.context = context.getApplicationContext();
    }

    static Set<String> knownPackages() {
        Set<String> packages = new LinkedHashSet<>();
        for (Known known : KNOWN) {
            Collections.addAll(packages, known.packages);
        }
        return packages;
    }

    private List<Extension> discovered() {
        PackageManager pm = context.getPackageManager();
        List<Extension> result = new ArrayList<>();
        Intent query = new Intent(ExtensionContract.ACTION_EXTENSION);
        query.addCategory(Intent.CATEGORY_DEFAULT);
        List<ResolveInfo> infos;
        try {
            // GET_META_DATA loads the extension id, title, hidden-apps authority and update repo.
            infos = pm.queryIntentActivities(query, PackageManager.GET_META_DATA);
        } catch (Exception error) {
            return result;
        }
        Set<String> seenPackages = new HashSet<>();
        for (ResolveInfo info : infos) {
            ActivityInfo activity = info.activityInfo;
            if (activity == null || activity.packageName == null || activity.name == null) {
                continue;
            }
            if (!seenPackages.add(activity.packageName)) {
                continue;
            }
            Bundle meta = activity.metaData;
            String id = meta == null ? "" : safe(meta.getString(ExtensionContract.META_ID));
            if (id.isEmpty()) {
                id = activity.packageName;
            }
            String title = meta == null ? "" : safe(meta.getString(ExtensionContract.META_TITLE));
            if (title.isEmpty()) {
                CharSequence label = info.loadLabel(pm);
                title = label == null ? activity.packageName : label.toString().trim();
            }
            Extension extension = new Extension();
            extension.id = id;
            extension.title = title;
            extension.packageName = activity.packageName;
            extension.component = new ComponentName(activity.packageName, activity.name);
            extension.installed = true;
            extension.releaseUrl = "";
            extension.iconKey = "";
            extension.installPackage = activity.packageName;
            extension.iconData = iconFor(extension.component, activity.packageName);
            extension.updateRepo = meta == null ? ""
                    : safe(meta.getString(ExtensionContract.META_UPDATE_REPO));
            extension.updateAsset = meta == null ? ""
                    : safe(meta.getString(ExtensionContract.META_UPDATE_ASSET));
            extension.hiddenAuthority = meta == null ? ""
                    : safe(meta.getString(ExtensionContract.META_HIDDEN_APPS_AUTHORITY));
            result.add(extension);
        }
        return result;
    }

    private static String safe(String value) {
        return value == null ? "" : value.trim();
    }

    List<Extension> list() {
        List<Extension> found = discovered();
        List<Extension> result = new ArrayList<>();
        Set<String> usedPackages = new HashSet<>();

        for (Known known : KNOWN) {
            Extension match = null;
            for (Extension item : found) {
                if (usedPackages.contains(item.packageName)) {
                    continue;
                }
                boolean idMatches = known.id.equals(item.id);
                boolean packageMatches = false;
                for (String pkg : known.packages) {
                    if (pkg.equals(item.packageName)) {
                        packageMatches = true;
                        break;
                    }
                }
                if (idMatches || packageMatches) {
                    match = item;
                    break;
                }
            }
            Extension entry = new Extension();
            if (match != null) {
                usedPackages.add(match.packageName);
                entry.id = known.id;
                entry.title = match.title.isEmpty() ? known.title : match.title;
                entry.packageName = match.packageName;
                entry.installPackage = known.packages[0];
                if (known.packages.length > 1 && !known.packages[0].equals(entry.packageName)) {
                    entry.replacementPackage = known.packages[0];
                }
                entry.component = match.component;
                entry.installed = true;
                entry.releaseUrl = known.releaseUrl;
                entry.iconKey = known.iconKey;
                entry.iconData = match.iconData;
                entry.updateRepo = match.updateRepo.isEmpty() ? known.updateRepo
                        : match.updateRepo;
                entry.updateAsset = match.updateAsset.isEmpty() ? known.updateAsset
                        : match.updateAsset;
                entry.hiddenAuthority = match.hiddenAuthority;
            } else {
                entry.id = known.id;
                entry.title = known.title;
                entry.releaseUrl = known.releaseUrl;
                entry.iconKey = known.iconKey;
                entry.updateRepo = known.updateRepo;
                entry.updateAsset = known.updateAsset;
                entry.installPackage = known.packages[0];
                entry.hiddenAuthority = "";
                entry.installed = false;
                entry.component = null;
                entry.iconData = "";
                PackageManager pm = context.getPackageManager();
                for (String pkg : known.packages) {
                    try {
                        pm.getPackageInfo(pkg, 0);
                    } catch (Exception error) {
                        continue;
                    }
                    Intent launch = pm.getLaunchIntentForPackage(pkg);
                    if (launch == null || launch.getComponent() == null) {
                        continue;
                    }
                    entry.packageName = pkg;
                    if (known.packages.length > 1 && !known.packages[0].equals(pkg)) {
                        entry.replacementPackage = known.packages[0];
                    }
                    entry.component = launch.getComponent();
                    entry.installed = true;
                    entry.iconData = iconFor(entry.component, pkg);
                    break;
                }
            }
            result.add(entry);
        }

        for (Extension item : found) {
            if (usedPackages.contains(item.packageName)) {
                continue;
            }
            result.add(item);
        }

        final Collator collator = Collator.getInstance();
        collator.setStrength(Collator.PRIMARY);
        Collections.sort(result, new Comparator<Extension>() {
            @Override
            public int compare(Extension left, Extension right) {
                int value = collator.compare(left.title == null ? "" : left.title,
                        right.title == null ? "" : right.title);
                if (value != 0) {
                    return value;
                }
                return (left.id == null ? "" : left.id)
                        .compareTo(right.id == null ? "" : right.id);
            }
        });
        return result;
    }

    String toJson() {
        JSONArray array = new JSONArray();
        for (Extension entry : list()) {
            try {
                JSONObject object = new JSONObject();
                object.put("id", entry.id);
                object.put("title", entry.title);
                String pkg = entry.installed && entry.packageName != null
                        && !entry.packageName.isEmpty()
                        ? entry.packageName
                        : (entry.installPackage == null ? "" : entry.installPackage);
                object.put("package", pkg);
                object.put("installed", entry.installed);
                object.put("icon", entry.iconData == null ? "" : entry.iconData);
                object.put("iconKey", entry.iconKey == null ? "" : entry.iconKey);
                object.put("releaseUrl", entry.releaseUrl == null ? "" : entry.releaseUrl);
                array.put(object);
            } catch (Exception ignored) {
                // Skip a malformed entry.
            }
        }
        return array.toString();
    }

    /** Launches an extension, or returns the release page URL when it is not installed. */
    String launchUrlOrNull(String id) {
        for (Extension entry : list()) {
            if (!entry.id.equals(id)) {
                continue;
            }
            if (entry.installed && entry.component != null) {
                Intent intent = new Intent(ExtensionContract.ACTION_EXTENSION);
                intent.setComponent(entry.component);
                intent.addCategory(Intent.CATEGORY_DEFAULT);
                intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK
                        | Intent.FLAG_ACTIVITY_RESET_TASK_IF_NEEDED);
                try {
                    context.startActivity(intent);
                } catch (Exception error) {
                    try {
                        Intent fallback = new Intent(Intent.ACTION_MAIN);
                        fallback.addCategory(Intent.CATEGORY_LAUNCHER);
                        fallback.setComponent(entry.component);
                        fallback.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                        context.startActivity(fallback);
                    } catch (Exception ignored) {
                        return entry.releaseUrl;
                    }
                }
                return null;
            }
            return entry.releaseUrl;
        }
        return null;
    }

    /** Extension packages plus every installed hidden-apps provider result. */
    HiddenState readHiddenState() {
        Set<String> packages = knownPackages();
        Set<String> keys = new HashSet<>();
        List<Extension> entries = list();
        for (Extension entry : entries) {
            if (entry.packageName != null && !entry.packageName.isEmpty()) {
                packages.add(entry.packageName);
            }
            if (!entry.installed || entry.hiddenAuthority == null
                    || entry.hiddenAuthority.isEmpty()) {
                continue;
            }
            try {
                Bundle result = context.getContentResolver().call(
                        Uri.parse("content://" + entry.hiddenAuthority),
                        ExtensionContract.METHOD_LIST_HIDDEN_APPS, null, null);
                if (result == null) {
                    continue;
                }
                ArrayList<String> list = result.getStringArrayList(
                        ExtensionContract.RESULT_HIDDEN_APPS);
                if (list != null) {
                    for (String key : list) {
                        if (key != null && !key.trim().isEmpty()) {
                            keys.add(key.trim());
                        }
                    }
                }
            } catch (Exception ignored) {
                // A missing or revoked provider simply reports no hidden apps.
            }
        }
        return new HiddenState(packages, keys);
    }

    /** Launcher update targets, plus install targets for known NetStar apps. */
    JSONArray updateTargets() {
        JSONArray array = new JSONArray();
        Set<String> seen = new HashSet<>();
        for (Extension entry : list()) {
            String pkg = entry.installed && entry.packageName != null
                    && !entry.packageName.isEmpty()
                    ? entry.packageName
                    : (entry.installPackage == null ? "" : entry.installPackage);
            if (pkg.isEmpty() || !seen.add(pkg)) {
                continue;
            }
            try {
                JSONObject target = new JSONObject();
                target.put("id", entry.id);
                target.put("title", entry.title);
                target.put("package", pkg);
                target.put("repo", entry.updateRepo == null ? "" : entry.updateRepo);
                target.put("asset", entry.updateAsset == null ? "" : entry.updateAsset);
                target.put("replacement", entry.replacementPackage == null
                        ? "" : entry.replacementPackage);
                array.put(target);
            } catch (Exception ignored) {
                // Skip malformed target.
            }
        }
        return array;
    }

    private String iconFor(ComponentName component, String packageName) {
        String cacheKey = packageName + "|" + (component == null ? "" : component.getClassName());
        synchronized (iconCache) {
            String saved = iconCache.get(cacheKey);
            if (saved != null) {
                return saved;
            }
        }
        String data = "";
        try {
            PackageManager pm = context.getPackageManager();
            Drawable drawable;
            if (component != null) {
                drawable = pm.getActivityIcon(component);
            } else {
                drawable = pm.getApplicationIcon(packageName);
            }
            data = drawableToDataUrl(drawable);
        } catch (Exception error) {
            data = "";
        }
        synchronized (iconCache) {
            iconCache.put(cacheKey, data);
        }
        return data;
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
