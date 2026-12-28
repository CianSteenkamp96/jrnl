package io.github.ciansteenkamp96.jrnl;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.InetAddress;
import java.net.ServerSocket;
import java.net.Socket;
import java.nio.charset.StandardCharsets;
import java.util.Arrays;
import java.util.concurrent.Semaphore;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.function.Consumer;

/**
 * Waits on an address that only this phone can reach until the browser comes to /auth/callback with the right state,
 * and then stops. Other apps can reach the address too, which is why anything without that state is turned away.
 */
class CallbackServer {

    private static final String PATH = "/auth/callback?";
    private static final String PAGE =
        "<!doctype html><meta name=viewport content='width=device-width'><title>JRNL</title>" +
        "<body style='font:18px sans-serif;padding:32px'><p>You can go back to JRNL now.";

    /** What a visitor may take, in ms and in bytes. */
    private static final int TIME = 5000;
    private static final int MOST = 16_384;

    private final Semaphore visitors = new Semaphore(16);
    private final AtomicBoolean done = new AtomicBoolean();
    private final ServerSocket socket;
    private final String state;
    private final Consumer<String> answered;

    /** Calls `answered` with everything behind the question mark, on another thread. */
    CallbackServer(String state, Consumer<String> answered) throws IOException {
        this.state = "state=" + state;
        this.answered = answered;
        socket = new ServerSocket(0, 8, InetAddress.getByName("127.0.0.1"));
        new Thread(this::serve, "callback").start();
    }

    int port() {
        return socket.getLocalPort();
    }

    void close() {
        try {
            socket.close();
        } catch (IOException ignored) {
            // It was closed already.
        }
    }

    private void serve() {
        while (!socket.isClosed()) {
            try {
                Socket visitor = socket.accept();
                // Each on a thread of its own, so that nobody can keep the browser waiting.
                if (visitors.tryAcquire()) new Thread(() -> receive(visitor), "visitor").start();
                else visitor.close();
            } catch (IOException e) {
                // One visitor went away, or close() was called: the loop decides.
            }
        }
    }

    private void receive(Socket visitor) {
        try (visitor) {
            String query = read(visitor);
            reply(visitor, query != null);
            if (query == null || !done.compareAndSet(false, true)) return;
            close();
            answered.accept(query);
        } catch (IOException e) {
            // This visitor went away.
        } finally {
            visitors.release();
        }
    }

    private String read(Socket visitor) throws IOException {
        long end = System.nanoTime() + TIME * 1_000_000L;
        InputStream in = visitor.getInputStream();
        ByteArrayOutputStream head = new ByteArrayOutputStream();
        byte[] part = new byte[2048];
        String text = "";
        while (!text.contains("\r\n\r\n")) {
            int left = (int) ((end - System.nanoTime()) / 1_000_000);
            if (left <= 0 || head.size() > MOST) throw new IOException("This is not a browser");
            visitor.setSoTimeout(left);
            int n = in.read(part);
            if (n < 0) break;
            head.write(part, 0, n);
            text = head.toString("US-ASCII");
        }
        String[] parts = text.split("\r\n", 2)[0].split(" ");
        if (parts.length != 3 || !parts[0].equals("GET") || !parts[1].startsWith(PATH)) return null;
        String query = parts[1].substring(PATH.length());
        return Arrays.asList(query.split("&")).contains(state) ? query : null;
    }

    private static void reply(Socket visitor, boolean ok) throws IOException {
        byte[] page = (ok ? PAGE : "").getBytes(StandardCharsets.UTF_8);
        String head =
            "HTTP/1.1 " + (ok ? "200 OK" : "404 Not Found") + "\r\nContent-Type: text/html; charset=utf-8\r\nContent-Length: " +
            page.length + "\r\nCache-Control: no-store\r\nReferrer-Policy: no-referrer\r\nConnection: close\r\n\r\n";
        visitor.getOutputStream().write(head.getBytes(StandardCharsets.US_ASCII));
        visitor.getOutputStream().write(page);
        visitor.getOutputStream().flush();
    }
}
