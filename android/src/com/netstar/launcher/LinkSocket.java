package com.netstar.launcher;

import org.json.JSONObject;

import java.io.BufferedInputStream;
import java.io.ByteArrayOutputStream;
import java.io.EOFException;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.InetSocketAddress;
import java.net.Socket;
import java.net.SocketTimeoutException;
import java.net.URI;
import java.nio.charset.StandardCharsets;
import java.security.SecureRandom;
import java.util.Base64;

/**
 * One WebSocket connection to the phone server of NetStar Launcher on Windows (/ws).
 * It speaks only what this app needs: the HTTP upgrade, masked text frames, ping and pong,
 * and JSON messages from the computer. The server never masks its frames.
 */
final class LinkSocket {
    private static final int MAX_FRAME = 1024 * 1024;
    private static final SecureRandom RANDOM = new SecureRandom();

    private final Socket socket;
    private final InputStream in;
    private final OutputStream out;
    private volatile long lastActivity;

    private LinkSocket(Socket socket, InputStream in, OutputStream out) {
        this.socket = socket;
        this.in = in;
        this.out = out;
        this.lastActivity = System.currentTimeMillis();
    }

    /** Opens the connection and completes the WebSocket upgrade at /ws. Blocking. */
    static LinkSocket open(String baseAddress, int timeoutMs) throws Exception {
        URI base = new URI(baseAddress);
        String scheme = base.getScheme() == null ? "http" : base.getScheme().toLowerCase();
        String host = base.getHost();
        if (host == null || host.isEmpty()) {
            throw new IOException("That address is not valid.");
        }
        int port = base.getPort();
        if (port < 0) port = "https".equals(scheme) ? 443 : 80;

        Socket socket = new Socket();
        try {
            socket.connect(new InetSocketAddress(host, port), timeoutMs);
            socket.setSoTimeout(timeoutMs);
            socket.setTcpNoDelay(true);
            InputStream in = new BufferedInputStream(socket.getInputStream());
            OutputStream out = socket.getOutputStream();

            byte[] nonce = new byte[16];
            RANDOM.nextBytes(nonce);
            String hostHeader = host.contains(":") ? "[" + host + "]:" + port : host + ":" + port;
            String request = "GET /ws HTTP/1.1\r\n"
                    + "Host: " + hostHeader + "\r\n"
                    + "Upgrade: websocket\r\n"
                    + "Connection: Upgrade\r\n"
                    + "Sec-WebSocket-Key: " + Base64.getEncoder().encodeToString(nonce) + "\r\n"
                    + "Sec-WebSocket-Version: 13\r\n\r\n";
            out.write(request.getBytes(StandardCharsets.UTF_8));
            out.flush();

            String headers = readHeaders(in);
            if (!headers.startsWith("HTTP/1.1 101") && !headers.startsWith("HTTP/1.0 101")) {
                throw new IOException("That computer did not answer as the launcher.");
            }
            return new LinkSocket(socket, in, out);
        } catch (Exception error) {
            try {
                socket.close();
            } catch (Exception ignored) {
                // Already closed.
            }
            throw error;
        }
    }

    /** The last time any byte arrived from the computer, including a pong. */
    long lastActivity() {
        return lastActivity;
    }

    void setReadTimeout(int timeoutMs) throws IOException {
        socket.setSoTimeout(timeoutMs);
    }

    synchronized void sendText(String text) throws IOException {
        writeFrame(0x1, text.getBytes(StandardCharsets.UTF_8));
    }

    synchronized void sendPing() throws IOException {
        writeFrame(0x9, new byte[0]);
    }

    void close() {
        try {
            socket.close();
        } catch (Exception ignored) {
            // Already closed.
        }
    }

    /**
     * Waits for the next JSON text message. Control frames are handled here: a ping from the
     * computer is answered with a pong, and pongs only refresh the activity time.
     * Returns null when the computer closes the connection. A read timeout before the first byte of
     * a frame is thrown as SocketTimeoutException so the caller can send its own ping.
     */
    JSONObject readMessage() throws IOException {
        ByteArrayOutputStream fragments = null;
        while (true) {
            int first;
            try {
                first = in.read();
            } catch (SocketTimeoutException timeout) {
                throw timeout;
            }
            if (first < 0) return null;
            lastActivity = System.currentTimeMillis();

            int second = readByte(in);
            boolean fin = (first & 0x80) != 0;
            int opcode = first & 0x0f;
            boolean masked = (second & 0x80) != 0;
            long length = second & 0x7f;
            if (length == 126) {
                length = ((long) readByte(in) << 8) | readByte(in);
            } else if (length == 127) {
                length = 0;
                for (int index = 0; index < 8; index++) length = (length << 8) | readByte(in);
            }
            if (length < 0 || length > MAX_FRAME) {
                throw new IOException("The computer sent a message that is too large.");
            }
            byte[] mask = new byte[4];
            if (masked) readFully(in, mask, 4);
            byte[] payload = new byte[(int) length];
            readFully(in, payload, payload.length);
            if (masked) {
                for (int index = 0; index < payload.length; index++) {
                    payload[index] ^= mask[index % 4];
                }
            }
            lastActivity = System.currentTimeMillis();

            if (opcode == 0x8) return null;
            if (opcode == 0x9) {
                synchronized (this) {
                    writeFrame(0xA, payload);
                }
                continue;
            }
            if (opcode == 0xA) continue;
            if (opcode == 0x1) {
                fragments = new ByteArrayOutputStream();
                fragments.write(payload);
                if (fin) {
                    JSONObject parsed = parse(fragments);
                    fragments = null;
                    if (parsed != null) return parsed;
                }
            } else if (opcode == 0x0 && fragments != null) {
                fragments.write(payload);
                if (fragments.size() > MAX_FRAME) {
                    throw new IOException("The computer sent a message that is too large.");
                }
                if (fin) {
                    JSONObject parsed = parse(fragments);
                    fragments = null;
                    if (parsed != null) return parsed;
                }
            }
        }
    }

    private static JSONObject parse(ByteArrayOutputStream buffer) {
        try {
            return new JSONObject(new String(buffer.toByteArray(), StandardCharsets.UTF_8));
        } catch (Exception notJson) {
            return null;
        }
    }

    // Text written by a client must be masked. Must be called while holding this object's lock.
    private void writeFrame(int opcode, byte[] payload) throws IOException {
        ByteArrayOutputStream frame = new ByteArrayOutputStream();
        frame.write(0x80 | opcode);
        if (payload.length <= 125) {
            frame.write(0x80 | payload.length);
        } else if (payload.length <= 65535) {
            frame.write(0x80 | 126);
            frame.write((payload.length >>> 8) & 0xff);
            frame.write(payload.length & 0xff);
        } else {
            frame.write(0x80 | 127);
            long length = payload.length;
            for (int shift = 56; shift >= 0; shift -= 8) {
                frame.write((int) ((length >>> shift) & 0xff));
            }
        }
        byte[] mask = new byte[4];
        RANDOM.nextBytes(mask);
        frame.write(mask, 0, 4);
        for (int index = 0; index < payload.length; index++) {
            frame.write(payload[index] ^ mask[index % 4]);
        }
        out.write(frame.toByteArray());
        out.flush();
    }

    // Read the HTTP upgrade answer up to the blank line, one byte at a time so no frame bytes after
    // it are consumed from the stream.
    private static String readHeaders(InputStream in) throws Exception {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        int matched = 0;
        while (out.size() < 16384) {
            int value = in.read();
            if (value < 0) break;
            out.write(value);
            if ((matched == 0 || matched == 2) && value == '\r') matched += 1;
            else if ((matched == 1 || matched == 3) && value == '\n') matched += 1;
            else matched = value == '\r' ? 1 : 0;
            if (matched == 4) break;
        }
        return new String(out.toByteArray(), StandardCharsets.ISO_8859_1);
    }

    private static int readByte(InputStream in) throws IOException {
        try {
            int value = in.read();
            if (value < 0) throw new EOFException();
            return value;
        } catch (SocketTimeoutException timeout) {
            // A timeout in the middle of a frame leaves the stream out of step: drop the connection.
            throw new IOException("Timed out in the middle of a frame.", timeout);
        }
    }

    private static void readFully(InputStream in, byte[] buffer, int length) throws IOException {
        int offset = 0;
        while (offset < length) {
            int count;
            try {
                count = in.read(buffer, offset, length - offset);
            } catch (SocketTimeoutException timeout) {
                throw new IOException("Timed out in the middle of a frame.", timeout);
            }
            if (count < 0) throw new EOFException();
            offset += count;
        }
    }
}
