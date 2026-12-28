package com.netstar.games;

import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.UriPermission;
import android.content.pm.ActivityInfo;
import android.content.pm.ApplicationInfo;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.content.pm.ResolveInfo;
import android.database.Cursor;
import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.drawable.Drawable;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.provider.DocumentsContract;
import android.util.Base64;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.text.Collator;
import java.util.ArrayList;
import java.util.Collections;
import java.util.Comparator;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;

/**
 * Holds the NetStar Games library: Android game apps picked by the user and ROM files found in
 * the default internal-storage slug folders or extra folders picked with the system picker.
 */
final class GameCatalog {

    static final String PREFS = "games";
    static final String KEY_GAME_APPS = "game_apps";
    static final String KEY_ROM_FOLDERS = "rom_folders";
    static final String KEY_SCAN_BUMP = "scan_bump";
    private static final String CACHE_FILE = "games_cache.json";
    private static final int ICON_PX = 72;
    private static final int FLAG_IS_GAME = 0x02000000;

    static final class Platform {
        final String slug;
        final String name;
        final Set<String> extensions;

        Platform(String slug, String name, Set<String> extensions) {
            this.slug = slug;
            this.name = name;
            this.extensions = extensions;
        }
    }

    static final class Game {
        final String id;
        final String platformSlug;
        final String title;
        final String lookupTitle;
        final String kind; // "android" or "rom"
        final String key; // component key for Android games
        final String packageName;
        final boolean system;
        final String path; // real internal-storage path for internal ROMs
        final String uriString; // SAF document URI for extra-folder ROMs
        final String fileName;

        Game(String id, String platformSlug, String title, String lookupTitle, String kind,
             String key, String packageName, boolean system, String path, String uriString,
             String fileName) {
            this.id = id;
            this.platformSlug = platformSlug;
            this.title = title;
            this.lookupTitle = lookupTitle;
            this.kind = kind;
            this.key = key;
            this.packageName = packageName;
            this.system = system;
            this.path = path;
            this.uriString = uriString;
            this.fileName = fileName;
        }
    }

    static final class GameAppInfo {
        final String key;
        final String label;
        final String packageName;
        final boolean system;
        final boolean game;

        GameAppInfo(String key, String label, String packageName, boolean system,
                    boolean game) {
            this.key = key;
            this.label = label;
            this.packageName = packageName;
            this.system = system;
            this.game = game;
        }
    }

    private final Context context;
    private final SharedPreferences prefs;
    private final PackageManager packageManager;
    private final GameMetadata metadata;
    private final Object lock = new Object();
    private final Map<String, Platform> platformsBySlug = new LinkedHashMap<>();
    private final Map<String, String> iconCache = new HashMap<>();
    private final Map<String, String> artCache = new HashMap<>();

    private List<Game> games = new ArrayList<>();
    private String cachedSignature;
    private int version;
    private int missingArtCount = -1;
    private String folderNotice = "";

    GameCatalog(Context context) {
        this.context = context.getApplicationContext();
        this.prefs = this.context.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
        this.packageManager = this.context.getPackageManager();
        this.metadata = new GameMetadata(this.context);
        loadPlatformTable();
    }

    GameMetadata metadata() {
        return metadata;
    }

    SharedPreferences prefs() {
        return prefs;
    }

    private void loadPlatformTable() {
        InputStream in = null;
        try {
            in = context.getAssets().open("platforms.json");
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            byte[] buffer = new byte[8192];
            int count;
            while ((count = in.read(buffer)) != -1) {
                out.write(buffer, 0, count);
            }
            JSONObject root = new JSONObject(new String(out.toByteArray(), StandardCharsets.UTF_8));
            JSONArray platforms = root.optJSONArray("platforms");
            for (int i = 0; platforms != null && i < platforms.length(); i++) {
                JSONObject object = platforms.optJSONObject(i);
                if (object == null) {
                    continue;
                }
                String slug = object.optString("slug", "").trim().toLowerCase(Locale.US);
                String name = object.optString("name", slug).trim();
                if (slug.isEmpty()) {
                    continue;
                }
                Set<String> extensions = new HashSet<>();
                JSONArray exts = object.optJSONArray("extensions");
                for (int j = 0; exts != null && j < exts.length(); j++) {
                    String ext = exts.optString(j, "").trim().toLowerCase(Locale.US);
                    if (!ext.isEmpty()) {
                        extensions.add(ext.startsWith(".") ? ext : "." + ext);
                    }
                }
                platformsBySlug.put(slug, new Platform(slug, name, extensions));
            }
        } catch (Exception ignored) {
            // An empty table simply means no ROM folders are recognized.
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

    int getVersion() {
        synchronized (lock) {
            return version;
        }
    }

    boolean hasStorageAccess() {
        if (Build.VERSION.SDK_INT >= 30) {
            return Environment.isExternalStorageManager();
        }
        return context.checkSelfPermission(android.Manifest.permission.READ_EXTERNAL_STORAGE)
                == PackageManager.PERMISSION_GRANTED;
    }

    private static String extensionOf(String name) {
        if (name == null) {
            return "";
        }
        int dot = name.lastIndexOf('.');
        if (dot < 0 || dot == name.length() - 1) {
            return "";
        }
        return name.substring(dot).toLowerCase(Locale.US);
    }

    private static String stemOf(String name) {
        if (name == null) {
            return "";
        }
        int dot = name.lastIndexOf('.');
        return dot > 0 ? name.substring(0, dot) : name;
    }

    static String cleanLookupTitle(String raw) {
        String value = raw == null ? "" : raw;
        value = value.replaceAll("\\([^)]*\\)", " ");
        value = value.replaceAll("\\[[^\\]]*\\]", " ");
        value = value.replaceAll("\\{[^}]*\\}", " ");
        value = value.replace('_', ' ');
        value = value.replaceAll("\\s+", " ").trim();
        return value;
    }

    private Platform platformForSlug(String slug) {
        if (slug == null) {
            return null;
        }
        return platformsBySlug.get(slug.toLowerCase(Locale.US));
    }

    private String guessPlatform(String extension) {
        if (extension == null || extension.isEmpty()) {
            return null;
        }
        // Common unambiguous types first; then the full table order.
        switch (extension) {
            case ".nes": return "nes";
            case ".sfc":
            case ".smc": return "snes";
            case ".gb": return "gb";
            case ".gbc": return "gbc";
            case ".gba": return "gba";
            case ".md":
            case ".gen": return "megadrive";
            case ".n64":
            case ".z64":
            case ".v64": return "n64";
            case ".nds": return "nds";
            case ".cso": return "psp";
            case ".rvz": return "gamecube";
            case ".wbfs": return "wii";
            case ".nsp":
            case ".xci": return "switch";
            case ".vb": return "virtualboy";
            case ".a26": return "atari2600";
            case ".pce": return "pcengine";
            case ".ngp": return "ngp";
            case ".iso": return "psp";
            case ".cue":
            case ".chd": return "psx";
            case ".pbp": return "psx";
            case ".gdi":
            case ".cdi": return "dreamcast";
            default:
                break;
        }
        for (Platform platform : platformsBySlug.values()) {
            if (platform.extensions.contains(extension)) {
                return platform.slug;
            }
        }
        return null;
    }

    private String signature() {
        StringBuilder sb = new StringBuilder();
        sb.append("v2|").append(hasStorageAccess() ? '1' : '0').append('|');
        sb.append(prefs.getString(KEY_GAME_APPS, "")).append('|');
        sb.append(prefs.getInt(KEY_SCAN_BUMP, 0)).append('|');
        List<String> folders = storedFolders();
        for (String uri : folders) {
            sb.append(uri).append(';');
        }
        List<String> selected = selectedGameApps();
        for (String key : selected) {
            ComponentName component = ComponentName.unflattenFromString(key);
            if (component == null) {
                continue;
            }
            sb.append(key).append('@');
            try {
                PackageInfo info = packageManager.getPackageInfo(component.getPackageName(), 0);
                sb.append(info.lastUpdateTime);
            } catch (Exception error) {
                sb.append("missing");
            }
            sb.append(';');
        }
        if (hasStorageAccess()) {
            try {
                File root = Environment.getExternalStorageDirectory();
                appendDirStamp(sb, root);
                File roms = new File(root, "roms");
                appendDirStamp(sb, roms);
            } catch (Exception ignored) {
                // Missing storage still signs as the plain values above.
            }
        }
        return sb.toString();
    }

    private void appendDirStamp(StringBuilder sb, File container) {
        if (container == null || !container.isDirectory()) {
            return;
        }
        File[] children = container.listFiles();
        if (children == null) {
            return;
        }
        List<File> dirs = new ArrayList<>();
        for (File child : children) {
            if (child.isDirectory() && platformForSlug(child.getName()) != null) {
                dirs.add(child);
            }
        }
        Collections.sort(dirs, new Comparator<File>() {
            @Override
            public int compare(File left, File right) {
                return left.getName().compareToIgnoreCase(right.getName());
            }
        });
        for (File dir : dirs) {
            String[] list = dir.list();
            sb.append(dir.getAbsolutePath()).append(':').append(dir.lastModified())
                    .append(':').append(list == null ? -1 : list.length).append(';');
        }
    }

    private List<String> storedFolders() {
        List<String> result = new ArrayList<>();
        String raw = prefs.getString(KEY_ROM_FOLDERS, "");
        if (raw == null || raw.isEmpty()) {
            return result;
        }
        for (String line : raw.split("\n")) {
            String value = line.trim();
            if (!value.isEmpty() && !result.contains(value)) {
                result.add(value);
            }
        }
        return result;
    }

    private List<String> activeFolders() {
        List<String> stored = storedFolders();
        List<String> active = new ArrayList<>();
        List<String> validPersisted = new ArrayList<>();
        try {
            for (UriPermission permission : context.getContentResolver().getPersistedUriPermissions()) {
                if (permission.isReadPermission()) {
                    validPersisted.add(permission.getUri().toString());
                }
            }
        } catch (Exception ignored) {
            // Fall back to the stored strings.
        }
        boolean removed = false;
        for (String uri : stored) {
            if (validPersisted.isEmpty() || validPersisted.contains(uri)) {
                active.add(uri);
            } else {
                removed = true;
            }
        }
        if (removed) {
            saveFolders(active);
            folderNotice = "A ROM folder lost its permission and was removed.";
        }
        return active;
    }

    private void saveFolders(List<String> folders) {
        StringBuilder raw = new StringBuilder();
        for (String uri : folders) {
            if (raw.length() > 0) {
                raw.append('\n');
            }
            raw.append(uri);
        }
        prefs.edit().putString(KEY_ROM_FOLDERS, raw.toString()).apply();
    }

    private List<String> selectedGameApps() {
        List<String> result = new ArrayList<>();
        String raw = prefs.getString(KEY_GAME_APPS, "");
        if (raw == null || raw.isEmpty()) {
            return result;
        }
        for (String line : raw.split("\n")) {
            String key = line.trim();
            if (!key.isEmpty() && !result.contains(key)
                    && ComponentName.unflattenFromString(key) != null) {
                result.add(key);
            }
        }
        return result;
    }

    private void ensureLoaded() {
        synchronized (lock) {
            // The library is checked on the first read and on explicit invalidations (resume,
            // package changes, Refresh now). Per-row reads use the loaded list without touching
            // storage or the package manager again.
            if (cachedSignature != null) {
                return;
            }
            String next = signature();
            if (readCache(next)) {
                cachedSignature = next;
                missingArtCount = -1;
                version++;
                return;
            }
            scanAll();
            cachedSignature = next;
            writeCache(next);
            missingArtCount = -1;
            version++;
        }
    }

    private File cacheFile() {
        return new File(context.getFilesDir(), CACHE_FILE);
    }

    private boolean readCache(String expectedSignature) {
        File file = cacheFile();
        if (!file.isFile()) {
            return false;
        }
        InputStream in = null;
        try {
            in = new FileInputStream(file);
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            byte[] buffer = new byte[8192];
            int count;
            while ((count = in.read(buffer)) != -1) {
                out.write(buffer, 0, count);
            }
            JSONObject root = new JSONObject(new String(out.toByteArray(), StandardCharsets.UTF_8));
            if (!expectedSignature.equals(root.optString("signature", ""))) {
                return false;
            }
            JSONArray array = root.optJSONArray("games");
            if (array == null) {
                return false;
            }
            List<Game> loaded = new ArrayList<>();
            for (int i = 0; i < array.length(); i++) {
                JSONObject item = array.optJSONObject(i);
                if (item == null) {
                    continue;
                }
                Game game = new Game(
                        item.optString("id"), item.optString("platform"),
                        item.optString("title"), item.optString("lookupTitle"),
                        item.optString("kind"), item.optString("key", ""),
                        item.optString("package", ""), item.optBoolean("system", false),
                        item.optString("path", ""), item.optString("uri", ""),
                        item.optString("fileName", ""));
                if (!game.id.isEmpty() && !game.platformSlug.isEmpty()) {
                    loaded.add(game);
                }
            }
            games = loaded;
            return true;
        } catch (Exception error) {
            return false;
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

    private void writeCache(String signatureValue) {
        FileOutputStream out = null;
        try {
            JSONObject root = new JSONObject();
            root.put("signature", signatureValue);
            JSONArray array = new JSONArray();
            for (Game game : games) {
                JSONObject item = new JSONObject();
                item.put("id", game.id);
                item.put("platform", game.platformSlug);
                item.put("title", game.title);
                item.put("lookupTitle", game.lookupTitle);
                item.put("kind", game.kind);
                item.put("key", game.key == null ? "" : game.key);
                item.put("package", game.packageName == null ? "" : game.packageName);
                item.put("system", game.system);
                item.put("path", game.path == null ? "" : game.path);
                item.put("uri", game.uriString == null ? "" : game.uriString);
                item.put("fileName", game.fileName == null ? "" : game.fileName);
                array.put(item);
            }
            root.put("games", array);
            out = new FileOutputStream(cacheFile());
            out.write(root.toString().getBytes(StandardCharsets.UTF_8));
        } catch (Exception ignored) {
            // A failed cache write only means the next open scans again.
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

    private void scanAll() {
        games = new ArrayList<>();
        artCache.clear();
        addAndroidGames();
        if (hasStorageAccess()) {
            scanDefaultStorage();
            for (String uriText : activeFolders()) {
                try {
                    Uri treeUri = Uri.parse(uriText);
                    String rootId = DocumentsContract.getTreeDocumentId(treeUri);
                    scanSafDir(treeUri, rootId, null, null, true);
                } catch (Exception ignored) {
                    // A bad or revoked folder is skipped; the notice is set by activeFolders.
                }
            }
        }
    }

    private void addAndroidGames() {
        Map<String, GameAppInfo> installed = new HashMap<>();
        for (GameAppInfo info : installedLauncherApps()) {
            installed.put(info.key, info);
        }
        for (String key : selectedGameApps()) {
            GameAppInfo info = installed.get(key);
            if (info == null) {
                continue;
            }
            String id = "app:" + info.key;
            games.add(new Game(id, "android", info.label,
                    cleanLookupTitle(info.label), "android", info.key, info.packageName,
                    info.system, null, null, info.label));
        }
    }

    private void scanDefaultStorage() {
        File root;
        try {
            root = Environment.getExternalStorageDirectory();
        } catch (Exception error) {
            return;
        }
        if (root == null || !root.isDirectory()) {
            return;
        }
        File[] children = root.listFiles();
        if (children == null) {
            return;
        }
        for (File child : children) {
            if (!child.isDirectory()) {
                continue;
            }
            Platform platform = platformForSlug(child.getName());
            if (platform != null) {
                scanInternalDir(child, platform, root);
                continue;
            }
            if ("roms".equalsIgnoreCase(child.getName())) {
                File[] subfolders = child.listFiles();
                if (subfolders == null) {
                    continue;
                }
                for (File sub : subfolders) {
                    if (!sub.isDirectory()) {
                        continue;
                    }
                    Platform subPlatform = platformForSlug(sub.getName());
                    if (subPlatform != null) {
                        scanInternalDir(sub, subPlatform, root);
                    }
                }
            }
        }
    }

    private void scanInternalDir(File dir, Platform platform, File root) {
        File[] files = dir.listFiles();
        if (files == null) {
            return;
        }
        for (File file : files) {
            if (file.isDirectory()) {
                scanInternalDir(file, platform, root);
                continue;
            }
            String ext = extensionOf(file.getName());
            if (!platform.extensions.contains(ext)) {
                continue;
            }
            String path = file.getAbsolutePath();
            String title = stemOf(file.getName());
            String id = "rom:" + path;
            if (alreadyAdded(id)) {
                continue;
            }
            games.add(new Game(id, platform.slug, title, cleanLookupTitle(title), "rom",
                    "", "", false, path, null, file.getName()));
        }
    }

    private boolean alreadyAdded(String id) {
        for (Game game : games) {
            if (game.id.equals(id)) {
                return true;
            }
        }
        return false;
    }

    private void scanSafDir(Uri treeUri, String docId, String folderName, String inheritedSlug,
                            boolean allowGuess) {
        String slug = inheritedSlug;
        if (folderName != null) {
            String lower = folderName.toLowerCase(Locale.US);
            if (platformForSlug(lower) != null) {
                slug = lower;
            }
        }
        Uri childrenUri = DocumentsContract.buildChildDocumentsUriUsingTree(treeUri, docId);
        Cursor cursor = null;
        try {
            cursor = context.getContentResolver().query(childrenUri,
                    new String[]{
                            DocumentsContract.Document.COLUMN_DOCUMENT_ID,
                            DocumentsContract.Document.COLUMN_DISPLAY_NAME,
                            DocumentsContract.Document.COLUMN_MIME_TYPE
                    }, null, null, null);
            if (cursor == null) {
                return;
            }
            while (cursor.moveToNext()) {
                String childId = cursor.getString(0);
                String childName = cursor.getString(1);
                String mime = cursor.getString(2);
                if (childId == null || childName == null) {
                    continue;
                }
                if (DocumentsContract.Document.MIME_TYPE_DIR.equals(mime)) {
                    scanSafDir(treeUri, childId, childName, slug, allowGuess);
                    continue;
                }
                String ext = extensionOf(childName);
                String chosen = slug;
                if (chosen == null && allowGuess) {
                    chosen = guessPlatform(ext);
                }
                Platform platform = chosen == null ? null : platformForSlug(chosen);
                if (platform == null || !platform.extensions.contains(ext)) {
                    continue;
                }
                String uriText = DocumentsContract.buildDocumentUriUsingTree(treeUri, childId)
                        .toString();
                String id = "rom:" + uriText;
                if (alreadyAdded(id)) {
                    continue;
                }
                String title = stemOf(childName);
                games.add(new Game(id, platform.slug, title, cleanLookupTitle(title), "rom",
                        "", "", false, null, uriText, childName));
            }
        } catch (Exception ignored) {
            // Skip this folder when its permission or provider is gone.
        } finally {
            if (cursor != null) {
                try {
                    cursor.close();
                } catch (Exception ignored) {
                    // Already closed.
                }
            }
        }
    }

    /** Forces a fresh scan, used by the Refresh button and folder changes. */
    void forceRescan() {
        synchronized (lock) {
            prefs.edit().putInt(KEY_SCAN_BUMP, prefs.getInt(KEY_SCAN_BUMP, 0) + 1).apply();
            cachedSignature = null;
            ensureLoaded();
            version++;
        }
    }

    void notifyStorageChanged() {
        synchronized (lock) {
            cachedSignature = null;
        }
    }

    String getPlatformsJson() {
        ensureLoaded();
        int androidCount = 0;
        final Map<String, Integer> counts = new HashMap<>();
        final Map<String, String> names = new HashMap<>();
        for (Game game : games) {
            if ("android".equals(game.platformSlug)) {
                androidCount++;
                continue;
            }
            counts.put(game.platformSlug, counts.get(game.platformSlug) == null
                    ? 1 : counts.get(game.platformSlug) + 1);
            Platform platform = platformForSlug(game.platformSlug);
            names.put(game.platformSlug, platform == null ? game.platformSlug : platform.name);
        }
        List<String> slugs = new ArrayList<>(counts.keySet());
        final Collator collator = Collator.getInstance();
        collator.setStrength(Collator.PRIMARY);
        Collections.sort(slugs, new Comparator<String>() {
            @Override
            public int compare(String left, String right) {
                int value = collator.compare(names.get(left), names.get(right));
                return value != 0 ? value : left.compareTo(right);
            }
        });
        JSONArray array = new JSONArray();
        try {
            JSONObject android = new JSONObject();
            android.put("id", "android");
            android.put("name", "Android");
            android.put("count", androidCount);
            android.put("isAndroid", true);
            array.put(android);
            for (String slug : slugs) {
                JSONObject item = new JSONObject();
                item.put("id", slug);
                item.put("name", names.get(slug));
                item.put("count", counts.get(slug));
                item.put("isAndroid", false);
                array.put(item);
            }
        } catch (Exception ignored) {
            // Not reachable for these value types.
        }
        return array.toString();
    }

    String getGamesJson(String platformId) {
        ensureLoaded();
        List<Game> matching = new ArrayList<>();
        for (Game game : games) {
            if (game.platformSlug.equals(platformId)) {
                matching.add(game);
            }
        }
        final Collator collator = Collator.getInstance();
        collator.setStrength(Collator.PRIMARY);
        Collections.sort(matching, new Comparator<Game>() {
            @Override
            public int compare(Game left, Game right) {
                int value = collator.compare(left.title, right.title);
                return value != 0 ? value : left.id.compareTo(right.id);
            }
        });
        JSONArray array = new JSONArray();
        for (Game game : matching) {
            try {
                JSONObject item = new JSONObject();
                item.put("id", game.id);
                item.put("title", game.title);
                item.put("platform", game.platformSlug);
                item.put("kind", game.kind);
                item.put("key", game.key == null ? "" : game.key);
                item.put("package", game.packageName == null ? "" : game.packageName);
                item.put("system", game.system);
                array.put(item);
            } catch (Exception ignored) {
                // Skip a malformed row.
            }
        }
        return array.toString();
    }

    Game getGame(String id) {
        ensureLoaded();
        if (id == null) {
            return null;
        }
        for (Game game : games) {
            if (game.id.equals(id)) {
                return game;
            }
        }
        return null;
    }

    /** Box art data URL for a game, or an empty string when no cached cover exists yet. */
    String getGameArt(String id) {
        Game game = getGame(id);
        if (game == null) {
            return "";
        }
        synchronized (lock) {
            if (artCache.containsKey(game.id)) {
                return artCache.get(game.id);
            }
        }
        String art = metadata.cachedArt(game.platformSlug, game.lookupTitle);
        synchronized (lock) {
            artCache.put(game.id, art);
        }
        return art;
    }

    /** Called by the metadata worker when a cover lands. */
    void setArt(String gameId, String dataUrl) {
        if (gameId == null) {
            return;
        }
        synchronized (lock) {
            artCache.put(gameId, dataUrl == null ? "" : dataUrl);
            missingArtCount = -1;
            version++;
        }
    }

    List<Game> gamesMissingArt() {
        ensureLoaded();
        List<Game> result = new ArrayList<>();
        synchronized (lock) {
            for (Game game : games) {
                String art = artCache.get(game.id);
                if (art == null) {
                    art = metadata.cachedArt(game.platformSlug, game.lookupTitle);
                    artCache.put(game.id, art);
                }
                if (art.isEmpty()) {
                    result.add(game);
                }
            }
        }
        return result;
    }

    int countMissingArt() {
        ensureLoaded();
        synchronized (lock) {
            if (missingArtCount >= 0) {
                return missingArtCount;
            }
        }
        int count = gamesMissingArt().size();
        synchronized (lock) {
            missingArtCount = count;
        }
        return count;
    }

    /** A small app icon for an Android game row or the game-app picker. */
    String getGameIcon(String idOrKey) {
        if (idOrKey == null || idOrKey.isEmpty()) {
            return "";
        }
        String key = idOrKey.startsWith("app:") ? idOrKey.substring(4) : idOrKey;
        synchronized (lock) {
            String saved = iconCache.get(key);
            if (saved != null) {
                return saved;
            }
        }
        String data = "";
        try {
            ComponentName component = ComponentName.unflattenFromString(key);
            Drawable drawable = component != null
                    ? packageManager.getActivityIcon(component)
                    : packageManager.getApplicationIcon(key);
            data = drawableToDataUrl(drawable);
        } catch (Exception ignored) {
            data = "";
        }
        synchronized (lock) {
            iconCache.put(key, data);
        }
        return data;
    }

    String getGameAppsJson() {
        JSONArray array = new JSONArray();
        for (String key : selectedGameApps()) {
            array.put(key);
        }
        return array.toString();
    }

    void setGameApps(String joined) {
        List<String> clean = new ArrayList<>();
        if (joined != null) {
            for (String line : joined.split("\n")) {
                String key = line.trim();
                if (!key.isEmpty() && !clean.contains(key)
                        && ComponentName.unflattenFromString(key) != null) {
                    clean.add(key);
                }
            }
        }
        StringBuilder raw = new StringBuilder();
        for (String key : clean) {
            if (raw.length() > 0) {
                raw.append('\n');
            }
            raw.append(key);
        }
        prefs.edit().putString(KEY_GAME_APPS, raw.toString()).apply();
        forceRescan();
    }

    List<String> hiddenAppKeys() {
        return selectedGameApps();
    }

    /**
     * All installed apps with a launcher entry. {@link GameAppInfo#game} marks the ones Android
     * reports as games: the system game flag, the game app category set in the manifest or by the
     * store, or a launcher activity with the GAME category. The Add Android games picker lists
     * every app so apps with no game mark can still be added.
     */
    private List<GameAppInfo> installedLauncherApps() {
        Map<String, GameAppInfo> found = new LinkedHashMap<>();
        String own = context.getPackageName();

        Intent launcher = new Intent(Intent.ACTION_MAIN);
        launcher.addCategory(Intent.CATEGORY_LAUNCHER);
        List<ResolveInfo> resolved;
        try {
            resolved = packageManager.queryIntentActivities(launcher, 0);
        } catch (Exception error) {
            resolved = Collections.emptyList();
        }
        Set<String> categoryGamePackages = new HashSet<>();
        try {
            Intent gameIntent = new Intent(Intent.ACTION_MAIN);
            gameIntent.addCategory("android.intent.category.GAME");
            List<ResolveInfo> gameResolved = packageManager.queryIntentActivities(gameIntent, 0);
            for (ResolveInfo info : gameResolved) {
                if (info.activityInfo != null && info.activityInfo.packageName != null) {
                    categoryGamePackages.add(info.activityInfo.packageName);
                }
            }
        } catch (Exception ignored) {
            // No category-GAME query support.
        }

        for (ResolveInfo info : resolved) {
            ActivityInfo activity = info.activityInfo;
            if (activity == null || activity.packageName == null || activity.name == null) {
                continue;
            }
            if (own.equals(activity.packageName)) {
                continue;
            }
            ApplicationInfo app = activity.applicationInfo;
            boolean isGame = app != null && ((app.flags & FLAG_IS_GAME) != 0
                    || app.category == ApplicationInfo.CATEGORY_GAME);
            if (!isGame) {
                isGame = categoryGamePackages.contains(activity.packageName);
            }
            String key = activity.packageName + "/" + activity.name;
            if (found.containsKey(key)) {
                continue;
            }
            String label = "";
            try {
                CharSequence raw = info.loadLabel(packageManager);
                if (raw != null) {
                    label = raw.toString().trim();
                }
            } catch (Exception ignored) {
                label = "";
            }
            if (label.isEmpty()) {
                label = activity.packageName;
            }
            boolean system = app != null && (app.flags & ApplicationInfo.FLAG_SYSTEM) != 0;
            found.put(key, new GameAppInfo(key, label, activity.packageName, system, isGame));
        }

        final Collator collator = Collator.getInstance();
        collator.setStrength(Collator.PRIMARY);
        List<GameAppInfo> result = new ArrayList<>(found.values());
        Collections.sort(result, new Comparator<GameAppInfo>() {
            @Override
            public int compare(GameAppInfo left, GameAppInfo right) {
                int value = collator.compare(left.label, right.label);
                return value != 0 ? value : left.key.compareTo(right.key);
            }
        });
        return result;
    }

    String getAndroidGameChoicesJson() {
        JSONArray array = new JSONArray();
        for (GameAppInfo info : installedLauncherApps()) {
            try {
                JSONObject item = new JSONObject();
                item.put("key", info.key);
                item.put("label", info.label);
                item.put("package", info.packageName);
                item.put("system", info.system);
                item.put("game", info.game);
                array.put(item);
            } catch (Exception ignored) {
                // Skip a malformed choice.
            }
        }
        return array.toString();
    }

    void addRomFolder(Uri treeUri) {
        if (treeUri == null) {
            return;
        }
        try {
            context.getContentResolver().takePersistableUriPermission(treeUri,
                    Intent.FLAG_GRANT_READ_URI_PERMISSION);
        } catch (Exception ignored) {
            // Some providers grant access without a persistable permission.
        }
        List<String> folders = storedFolders();
        String value = treeUri.toString();
        if (!folders.contains(value)) {
            folders.add(value);
        }
        saveFolders(folders);
        folderNotice = "";
        forceRescan();
    }

    void removeRomFolder(String uriText) {
        if (uriText == null) {
            return;
        }
        List<String> folders = storedFolders();
        if (folders.remove(uriText)) {
            saveFolders(folders);
            try {
                context.getContentResolver().releasePersistableUriPermission(Uri.parse(uriText),
                        Intent.FLAG_GRANT_READ_URI_PERMISSION);
            } catch (Exception ignored) {
                // Permission may already be gone.
            }
            forceRescan();
        }
    }

    String getRomFoldersJson() {
        ensureLoaded();
        JSONObject root = new JSONObject();
        try {
            root.put("allFilesAccess", hasStorageAccess());
            root.put("notice", folderNotice == null ? "" : folderNotice);
            JSONArray defaults = new JSONArray();
            defaults.put("/storage/emulated/0/roms/<platform>/");
            defaults.put("/storage/emulated/0/<platform>/");
            root.put("defaultPaths", defaults);
            JSONArray folders = new JSONArray();
            for (String uri : activeFolders()) {
                JSONObject item = new JSONObject();
                item.put("uri", uri);
                item.put("name", folderName(uri));
                folders.put(item);
            }
            root.put("folders", folders);
        } catch (Exception ignored) {
            // Not reachable for these value types.
        }
        return root.toString();
    }

    private static String folderName(String uriText) {
        try {
            Uri uri = Uri.parse(uriText);
            String last = uri.getLastPathSegment();
            if (last == null) {
                return uriText;
            }
            int colon = last.indexOf(':');
            if (colon >= 0 && colon < last.length() - 1) {
                last = last.substring(colon + 1);
            }
            int slash = last.lastIndexOf('/');
            return slash >= 0 ? last.substring(slash + 1) : last;
        } catch (Exception ignored) {
            return uriText;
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
