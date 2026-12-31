package com.netstar.launcher;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.net.ConnectivityManager;
import android.net.Network;
import android.os.Build;
import android.os.IBinder;

import org.json.JSONObject;

import java.net.SocketTimeoutException;

/**
 * Keeps one live WebSocket connection open to the paired NetStar Launcher on Windows while the
 * user is paired. The computer's Settings → Devices then shows the phone as connected, and a reply
 * typed there to a phone notification arrives here and is posted as a local notification.
 *
 * It runs as a quiet foreground service of type connectedDevice. When the socket drops or the
 * Wi-Fi changes it reconnects with a short backoff. If the computer has forgotten the phone
 * (expired), it joins again by itself, the same way NetStar Remote does.
 */
public class LinkService extends Service {
    static final String ACTION_RECONNECT = "com.netstar.launcher.LINK_RECONNECT";
    private static final String CHANNEL = "link";
    private static final int NOTICE_ID = 1001;
    private static final int REPLY_ID_FIRST = 130000;
    private static final int CONNECT_TIMEOUT_MS = 6000;
    private static final int POLL_MS = 15000;
    private static final int HEARTBEAT_MS = 60000;
    private static final int STALE_MS = 150000;
    private static final int[] BACKOFF_MS = {1000, 2000, 4000, 8000, 15000};

    // True while the service is created. It lets the activity start the service only once.
    private static volatile boolean running;

    private final Object wake = new Object();
    private volatile LinkSocket socket;
    private volatile boolean nudged;
    private volatile Thread worker;
    private ConnectivityManager.NetworkCallback networkCallback;
    private int replySeq;

    /** Starts the service for a paired computer and asks it to reconnect now. */
    static void startOrReconnect(Context context) {
        if (RemoteLink.relayAddress(context).isEmpty()) return;
        start(context, ACTION_RECONNECT);
    }

    /** Starts the service if it is not already running and a computer is saved. */
    static void ensureStarted(Context context) {
        if (running || RemoteLink.relayAddress(context).isEmpty()) return;
        start(context, null);
    }

    static void stop(Context context) {
        try {
            context.stopService(new Intent(context, LinkService.class));
        } catch (Exception ignored) {
            // The service was not running.
        }
    }

    private static void start(Context context, String action) {
        try {
            Intent intent = new Intent(context, LinkService.class);
            if (action != null) intent.setAction(action);
            context.startForegroundService(intent);
        } catch (Exception ignored) {
            // Android may refuse a background start; the next time the app is open it tries again.
        }
    }

    @Override
    public void onCreate() {
        super.onCreate();
        running = true;
        ensureChannel();
        try {
            ConnectivityManager manager =
                    (ConnectivityManager) getSystemService(Context.CONNECTIVITY_SERVICE);
            if (manager != null) {
                networkCallback = new ConnectivityManager.NetworkCallback() {
                    @Override
                    public void onAvailable(Network network) {
                        nudge();
                    }

                    @Override
                    public void onLost(Network network) {
                        nudge();
                    }
                };
                manager.registerDefaultNetworkCallback(networkCallback);
            }
        } catch (Exception ignored) {
            networkCallback = null;
        }
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        String address = RemoteLink.relayAddress(this);
        if (address.isEmpty()) {
            running = false;
            stopSelf();
            return START_NOT_STICKY;
        }
        String host = RemoteLink.relayHost(this);
        showForeground(host.isEmpty() ? "Connecting to the computer…" : "Connecting to " + host + "…");
        if (worker == null || !worker.isAlive()) {
            Thread thread = new Thread(new Runnable() {
                @Override
                public void run() {
                    runLink();
                }
            }, "netstar-link");
            worker = thread;
            thread.start();
        }
        if (intent != null && ACTION_RECONNECT.equals(intent.getAction())) {
            nudge();
        }
        return START_STICKY;
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }

    @Override
    public void onDestroy() {
        running = false;
        nudged = true;
        LinkSocket link = socket;
        socket = null;
        if (link != null) link.close();
        Thread thread = worker;
        worker = null;
        if (thread != null) thread.interrupt();
        synchronized (wake) {
            wake.notifyAll();
        }
        if (networkCallback != null) {
            try {
                ConnectivityManager manager =
                        (ConnectivityManager) getSystemService(Context.CONNECTIVITY_SERVICE);
                if (manager != null) manager.unregisterNetworkCallback(networkCallback);
            } catch (Exception ignored) {
                // Already gone with the process.
            }
            networkCallback = null;
        }
        super.onDestroy();
    }

    /** Closes the current socket so the worker reconnects at once (network change or a nudge). */
    private void nudge() {
        nudged = true;
        LinkSocket link = socket;
        if (link != null) link.close();
        synchronized (wake) {
            wake.notifyAll();
        }
    }

    private void runLink() {
        int failures = 0;
        while (running) {
            if (nudged) {
                nudged = false;
                failures = 0;
            }
            String address = RemoteLink.relayAddress(this);
            if (address.isEmpty()) break;
            String host = RemoteLink.relayHost(this);
            updateNotice(host.isEmpty()
                    ? "Connecting to the computer…"
                    : "Connecting to " + host + "…");

            LinkSocket link = null;
            try {
                link = LinkSocket.open(address, CONNECT_TIMEOUT_MS);
                socket = link;
                if (!running) break;

                String token = RemoteLink.relayToken(this);
                String device = RemoteLink.deviceName();
                boolean access = RemoteLink.notificationAccessEnabled(this);
                link.sendText(token.isEmpty()
                        ? PairingClient.auto(device, access)
                        : PairingClient.hello(token, device, access));
                link.setReadTimeout(POLL_MS);

                long lastPing = System.currentTimeMillis();
                while (running) {
                    JSONObject message;
                    try {
                        message = link.readMessage();
                    } catch (SocketTimeoutException quiet) {
                        long now = System.currentTimeMillis();
                        if (now - link.lastActivity() > STALE_MS) break;
                        if (now - lastPing >= HEARTBEAT_MS) {
                            link.sendPing();
                            lastPing = now;
                        }
                        continue;
                    }
                    if (message == null) break;

                    String type = message.optString("t");
                    if ("reply".equals(type)) {
                        showReply(message, RemoteLink.relayHost(this), host);
                    } else if ("expired".equals(type)) {
                        // The computer forgot this phone: join again by itself, like NetStar Remote.
                        RemoteLink.clearToken(this);
                        link.sendText(PairingClient.auto(
                                RemoteLink.deviceName(), RemoteLink.notificationAccessEnabled(this)));
                    } else if ("paired".equals(type)) {
                        String fresh = message.optString("token");
                        String from = message.optString("host");
                        if (from.isEmpty()) from = host;
                        if (!fresh.isEmpty()) RemoteLink.savePairing(this, address, fresh, from);
                        host = from;
                        failures = 0;
                        updateNotice(connectedText(host, address));
                    } else if ("welcome".equals(type)) {
                        String from = message.optString("host");
                        if (from.isEmpty()) from = host;
                        RemoteLink.saveHost(this, from);
                        host = from;
                        failures = 0;
                        updateNotice(connectedText(host, address));
                    } else if ("denied".equals(type)) {
                        // Not allowed to join now; wait and try again below.
                        break;
                    }
                    // "ping" and other notices need no answer from the phone here.
                }
            } catch (Exception error) {
                // The computer is away or the link dropped; retry with backoff below.
            } finally {
                if (socket == link) socket = null;
                if (link != null) link.close();
            }

            if (!running) break;
            if (RemoteLink.relayAddress(this).isEmpty()) break;
            if (nudged) {
                nudged = false;
                failures = 0;
                continue;
            }
            int waitMs = BACKOFF_MS[Math.min(failures, BACKOFF_MS.length - 1)];
            failures++;
            waitForRetry(waitMs);
        }
        stopSelf();
    }

    private void waitForRetry(int waitMs) {
        long until = System.currentTimeMillis() + waitMs;
        synchronized (wake) {
            while (running && !nudged) {
                long left = until - System.currentTimeMillis();
                if (left <= 0) break;
                try {
                    wake.wait(left);
                } catch (InterruptedException stop) {
                    break;
                }
            }
        }
    }

    private static String connectedText(String host, String address) {
        String name = host == null || host.isEmpty() ? address : host;
        return "Connected to " + name + ".";
    }

    /** Posts a reply typed on Windows as a local notification on this phone. */
    private void showReply(JSONObject message, String savedHost, String sessionHost) {
        String text = message.optString("text").trim();
        if (text.isEmpty()) return;
        String from = savedHost == null ? "" : savedHost.trim();
        if (from.isEmpty() && sessionHost != null) from = sessionHost.trim();
        String original = message.optString("title").trim();
        String title = !original.isEmpty()
                ? original
                : (from.isEmpty() ? "Reply from Windows" : "Reply from " + from);
        String body = from.isEmpty() ? "Reply: " + text : "Reply from " + from + ": " + text;
        int id = REPLY_ID_FIRST + (replySeq++ % 1000);
        Notifications.post(this, title, body, id);
    }

    private void ensureChannel() {
        NotificationManager manager = getSystemService(NotificationManager.class);
        if (manager == null) return;
        NotificationChannel channel = new NotificationChannel(
                CHANNEL, "Phone link", NotificationManager.IMPORTANCE_LOW);
        channel.setDescription("Keeps this phone linked to the launcher on Windows");
        channel.setShowBadge(false);
        manager.createNotificationChannel(channel);
    }

    private void showForeground(String text) {
        Notification notice = buildNotice(text);
        try {
            if (Build.VERSION.SDK_INT >= 29) {
                startForeground(NOTICE_ID, notice, ServiceInfo.FOREGROUND_SERVICE_TYPE_CONNECTED_DEVICE);
            } else {
                startForeground(NOTICE_ID, notice);
            }
        } catch (Exception error) {
            try {
                startForeground(NOTICE_ID, notice);
            } catch (Exception ignored) {
                running = false;
                stopSelf();
            }
        }
    }

    private void updateNotice(String text) {
        if (!running) return;
        try {
            NotificationManager manager = getSystemService(NotificationManager.class);
            if (manager != null) manager.notify(NOTICE_ID, buildNotice(text));
        } catch (Exception ignored) {
            // The status line is a convenience; the link itself does not depend on it.
        }
    }

    private Notification buildNotice(String text) {
        Intent open = new Intent(this, MainActivity.class);
        open.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        PendingIntent contentIntent = PendingIntent.getActivity(
                this, 1, open,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        return new Notification.Builder(this, CHANNEL)
                .setSmallIcon(R.drawable.ic_stat_netstar)
                .setContentTitle("Launcher link")
                .setContentText(text)
                .setOngoing(true)
                .setShowWhen(false)
                .setOnlyAlertOnce(true)
                .setContentIntent(contentIntent)
                .build();
    }
}
