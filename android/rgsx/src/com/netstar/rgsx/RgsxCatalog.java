package com.netstar.rgsx;

import android.content.ContentResolver;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.database.Cursor;
import android.net.Uri;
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
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Reads an RGSX catalogue folder chosen with Android's folder picker.
 *
 * <p>The folder layout matches the Windows NetStar RGSX app: one JSON file per platform
 * ({@code snes.json}), an optional {@code platforms.json}, and optional {@code artwork/<id>.png}
 * pictures. Nothing is looked up over the web.
 */
final class RgsxCatalog {

    private static final String PREFS = "rgsx";
    private static final String KEY_URI = "catalogue_uri";
    private static final int MAX_TEXT_BYTES = 64 * 1024 * 1024;
    private static final int MAX_ART_BYTES = 12 * 1024 * 1024;
    private static final Pattern ART_NAME = Pattern.compile("^(\\d+)\\.png$", Pattern.CASE_INSENSITIVE);

    private static final String[] HOSTERS = new String[]{
            "1fichier.com",
            "uptobox.com",
            "rapidgator.net",
            "ddownload.com",
            "nitroflare.com",
            "turbobit.net",
            "hitfile.net",
            "keep2share.cc",
            "fboom.me"
    };

    static final class Platform {
        int id;
        String name;
        String folder;
        String source;
    }

    static final class Game {
        int id;
        String name;
        String file;
        String url;
        String size;
        long bytes;
        String source;
    }

    private final Context context;
    private final SharedPreferences prefs;
    private final Map<Integer, List<Game>> gamesByPlatform = new HashMap<>();
    private final Map<String, String> artData = new HashMap<>();
    private final Set<String> artworkIds = new HashSet<>();

    private List<Platform> platforms = new ArrayList<>();
    private boolean loaded;
    private boolean artworkListed;
    private String loadError = "";
    private String gamesError = "";

    RgsxCatalog(Context context) {
        this.context = context.getApplicationContext();
        this.prefs = this.context.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    String getCatalogueUri() {
        String value = prefs.getString(KEY_URI, "");
        return value == null ? "" : value;
    }

    boolean hasCatalogue() {
        return !getCatalogueUri().isEmpty();
    }

    void setCatalogueUri(Uri uri) {
        if (uri == null) {
            return;
        }
        try {
            context.getContentResolver().takePersistableUriPermission(uri,
                    Intent.FLAG_GRANT_READ_URI_PERMISSION);
        } catch (Exception ignored) {
            // Some file managers do not offer a persistable grant; the read below reports errors.
        }
        prefs.edit().putString(KEY_URI, uri.toString()).apply();
        reset();
        deleteArtworkCache();
    }

    void clearCatalogue() {
        String saved = getCatalogueUri();
        if (!saved.isEmpty()) {
            try {
                context.getContentResolver().releasePersistableUriPermission(Uri.parse(saved),
                        Intent.FLAG_GRANT_READ_URI_PERMISSION);
            } catch (Exception ignored) {
                // The grant may already be gone.
            }
        }
        prefs.edit().remove(KEY_URI).apply();
        reset();
        deleteArtworkCache();
    }

    /** Drops every cache; the next call reads the catalogue folder again. */
    void reset() {
        synchronized (this) {
            platforms = new ArrayList<>();
            gamesByPlatform.clear();
            artData.clear();
            artworkIds.clear();
            loaded = false;
            artworkListed = false;
            loadError = "";
            gamesError = "";
        }
    }

    String folderName() {
        String saved = getCatalogueUri();
        if (saved.isEmpty()) {
            return "";
        }
        try {
            String last = Uri.parse(saved).getLastPathSegment();
            if (last == null) {
                return "Catalogue folder";
            }
            int colon = last.indexOf(':');
            if (colon >= 0 && colon < last.length() - 1) {
                last = last.substring(colon + 1);
            }
            last = Uri.decode(last);
            int slash = last.lastIndexOf('/');
            if (slash >= 0) {
                last = last.substring(slash + 1);
            }
            return last.trim().isEmpty() ? "Catalogue folder" : last.trim();
        } catch (Exception ignored) {
            return "Catalogue folder";
        }
    }

    // --- Documents access ---------------------------------------------------------------------

    private Map<String, String> listChildren(String parentDocumentId) throws Exception {
        Uri treeUri = Uri.parse(getCatalogueUri());
        Uri children = DocumentsContract.buildChildDocumentsUriUsingTree(treeUri, parentDocumentId);
        String[] projection = new String[]{
                DocumentsContract.Document.COLUMN_DOCUMENT_ID,
                DocumentsContract.Document.COLUMN_DISPLAY_NAME
        };
        Map<String, String> result = new LinkedHashMap<>();
        Cursor cursor = context.getContentResolver().query(children, projection, null, null, null);
        if (cursor == null) {
            throw new Exception("The folder picker gave no answer.");
        }
        try {
            while (cursor.moveToNext()) {
                String id = cursor.getString(0);
                String name = cursor.getString(1);
                if (id != null && name != null) {
                    result.put(name, id);
                }
            }
        } finally {
            cursor.close();
        }
        return result;
    }

    private static String findChild(Map<String, String> children, String name) {
        if (children == null || name == null) {
            return null;
        }
        String exact = children.get(name);
        if (exact != null) {
            return exact;
        }
        for (Map.Entry<String, String> entry : children.entrySet()) {
            if (entry.getKey().equalsIgnoreCase(name)) {
                return entry.getValue();
            }
        }
        return null;
    }

    private String treeRootId() {
        return DocumentsContract.getTreeDocumentId(Uri.parse(getCatalogueUri()));
    }

    private String findRelativeDocumentId(String relative) throws Exception {
        String current = treeRootId();
        String[] parts = relative.split("/");
        for (int i = 0; i < parts.length; i++) {
            if (parts[i].isEmpty()) {
                continue;
            }
            Map<String, String> children = listChildren(current);
            String next = findChild(children, parts[i]);
            if (next == null) {
                return null;
            }
            current = next;
        }
        return current;
    }

    private byte[] readDocumentBytes(String documentId, int maxBytes) throws Exception {
        Uri treeUri = Uri.parse(getCatalogueUri());
        Uri documentUri = DocumentsContract.buildDocumentUriUsingTree(treeUri, documentId);
        InputStream in = null;
        try {
            in = context.getContentResolver().openInputStream(documentUri);
            if (in == null) {
                throw new Exception("The file could not be opened.");
            }
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            byte[] buffer = new byte[16 * 1024];
            int total = 0;
            int count;
            while ((count = in.read(buffer)) != -1) {
                total += count;
                if (total > maxBytes) {
                    throw new Exception("The file is too large.");
                }
                out.write(buffer, 0, count);
            }
            return out.toByteArray();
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

    /** Text of a file under the catalogue folder, or null when it is not there. */
    private String readRelativeText(String relative, int maxBytes) throws Exception {
        String id = findRelativeDocumentId(relative);
        if (id == null) {
            return null;
        }
        return new String(readDocumentBytes(id, maxBytes), StandardCharsets.UTF_8);
    }

    private byte[] readRelativeBytes(String relative, int maxBytes) throws Exception {
        String id = findRelativeDocumentId(relative);
        if (id == null) {
            return null;
        }
        return readDocumentBytes(id, maxBytes);
    }

    // --- Platforms ----------------------------------------------------------------------------

    private static JSONArray catalogueRows(String text, String key) throws Exception {
        String trimmed = text.trim();
        if (trimmed.startsWith("[")) {
            return new JSONArray(trimmed);
        }
        if (trimmed.startsWith("{")) {
            JSONObject object = new JSONObject(trimmed);
            JSONArray rows = object.optJSONArray(key);
            return rows == null ? new JSONArray() : rows;
        }
        throw new Exception("That file is not JSON: " + text.substring(0, Math.min(40, text.length())));
    }

    private static String firstNonEmpty(JSONObject row, String... keys) {
        if (row == null) {
            return "";
        }
        for (String key : keys) {
            String value = row.optString(key, "").trim();
            if (!value.isEmpty()) {
                return value;
            }
        }
        return "";
    }

    private static String safeFolder(String value) {
        return value == null ? "" : value.replaceAll("[\\\\/:*?\"<>|]", "").trim();
    }

    private static Platform cleanPlatform(JSONObject row, int index) {
        Platform platform = new Platform();
        String name = firstNonEmpty(row, "name", "platform_name", "title");
        int id = row.optInt("id", 0);
        platform.id = id > 0 ? id : index + 1;
        platform.name = name;
        platform.source = row.optString("source", "").trim();
        String folder = row.optString("folder", "").trim();
        if (folder.isEmpty()) {
            folder = name;
        }
        platform.folder = safeFolder(folder);
        return platform;
    }

    private void loadPlatforms() {
        if (loaded) {
            return;
        }
        loaded = true;
        platforms = new ArrayList<>();
        loadError = "";
        if (!hasCatalogue()) {
            return;
        }
        try {
            String text = readRelativeText("platforms.json", MAX_TEXT_BYTES);
            if (text != null) {
                JSONArray rows = catalogueRows(text, "platforms");
                for (int i = 0; i < rows.length(); i++) {
                    JSONObject row = rows.optJSONObject(i);
                    if (row == null) {
                        continue;
                    }
                    Platform platform = cleanPlatform(row, i);
                    if (!platform.name.isEmpty() && !platform.folder.isEmpty()) {
                        platforms.add(platform);
                    }
                }
            } else {
                Map<String, String> children = listChildren(treeRootId());
                List<String> files = new ArrayList<>();
                for (String name : children.keySet()) {
                    if (name.toLowerCase(Locale.ROOT).endsWith(".json")
                            && !name.equalsIgnoreCase("platforms.json")) {
                        files.add(name);
                    }
                }
                Collections.sort(files, new Comparator<String>() {
                    @Override
                    public int compare(String left, String right) {
                        int value = left.compareToIgnoreCase(right);
                        return value != 0 ? value : left.compareTo(right);
                    }
                });
                if (files.isEmpty()) {
                    loadError = "That folder has no platform files, such as snes.json.";
                    return;
                }
                for (int i = 0; i < files.size(); i++) {
                    String base = files.get(i).substring(0, files.get(i).length() - 5);
                    Platform platform = new Platform();
                    platform.id = i + 1;
                    platform.name = base;
                    platform.source = "";
                    platform.folder = safeFolder(base);
                    if (!platform.folder.isEmpty()) {
                        platforms.add(platform);
                    }
                }
            }
            listArtworkIds();
        } catch (SecurityException error) {
            loadError = "The catalogue folder is no longer open. Choose it again.";
        } catch (Exception error) {
            loadError = error.getMessage() == null
                    ? "The catalogue folder could not be read."
                    : error.getMessage();
        }
    }

    private void listArtworkIds() {
        if (artworkListed) {
            return;
        }
        artworkListed = true;
        artworkIds.clear();
        try {
            Map<String, String> root = listChildren(treeRootId());
            String artDirId = findChild(root, "artwork");
            if (artDirId == null) {
                return;
            }
            for (String name : listChildren(artDirId).keySet()) {
                Matcher matcher = ART_NAME.matcher(name);
                if (matcher.matches()) {
                    artworkIds.add(matcher.group(1));
                }
            }
        } catch (Exception ignored) {
            // A platform without artwork keeps its letter tile.
        }
    }

    Platform platformById(int id) {
        loadPlatforms();
        for (Platform platform : platforms) {
            if (platform.id == id) {
                return platform;
            }
        }
        return null;
    }

    String getCatalogueJson() {
        loadPlatforms();
        JSONObject root = new JSONObject();
        try {
            root.put("configured", hasCatalogue());
            root.put("folderName", folderName());
            root.put("uri", getCatalogueUri());
            root.put("error", loadError == null ? "" : loadError);
            JSONArray array = new JSONArray();
            for (Platform platform : platforms) {
                JSONObject item = new JSONObject();
                item.put("id", platform.id);
                item.put("name", platform.name);
                item.put("folder", platform.folder);
                item.put("source", platform.source == null ? "" : platform.source);
                item.put("hasArt", artworkIds.contains(String.valueOf(platform.id)));
                array.put(item);
            }
            root.put("platforms", array);
        } catch (Exception ignored) {
            // Not reachable for these value types.
        }
        return root.toString();
    }

    // --- Games --------------------------------------------------------------------------------

    static String sourceOf(String rawUrl) {
        String url = rawUrl == null ? "" : rawUrl.trim();
        if (url.matches("(?i)^rgsx\\+torrent:.*")) {
            return "torrent";
        }
        if (url.matches("(?i)^magnet:.*")) {
            return "magnet";
        }
        if (isHosterLink(url)) {
            return "hoster";
        }
        if (url.matches("(?i)^https?://.*")) {
            return "direct";
        }
        return "unsupported";
    }

    private static boolean isHosterLink(String url) {
        try {
            Uri uri = Uri.parse(url);
            String host = uri.getHost();
            if (host == null) {
                return false;
            }
            host = host.toLowerCase(Locale.ROOT);
            if (host.startsWith("www.")) {
                host = host.substring(4);
            }
            for (String hoster : HOSTERS) {
                if (host.equals(hoster) || host.endsWith("." + hoster)) {
                    return true;
                }
            }
            return false;
        } catch (Exception ignored) {
            return false;
        }
    }

    private static long sizeToBytes(String text) {
        if (text == null) {
            return 0;
        }
        Matcher matcher = Pattern.compile("^\\s*([\\d.]+)\\s*(B|K|KB|M|MB|G|GB|T|TB)\\s*$",
                Pattern.CASE_INSENSITIVE).matcher(text.trim());
        if (!matcher.matches()) {
            return 0;
        }
        double number;
        try {
            number = Double.parseDouble(matcher.group(1));
        } catch (Exception ignored) {
            return 0;
        }
        String unit = matcher.group(2).toUpperCase(Locale.ROOT);
        double factor;
        if (unit.equals("B")) {
            factor = 1;
        } else if (unit.equals("KB") || unit.equals("K")) {
            factor = 1024d;
        } else if (unit.equals("MB") || unit.equals("M")) {
            factor = 1024d * 1024d;
        } else if (unit.equals("GB") || unit.equals("G")) {
            factor = 1024d * 1024d * 1024d;
        } else {
            factor = 1024d * 1024d * 1024d * 1024d;
        }
        return Math.round(number * factor);
    }

    private List<Game> loadGames(int platformId) {
        synchronized (this) {
            List<Game> cached = gamesByPlatform.get(platformId);
            if (cached != null) {
                return cached;
            }
        }
        Platform platform = platformById(platformId);
        List<Game> games = new ArrayList<>();
        if (platform == null || !hasCatalogue()) {
            synchronized (this) {
                gamesByPlatform.put(platformId, games);
            }
            return games;
        }
        String text = null;
        try {
            // The file is named after the platform folder first, then a games folder, then the id.
            if (!platform.folder.isEmpty()) {
                text = readRelativeText(platform.folder + ".json", MAX_TEXT_BYTES);
                if (text == null) {
                    text = readRelativeText("games/" + platform.folder + ".json", MAX_TEXT_BYTES);
                }
            }
            if (text == null) {
                text = readRelativeText("games/" + platformId + ".json", MAX_TEXT_BYTES);
            }
            if (text != null) {
                JSONArray rows = catalogueRows(text, "games");
                for (int i = 0; i < rows.length(); i++) {
                    Object item = rows.opt(i);
                    JSONObject row = null;
                    if (item instanceof JSONArray) {
                        JSONArray cells = (JSONArray) item;
                        row = new JSONObject();
                        row.put("name", cells.optString(0, ""));
                        row.put("url", cells.optString(1, ""));
                        row.put("size", cells.optString(2, ""));
                    } else if (item instanceof JSONObject) {
                        row = (JSONObject) item;
                    }
                    if (row == null) {
                        continue;
                    }
                    String url = firstNonEmpty(row, "url", "link");
                    String file = firstNonEmpty(row, "file", "filename", "name");
                    String name = firstNonEmpty(row, "display_name", "title", "name");
                    if (name.isEmpty()) {
                        name = file;
                    }
                    if (name.isEmpty() || url.isEmpty()) {
                        continue;
                    }
                    Game game = new Game();
                    int id = row.optInt("id", 0);
                    game.id = id > 0 ? id : i + 1;
                    game.name = name;
                    game.file = file.isEmpty() ? name : file;
                    game.url = url;
                    game.size = row.optString("size", "").trim();
                    long bytes = row.optLong("size_bytes", 0);
                    game.bytes = bytes > 0 ? bytes : sizeToBytes(game.size);
                    game.source = sourceOf(url);
                    games.add(game);
                }
            }
        } catch (Exception error) {
            // The platform opens with an empty list and the page shows the reason from getGamesJson.
            synchronized (this) {
                gamesByPlatform.put(platformId, new ArrayList<Game>());
            }
            gamesError = error.getMessage() == null ? "The catalogue file could not be read."
                    : error.getMessage();
            return new ArrayList<>();
        }
        synchronized (this) {
            gamesByPlatform.put(platformId, games);
        }
        return games;
    }

    String getGamesJson(String platformIdText) {
        JSONObject root = new JSONObject();
        try {
            int platformId;
            try {
                platformId = Integer.parseInt(platformIdText);
            } catch (Exception error) {
                root.put("games", new JSONArray());
                root.put("error", "Unknown platform.");
                return root.toString();
            }
            loadPlatforms();
            Platform platform = platformById(platformId);
            JSONArray array = new JSONArray();
            if (platform == null) {
                root.put("games", array);
                root.put("error", "Unknown platform.");
                return root.toString();
            }
            List<Game> games = loadGames(platformId);
            for (Game game : games) {
                JSONObject item = new JSONObject();
                item.put("id", game.id);
                item.put("name", game.name);
                item.put("file", game.file);
                item.put("size", game.size == null ? "" : game.size);
                item.put("bytes", game.bytes);
                item.put("source", game.source);
                array.put(item);
            }
            root.put("games", array);
            root.put("error", gamesError == null ? "" : gamesError);
        } catch (Exception ignored) {
            // Not reachable for these value types.
        }
        return root.toString();
    }

    Game findGame(int platformId, int gameId) {
        for (Game game : loadGames(platformId)) {
            if (game.id == gameId) {
                return game;
            }
        }
        return null;
    }

    // --- Platform artwork ---------------------------------------------------------------------

    private void deleteArtworkCache() {
        File dir = new File(context.getFilesDir(), "artwork");
        File[] files = dir.listFiles();
        if (files != null) {
            for (File file : files) {
                file.delete();
            }
        }
    }

    private byte[] readInternalArt(String id) {
        File file = new File(new File(context.getFilesDir(), "artwork"), id + ".png");
        if (!file.isFile() || file.length() <= 0 || file.length() > MAX_ART_BYTES) {
            return null;
        }
        FileInputStream in = null;
        try {
            in = new FileInputStream(file);
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            byte[] buffer = new byte[16 * 1024];
            int count;
            while ((count = in.read(buffer)) != -1) {
                out.write(buffer, 0, count);
            }
            return out.toByteArray();
        } catch (Exception ignored) {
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

    private void writeInternalArt(String id, byte[] bytes) {
        File dir = new File(context.getFilesDir(), "artwork");
        if (!dir.isDirectory() && !dir.mkdirs()) {
            return;
        }
        FileOutputStream out = null;
        try {
            out = new FileOutputStream(new File(dir, id + ".png"));
            out.write(bytes);
        } catch (Exception ignored) {
            // The picture is still shown from memory this session.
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

    String getPlatformArt(String platformIdText) {
        loadPlatforms();
        if (!artworkIds.contains(platformIdText)) {
            return "";
        }
        synchronized (this) {
            String saved = artData.get(platformIdText);
            if (saved != null) {
                return saved;
            }
        }
        try {
            byte[] bytes = readInternalArt(platformIdText);
            if (bytes == null) {
                bytes = readRelativeBytes("artwork/" + platformIdText + ".png", MAX_ART_BYTES);
                if (bytes == null || bytes.length == 0) {
                    return "";
                }
                writeInternalArt(platformIdText, bytes);
            }
            String data = "data:image/png;base64,"
                    + Base64.encodeToString(bytes, Base64.NO_WRAP);
            synchronized (this) {
                artData.put(platformIdText, data);
            }
            return data;
        } catch (Exception ignored) {
            return "";
        }
    }
}
