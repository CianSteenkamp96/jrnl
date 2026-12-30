package io.github.ciansteenkamp96.jrnl;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertTrue;
import static org.junit.Assert.fail;

import java.io.BufferedReader;
import java.io.IOException;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.net.ServerSocket;
import java.net.Socket;
import java.nio.charset.StandardCharsets;
import java.util.Collections;
import java.util.Map;
import java.util.concurrent.BlockingQueue;
import java.util.concurrent.LinkedBlockingQueue;
import java.util.concurrent.TimeUnit;
import org.junit.After;
import org.junit.Before;
import org.junit.Test;

public class StreamingRequestTest {

    private interface Talk {
        void with(OutputStream out) throws Exception;
    }

    private final BlockingQueue<String> got = new LinkedBlockingQueue<>();
    private final StreamingRequest request = new StreamingRequest();
    private final StreamingRequest.Answer answer = new StreamingRequest.Answer() {
        @Override
        public void started(int status) {
            got.add("status " + status);
        }

        @Override
        public void part(byte[] bytes, int length) {
            got.add(new String(bytes, 0, length, StandardCharsets.UTF_8));
        }
    };
    private ServerSocket server;
    private volatile String asked = "";

    @Before
    public void start() throws IOException {
        server = new ServerSocket(0);
    }

    @After
    public void stop() throws IOException {
        server.close();
    }

    private String serve(Talk talk) {
        new Thread(() -> {
            try (Socket s = server.accept()) {
                BufferedReader in = new BufferedReader(new InputStreamReader(s.getInputStream(), StandardCharsets.ISO_8859_1));
                StringBuilder all = new StringBuilder();
                int length = 0;
                for (String line; !(line = in.readLine()).isEmpty(); ) {
                    all.append(line).append('\n');
                    if (line.toLowerCase().startsWith("content-length:")) length = Integer.parseInt(line.substring(15).trim());
                }
                for (int i = 0; i < length; i++) all.append((char) in.read());
                asked = new String(all.toString().getBytes(StandardCharsets.ISO_8859_1), StandardCharsets.UTF_8);
                talk.with(s.getOutputStream());
            } catch (Exception closed) {
                got.add("server: " + closed.getClass().getSimpleName());
            }
        }).start();
        return "http://127.0.0.1:" + server.getLocalPort() + "/";
    }

    private static void write(OutputStream out, String text) throws IOException {
        out.write(text.getBytes(StandardCharsets.UTF_8));
        out.flush();
    }

    private static void chunk(OutputStream out, String text) throws IOException {
        write(out, Integer.toHexString(text.getBytes(StandardCharsets.UTF_8).length) + "\r\n" + text + "\r\n");
    }

    private static final String HEAD = "HTTP/1.1 200 OK\r\nContent-Type: text/event-stream\r\nTransfer-Encoding: chunked\r\n\r\n";

    private String next() throws InterruptedException {
        return got.poll(5, TimeUnit.SECONDS);
    }

    @Test
    public void handsOverEachPartBeforeTheNextOneIsThere() throws Exception {
        BlockingQueue<String> goOn = new LinkedBlockingQueue<>();
        String url = serve((out) -> {
            write(out, HEAD);
            for (String word : new String[] { "Zoë ", "planted ", "garlic." }) {
                chunk(out, word);
                goOn.poll(5, TimeUnit.SECONDS); // only when the word before has arrived
            }
            write(out, "0\r\n\r\n");
        });
        Thread run = new Thread(() -> {
            try {
                request.run(url, "POST", Map.of("Authorization", "Bearer x", "Content-Type", "application/json"), "{\"q\":\"é\"}", answer);
                got.add("done");
            } catch (IOException e) {
                got.add(e.toString());
            }
        });
        run.start();
        assertEquals("status 200", next());
        for (String word : new String[] { "Zoë ", "planted ", "garlic." }) {
            assertEquals(word, next());
            goOn.add("");
        }
        assertEquals("done", next());
        assertTrue(asked, asked.startsWith("POST / HTTP/1.1\n"));
        assertTrue(asked, asked.contains("Authorization: Bearer x\n"));
        assertTrue(asked, asked.endsWith("{\"q\":\"é\"}"));
    }

    @Test
    public void anErrorHasItsWordsToo() throws Exception {
        String url = serve((out) -> write(out, "HTTP/1.1 429 Too Many\r\nContent-Length: 4\r\nConnection: close\r\n\r\nfull"));
        request.run(url, "GET", Collections.emptyMap(), null, answer);
        assertEquals("status 429", next());
        assertEquals("full", next());
    }

    @Test
    public void saysSoWhenItBreaksOff() throws Exception {
        String url = serve((out) -> {
            write(out, HEAD);
            chunk(out, "half");
        });
        try {
            request.run(url, "GET", Collections.emptyMap(), null, answer);
            fail("it looked complete");
        } catch (IOException brokeOff) {
            assertEquals("status 200", next());
            assertEquals("half", next());
        }
    }

    /** Android also ends it when nothing comes any more, unlike the Java here; tests/device looks at that. */
    @Test(timeout = 10_000)
    public void handsNothingOverAfterItWasStopped() throws Exception {
        String url = serve((out) -> {
            write(out, HEAD);
            chunk(out, "half");
            while (got.size() < 2) Thread.sleep(20);
            new Thread(request::stop).start(); // in the Java here, hanging up waits for the reading to end
            Thread.sleep(200);
            chunk(out, "too late");
            write(out, "0\r\n\r\n");
        });
        try {
            request.run(url, "GET", Collections.emptyMap(), null, answer);
            fail("it went on");
        } catch (IOException stopped) {
            assertEquals("status 200", next());
            assertEquals("half", next());
            assertTrue(got.isEmpty());
        }
    }

    @Test(expected = IOException.class)
    public void doesNotStartWhenItWasStoppedBefore() throws Exception {
        request.stop();
        request.run("http://127.0.0.1:" + server.getLocalPort() + "/", "GET", Collections.emptyMap(), null, answer);
    }
}
