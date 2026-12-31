package com.netstar.launcher;

import android.content.Context;
import android.content.SharedPreferences;
import android.os.Build;
import android.provider.Settings;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;

/**
 * The link from this launcher to NetStar Launcher on Windows, for sending phone notifications there.
 * The phone server on the computer is the same one NetStar Remote uses: UDP discovery on port 8786,
 * automatic pairing over the WebSocket at /ws, and one HTTP POST to /notify for each notification.
 * The computer address and its pairing token stay in this app's own preferences; nothing goes
 * anywhere except that computer on the local network.
 */
final class RemoteLink {
    static final String PREFS = "relay";
    private static final String KEY_ADDRESS = "address";
    private static final String KEY_TOKEN = "token";
    private static final String KEY_HOST = "host";

    private RemoteLink() {}

    private static SharedPreferences prefs(Context context) {
        return context.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    /** The name the computer shows for this phone. */
    static String deviceName() {
        String model = Build.MODEL == null ? "" : Build.MODEL.trim();
        if (model.isEmpty()) return "Android phone";
        return model.length() > 40 ? model.substring(0, 40) : model;
    }

    /** True after the user allows NetStar Launcher in Android's notification access list. */
    static boolean notificationAccessEnabled(Context context) {
        try {
            String enabled = Settings.Secure.getString(
                    context.getContentResolver(), "enabled_notification_listeners");
            return enabled != null && enabled.contains(context.getPackageName());
        } catch (Exception error) {
            return false;
        }
    }

    static JSONObject status(Context context) {
        JSONObject out = new JSONObject();
        try {
            SharedPreferences saved = prefs(context);
            String address = saved.getString(KEY_ADDRESS, "");
            String token = saved.getString(KEY_TOKEN, "");
            out.put("paired", !address.isEmpty() && !token.isEmpty());
            out.put("address", address);
            out.put("host", saved.getString(KEY_HOST, ""));
            out.put("deviceName", deviceName());
            out.put("notificationAccess", notificationAccessEnabled(context));
        } catch (Exception ignored) {
            // An empty answer still lets the settings screen draw.
        }
        return out;
    }

    /** The computers that answer the NetStar Remote probe on this Wi-Fi. Blocking, about 2.5 s. */
    static String findComputers() {
        JSONArray entries = new JSONArray();
        for (Discovery.Found entry : Discovery.find()) {
            try {
                JSONObject row = new JSONObject();
                row.put("name", entry.name);
                row.put("address", entry.address);
                entries.put(row);
            } catch (Exception ignored) {
                // One malformed answer is left out; the rest of the list still fills.
            }
        }
        return entries.toString();
    }

    /** Pairs with the computer at the address given, or refreshes an earlier pairing there. Blocking. */
    static JSONObject connect(Context context, String address) {
        JSONObject out = new JSONObject();
        try {
            String base = tidy(address);
            if (base.isEmpty()) {
                out.put("ok", false);
                out.put("error", "That address is not valid.");
                return out;
            }
            SharedPreferences saved = prefs(context);
            // A token from another computer means nothing to this one. A token from the same computer
            // is checked with hello first, so reconnecting keeps one device entry on Windows.
            String oldAddress = saved.getString(KEY_ADDRESS, "");
            String oldToken = saved.getString(KEY_TOKEN, "");
            String token = base.equals(oldAddress) ? oldToken : "";
            PairingClient.Result result = PairingClient.pair(
                    base, token, deviceName(), notificationAccessEnabled(context));
            if (!result.ok) {
                out.put("ok", false);
                out.put("error", result.error);
                return out;
            }
            String host = result.host == null || result.host.isEmpty() ? hostOf(base) : result.host;
            savePairing(context, base, result.token, host);
            // Keep the live link open from now on, so Windows shows this phone as connected.
            LinkService.startOrReconnect(context);
            out.put("ok", true);
            out.put("address", base);
            out.put("host", host);
        } catch (Exception error) {
            try {
                out.put("ok", false);
                out.put("error", "Could not connect to that computer.");
            } catch (Exception ignored) {
                // An empty answer lets the settings screen show its own line.
            }
        }
        return out;
    }

    static void forget(Context context) {
        LinkService.stop(context);
        prefs(context).edit().remove(KEY_ADDRESS).remove(KEY_TOKEN).remove(KEY_HOST).apply();
    }

    /** The saved computer address, or an empty string when no computer is saved. */
    static String relayAddress(Context context) {
        try {
            return prefs(context).getString(KEY_ADDRESS, "");
        } catch (Exception error) {
            return "";
        }
    }

    /** The saved computer name, or an empty string before the first connection. */
    static String relayHost(Context context) {
        try {
            return prefs(context).getString(KEY_HOST, "");
        } catch (Exception error) {
            return "";
        }
    }

    /** True when a computer address and a pairing token are both saved. */
    static boolean isPaired(Context context) {
        return !relayAddress(context).isEmpty() && !relayToken(context).isEmpty();
    }

    static void savePairing(Context context, String address, String token, String host) {
        prefs(context).edit()
                .putString(KEY_ADDRESS, address)
                .putString(KEY_TOKEN, token)
                .putString(KEY_HOST, host)
                .apply();
    }

    static void saveHost(Context context, String host) {
        prefs(context).edit().putString(KEY_HOST, host).apply();
    }

    /** Drops the token but keeps the address, so the service can join again by itself. */
    static void clearToken(Context context) {
        prefs(context).edit().remove(KEY_TOKEN).apply();
    }

    /** Sends one test notification to the paired computer, to check the link from Settings. */
    static JSONObject sendTest(Context context) {
        JSONObject out = new JSONObject();
        try {
            String address = prefs(context).getString(KEY_ADDRESS, "");
            String token = prefs(context).getString(KEY_TOKEN, "");
            if (address.isEmpty() || token.isEmpty()) {
                out.put("ok", false);
                out.put("error", "Connect to a computer first.");
                return out;
            }
            JSONObject payload = new JSONObject();
            payload.put("token", token);
            payload.put("title", "Launcher");
            payload.put("text", "Test notification from " + deviceName() + ".");
            int code = post(address + "notify", payload.toString());
            if (code >= 200 && code < 300) {
                out.put("ok", true);
            } else if (code == 401) {
                out.put("ok", false);
                out.put("error", "This computer does not know this phone any more. Connect again.");
            } else {
                out.put("ok", false);
                out.put("error", "The computer answered " + code + ".");
            }
        } catch (Exception error) {
            try {
                out.put("ok", false);
                out.put("error", "Could not reach the computer. Check that the launcher is open on Windows and both are on the same Wi-Fi.");
            } catch (Exception ignored) {
                // An empty answer lets the settings screen show its own line.
            }
        }
        return out;
    }

    /** The saved notification address (with /notify), or an empty string when not paired. */
    static String notifyTarget(Context context) {
        try {
            String address = prefs(context).getString(KEY_ADDRESS, "");
            String token = prefs(context).getString(KEY_TOKEN, "");
            if (address.isEmpty() || token.isEmpty()) return "";
            return address + "notify";
        } catch (Exception error) {
            return "";
        }
    }

    static String relayToken(Context context) {
        try {
            return prefs(context).getString(KEY_TOKEN, "");
        } catch (Exception error) {
            return "";
        }
    }

    /** One small POST, used by the background listener and by the Settings test. */
    static int post(String target, String payload) throws Exception {
        HttpURLConnection link = null;
        try {
            byte[] bytes = payload.getBytes(StandardCharsets.UTF_8);
            link = (HttpURLConnection) new URL(target).openConnection();
            link.setConnectTimeout(4000);
            link.setReadTimeout(4000);
            link.setRequestMethod("POST");
            link.setDoOutput(true);
            link.setFixedLengthStreamingMode(bytes.length);
            link.setRequestProperty("Content-Type", "application/json; charset=utf-8");
            OutputStream out = link.getOutputStream();
            out.write(bytes);
            out.close();
            int code = link.getResponseCode();
            try {
                InputStream answer = code >= 400 ? link.getErrorStream() : link.getInputStream();
                if (answer != null) {
                    byte[] buffer = new byte[256];
                    while (answer.read(buffer) != -1) {
                        // Drain the short answer so the request finishes cleanly.
                    }
                    answer.close();
                }
            } catch (Exception ignored) {
                // The status code is what the caller needs.
            }
            return code;
        } finally {
            if (link != null) link.disconnect();
        }
    }

    // The same address shape NetStar Remote uses: http://<host>:<port>/
    static String tidy(String input) {
        String address = input == null ? "" : input.trim();
        if (address.isEmpty()) return "";
        if (!address.startsWith("http://") && !address.startsWith("https://")) {
            address = "http://" + address;
        }
        if (!address.endsWith("/")) address = address + "/";
        try {
            URL parsed = new URL(address);
            if (parsed.getHost() == null || parsed.getHost().isEmpty()) return "";
        } catch (Exception error) {
            return "";
        }
        return address;
    }

    private static String hostOf(String address) {
        try {
            URL parsed = new URL(address);
            String host = parsed.getHost();
            return host == null ? "" : host;
        } catch (Exception error) {
            return "";
        }
    }
}
