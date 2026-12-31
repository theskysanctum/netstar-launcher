package com.netstar.launcher;

import org.json.JSONObject;

/**
 * Joins the phone server of NetStar Launcher on Windows the same way NetStar Remote does: a short
 * WebSocket visit to /ws. With a saved token it says hello; without one, or when the computer has
 * forgotten the phone, it uses the server's automatic join and gets a fresh token. No pairing code
 * is typed. Settings uses this one-shot visit to check the connection; the background LinkService
 * keeps the same kind of socket open.
 */
final class PairingClient {
    private static final int TIMEOUT_MS = 5000;

    static final class Result {
        boolean ok;
        String token = "";
        String host = "";
        String error = "";
    }

    private PairingClient() {}

    static Result pair(String baseAddress, String token, String deviceName, boolean notificationAccess) {
        Result result = new Result();
        LinkSocket link = null;
        try {
            link = LinkSocket.open(baseAddress, TIMEOUT_MS);
            boolean hasToken = token != null && !token.isEmpty();
            link.sendText(hasToken
                    ? hello(token, deviceName, notificationAccess)
                    : auto(deviceName, notificationAccess));

            // One reply settles it. An expired token is replaced by the automatic join.
            for (int tries = 0; tries < 4; tries++) {
                JSONObject reply = link.readMessage();
                if (reply == null) break;
                String type = reply.optString("t");
                if ("paired".equals(type)) {
                    String fresh = reply.optString("token");
                    if (fresh.isEmpty()) break;
                    result.ok = true;
                    result.token = fresh;
                    result.host = reply.optString("host");
                    return result;
                }
                if ("welcome".equals(type)) {
                    result.ok = true;
                    result.token = token;
                    result.host = reply.optString("host");
                    return result;
                }
                if ("expired".equals(type)) {
                    link.sendText(auto(deviceName, notificationAccess));
                    continue;
                }
                if ("denied".equals(type)) {
                    result.error = reply.optString("reason", "The computer refused the phone.");
                    return result;
                }
            }
            result.error = "The computer did not answer.";
        } catch (Exception error) {
            result.error = "Could not reach that computer. Keep this phone on the same Wi-Fi as the launcher on Windows.";
        } finally {
            if (link != null) link.close();
        }
        return result;
    }

    /** The automatic join message: adds this phone to the computer and returns a fresh token. */
    static String auto(String deviceName, boolean notificationAccess) {
        try {
            JSONObject message = new JSONObject();
            message.put("t", "auto");
            message.put("name", deviceName);
            message.put("native", true);
            message.put("notifications", notificationAccess);
            return message.toString();
        } catch (Exception error) {
            return "{\"t\":\"auto\",\"name\":\"Android phone\",\"native\":true}";
        }
    }

    /** The hello message: reconnects with a saved token and keeps the same device on Windows. */
    static String hello(String token, String deviceName, boolean notificationAccess) {
        try {
            JSONObject message = new JSONObject();
            message.put("t", "hello");
            message.put("token", token);
            message.put("name", deviceName);
            message.put("native", true);
            message.put("notifications", notificationAccess);
            return message.toString();
        } catch (Exception error) {
            return "{\"t\":\"hello\",\"token\":\"" + token + "\"}";
        }
    }
}
