package com.netstar.rgsx;

import android.Manifest;
import android.content.Context;
import android.content.pm.PackageManager;
import android.os.Build;
import android.os.Environment;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.SocketTimeoutException;
import java.net.URL;
import java.net.UnknownHostException;
import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.List;

/**
 * Direct http(s) download queue for NetStar RGSX.
 *
 * <p>Files go into {@code /storage/emulated/0/roms/<platform folder>/}, the same default ROM
 * folders NetStar Games reads. Up to two downloads run at once. A partial download stays in a
 * {@code .part} file and resumes with a Range request the next time the row is downloaded.
 */
final class RgsxDownloader {

    private static final int MAX_ACTIVE = 2;
    private static final int MAX_REDIRECTS = 8;
    private static final int CONNECT_TIMEOUT_MS = 20000;
    private static final int READ_TIMEOUT_MS = 30000;
    private static final String USER_AGENT = "NetStar-RGSX-Android/1.0 (RGSX catalogue client)";

    private static final class Cancelled extends Exception {
        Cancelled() {
            super("Cancelled");
        }
    }

    private static final class Job {
        int id;
        int platformId;
        int gameId;
        String name;
        String platformName;
        String folder;
        String fileName;
        String url;
        String path;
        volatile String state = "queued";
        volatile long received;
        volatile long bytes;
        volatile String error = "";
        volatile boolean cancel;
        volatile HttpURLConnection connection;
    }

    private final Context context;
    private final RgsxCatalog catalog;
    private final Object lock = new Object();
    private final List<Job> jobs = new ArrayList<>();
    private final ArrayDeque<Job> queue = new ArrayDeque<>();
    private int nextId = 1;
    private int active;
    private boolean shutDown;

    RgsxDownloader(Context context, RgsxCatalog catalog) {
        this.context = context.getApplicationContext();
        this.catalog = catalog;
    }

    static boolean hasStorageAccess(Context context) {
        if (Build.VERSION.SDK_INT >= 30) {
            return Environment.isExternalStorageManager();
        }
        return context.checkSelfPermission(Manifest.permission.WRITE_EXTERNAL_STORAGE)
                == PackageManager.PERMISSION_GRANTED
                && context.checkSelfPermission(Manifest.permission.READ_EXTERNAL_STORAGE)
                == PackageManager.PERMISSION_GRANTED;
    }

    private static String safeFileName(String value, int gameId) {
        String name = value == null ? "" : value.trim();
        int slash = Math.max(name.lastIndexOf('/'), name.lastIndexOf('\\'));
        if (slash >= 0) {
            name = name.substring(slash + 1);
        }
        name = name.replaceAll("[\\p{Cntrl}:*?\"<>|]", "_").trim();
        while (name.endsWith(".")) {
            name = name.substring(0, name.length() - 1).trim();
        }
        if (name.isEmpty() || name.equals(".") || name.equals("..")) {
            name = "game-" + gameId + ".bin";
        }
        if (name.length() > 180) {
            name = name.substring(0, 180);
        }
        return name;
    }

    private static String safeFolder(String value) {
        String folder = value == null ? "" : value.replaceAll("[\\\\/:*?\"<>|]", "").trim();
        return folder.equals(".") || folder.equals("..") ? "" : folder;
    }

    JSONObject start(RgsxCatalog.Platform platform, RgsxCatalog.Game game) {
        JSONObject response = new JSONObject();
        try {
            if (platform == null || game == null) {
                response.put("ok", false);
                response.put("error", "That game is not in the catalogue any more.");
                return response;
            }
            if (!"direct".equals(game.source)) {
                String reason;
                if ("torrent".equals(game.source) || "magnet".equals(game.source)) {
                    reason = "Torrent and magnet links are not supported in this version.";
                } else if ("hoster".equals(game.source)) {
                    reason = "Hoster links such as 1fichier are not supported in this version.";
                } else {
                    reason = "This row is not a direct http(s) file link.";
                }
                response.put("ok", false);
                response.put("error", reason);
                return response;
            }
            if (!hasStorageAccess(context)) {
                response.put("ok", false);
                response.put("error", "Allow file access in Settings first, so NetStar RGSX can write to the ROM folder.");
                return response;
            }
            String folder = safeFolder(platform.folder);
            if (folder.isEmpty()) {
                response.put("ok", false);
                response.put("error", "This platform has no valid folder name.");
                return response;
            }
            String fileName = safeFileName(game.file == null || game.file.isEmpty()
                    ? game.name : game.file, game.id);
            File root = new File(Environment.getExternalStorageDirectory(), "roms");
            File dir = new File(root, folder);
            File dest = new File(dir, fileName);
            String path = dest.getAbsolutePath();

            synchronized (lock) {
                for (Job existing : jobs) {
                    if (existing.path.equals(path)
                            && ("queued".equals(existing.state) || "downloading".equals(existing.state))) {
                        response.put("ok", true);
                        response.put("id", existing.id);
                        response.put("duplicate", true);
                        return response;
                    }
                }
                // A finished, failed or cancelled row for the same file is replaced by the new try.
                List<Job> stale = new ArrayList<>();
                for (Job existing : jobs) {
                    if (existing.path.equals(path)) {
                        stale.add(existing);
                    }
                }
                jobs.removeAll(stale);

                if (game.bytes > 0) {
                    long usable = dir.isDirectory() ? dir.getUsableSpace() : root.getUsableSpace();
                    if (usable > 0 && game.bytes > usable) {
                        response.put("ok", false);
                        response.put("error", "Not enough free space for " + game.name + ".");
                        return response;
                    }
                }

                Job job = new Job();
                job.id = nextId++;
                job.platformId = platform.id;
                job.gameId = game.id;
                job.name = game.name;
                job.platformName = platform.name;
                job.folder = folder;
                job.fileName = fileName;
                job.url = game.url;
                job.path = path;
                job.bytes = game.bytes > 0 ? game.bytes : 0;
                jobs.add(job);
                queue.add(job);
                schedule();
                response.put("ok", true);
                response.put("id", job.id);
            }
        } catch (Exception error) {
            try {
                response.put("ok", false);
                response.put("error", "That download could not be queued.");
            } catch (Exception ignored) {
                // Not reachable.
            }
        }
        return response;
    }

    /** Must be called while holding {@link #lock}. */
    private void schedule() {
        while (!shutDown && active < MAX_ACTIVE && !queue.isEmpty()) {
            Job job = queue.poll();
            if (job == null || job.cancel) {
                continue;
            }
            job.state = "downloading";
            active++;
            Thread thread = new Thread(new Runnable() {
                @Override
                public void run() {
                    runJob(job);
                }
            }, "netstar-rgsx-download");
            thread.setDaemon(true);
            thread.start();
        }
    }

    private void runJob(Job job) {
        try {
            download(job);
            synchronized (lock) {
                if (job.cancel) {
                    job.state = "cancelled";
                    job.error = "";
                } else {
                    job.state = "done";
                    job.error = "";
                    if (job.bytes <= 0) {
                        job.bytes = job.received;
                    }
                }
            }
        } catch (Cancelled error) {
            synchronized (lock) {
                job.state = "cancelled";
                job.error = "";
            }
        } catch (Exception error) {
            synchronized (lock) {
                if (job.cancel) {
                    job.state = "cancelled";
                    job.error = "";
                } else {
                    job.state = "failed";
                    job.error = friendlyError(error);
                }
            }
        } finally {
            HttpURLConnection connection = job.connection;
            job.connection = null;
            if (connection != null) {
                try {
                    connection.disconnect();
                } catch (Exception ignored) {
                    // Already gone.
                }
            }
            synchronized (lock) {
                active = Math.max(0, active - 1);
                schedule();
            }
        }
    }

    private static String friendlyError(Exception error) {
        if (error instanceof UnknownHostException) {
            return "Could not find the server. Check the connection.";
        }
        if (error instanceof SocketTimeoutException) {
            return "The server took too long to answer.";
        }
        String message = error.getMessage();
        return message == null || message.trim().isEmpty() ? "The download failed." : message;
    }

    private static void checkCancelled(Job job) throws Cancelled {
        if (job.cancel) {
            throw new Cancelled();
        }
    }

    private HttpURLConnection openFollowingRedirects(URL start, Job job, long rangeFrom)
            throws Exception {
        URL current = start;
        for (int hop = 0; hop <= MAX_REDIRECTS; hop++) {
            checkCancelled(job);
            HttpURLConnection connection = (HttpURLConnection) current.openConnection();
            connection.setInstanceFollowRedirects(false);
            connection.setConnectTimeout(CONNECT_TIMEOUT_MS);
            connection.setReadTimeout(READ_TIMEOUT_MS);
            connection.setRequestProperty("User-Agent", USER_AGENT);
            connection.setRequestProperty("Accept", "*/*");
            if (rangeFrom > 0) {
                connection.setRequestProperty("Range", "bytes=" + rangeFrom + "-");
            }
            job.connection = connection;
            int code;
            try {
                code = connection.getResponseCode();
            } catch (IOException error) {
                if (job.cancel) {
                    throw new Cancelled();
                }
                throw error;
            }
            if (code == 301 || code == 302 || code == 303 || code == 307 || code == 308) {
                String location = connection.getHeaderField("Location");
                connection.disconnect();
                job.connection = null;
                if (location == null || location.trim().isEmpty()) {
                    throw new IOException("The server sent a redirect with no address.");
                }
                current = new URL(current, location.trim());
                String protocol = current.getProtocol();
                if (!"http".equalsIgnoreCase(protocol) && !"https".equalsIgnoreCase(protocol)) {
                    throw new IOException("The server sent a link that is not http(s).");
                }
                continue;
            }
            return connection;
        }
        throw new IOException("Too many redirects.");
    }

    private void download(Job job) throws Exception {
        URL url = new URL(job.url);
        String protocol = url.getProtocol();
        if (!"http".equalsIgnoreCase(protocol) && !"https".equalsIgnoreCase(protocol)) {
            throw new IOException("This link is not a direct http(s) file link.");
        }
        File dir = new File(new File(Environment.getExternalStorageDirectory(), "roms"), job.folder);
        if (!dir.isDirectory() && !dir.mkdirs()) {
            throw new IOException("Cannot create " + dir.getAbsolutePath()
                    + ". Allow file access in Settings.");
        }
        File dest = new File(dir, job.fileName);
        File part = new File(dir, job.fileName + ".part");

        long existing = part.isFile() ? part.length() : 0;
        for (int attempt = 0; attempt < 2; attempt++) {
            checkCancelled(job);
            HttpURLConnection connection = openFollowingRedirects(url, job, existing);
            int code = connection.getResponseCode();
            if (code == 416 && existing > 0 && attempt == 0) {
                // The partial file does not match what the server has; start over once.
                connection.disconnect();
                job.connection = null;
                part.delete();
                existing = 0;
                continue;
            }
            if (code != 200 && code != 206) {
                String reason = connection.getResponseMessage();
                throw new IOException("The server answered HTTP " + code
                        + (reason == null || reason.trim().isEmpty() ? "" : " " + reason) + ".");
            }
            boolean append = code == 206 && existing > 0;
            long offset = append ? existing : 0;
            long contentLength = connection.getContentLengthLong();
            long total = contentLength >= 0 ? offset + contentLength : 0;
            if (total > 0) {
                job.bytes = total;
            }
            job.received = offset;

            InputStream in = null;
            FileOutputStream out = null;
            try {
                in = connection.getInputStream();
                out = new FileOutputStream(part, append);
                byte[] buffer = new byte[64 * 1024];
                long count = offset;
                int read;
                while ((read = in.read(buffer)) != -1) {
                    checkCancelled(job);
                    out.write(buffer, 0, read);
                    count += read;
                    job.received = count;
                }
                out.flush();
                job.received = count;
                if (dest.exists() && !dest.delete()) {
                    throw new IOException("Could not replace " + dest.getName() + ".");
                }
                if (!part.renameTo(dest)) {
                    throw new IOException("Could not save " + dest.getName() + ".");
                }
                return;
            } catch (IOException error) {
                if (job.cancel) {
                    throw new Cancelled();
                }
                throw error;
            } finally {
                if (out != null) {
                    try {
                        out.close();
                    } catch (Exception ignored) {
                        // Already closed.
                    }
                }
                if (in != null) {
                    try {
                        in.close();
                    } catch (Exception ignored) {
                        // Already closed.
                    }
                }
                HttpURLConnection held = job.connection;
                job.connection = null;
                if (held != null) {
                    try {
                        held.disconnect();
                    } catch (Exception ignored) {
                        // Already gone.
                    }
                }
            }
        }
        throw new IOException("The server refused to send the file.");
    }

    void cancel(String jobIdText) {
        int id = parseInt(jobIdText, 0);
        HttpURLConnection connection = null;
        synchronized (lock) {
            for (Job job : jobs) {
                if (job.id != id) {
                    continue;
                }
                if ("queued".equals(job.state)) {
                    job.cancel = true;
                    job.state = "cancelled";
                    job.error = "";
                    queue.remove(job);
                } else if ("downloading".equals(job.state)) {
                    job.cancel = true;
                    connection = job.connection;
                }
                break;
            }
        }
        if (connection != null) {
            try {
                connection.disconnect();
            } catch (Exception ignored) {
                // The worker also sees the cancel flag.
            }
        }
    }

    void clear(String jobIdText) {
        int id = parseInt(jobIdText, 0);
        synchronized (lock) {
            List<Job> remove = new ArrayList<>();
            for (Job job : jobs) {
                if (job.id == id && !"queued".equals(job.state) && !"downloading".equals(job.state)) {
                    remove.add(job);
                }
            }
            jobs.removeAll(remove);
        }
    }

    /** Stops every download when the page closes; partial files stay for the next try. */
    void shutdown() {
        List<HttpURLConnection> connections = new ArrayList<>();
        synchronized (lock) {
            shutDown = true;
            for (Job job : jobs) {
                if ("queued".equals(job.state) || "downloading".equals(job.state)) {
                    job.cancel = true;
                    if ("queued".equals(job.state)) {
                        job.state = "cancelled";
                    }
                    if (job.connection != null) {
                        connections.add(job.connection);
                    }
                }
            }
            queue.clear();
        }
        for (HttpURLConnection connection : connections) {
            try {
                connection.disconnect();
            } catch (Exception ignored) {
                // The worker also sees the cancel flag.
            }
        }
    }

    String getDownloadsJson() {
        JSONArray array = new JSONArray();
        synchronized (lock) {
            for (Job job : jobs) {
                try {
                    JSONObject item = new JSONObject();
                    item.put("id", job.id);
                    item.put("platformId", job.platformId);
                    item.put("gameId", job.gameId);
                    item.put("name", job.name);
                    item.put("platformName", job.platformName);
                    item.put("folder", job.folder);
                    item.put("fileName", job.fileName);
                    item.put("state", job.state);
                    item.put("received", job.received);
                    item.put("bytes", job.bytes);
                    item.put("error", job.error == null ? "" : job.error);
                    array.put(item);
                } catch (Exception ignored) {
                    // Skip a malformed entry.
                }
            }
        }
        return array.toString();
    }

    private static int parseInt(String text, int fallback) {
        try {
            return Integer.parseInt(String.valueOf(text).trim());
        } catch (Exception ignored) {
            return fallback;
        }
    }
}
