package io.github.ciansteenkamp96.jrnl;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;

import java.io.IOException;
import java.net.HttpURLConnection;
import java.net.Socket;
import java.net.URL;
import java.util.concurrent.BlockingQueue;
import java.util.concurrent.LinkedBlockingQueue;
import java.util.concurrent.TimeUnit;
import org.junit.After;
import org.junit.Before;
import org.junit.Test;

public class CallbackServerTest {

    private final BlockingQueue<String> answers = new LinkedBlockingQueue<>();
    private CallbackServer server;

    @Before
    public void start() throws IOException {
        server = new CallbackServer("right", answers::add);
    }

    @After
    public void stop() {
        server.close();
    }

    private int get(String path) throws IOException {
        HttpURLConnection c = (HttpURLConnection) new URL("http://127.0.0.1:" + server.port() + path).openConnection();
        c.setReadTimeout(3000);
        return c.getResponseCode();
    }

    @Test
    public void handsOverTheAnswerOnceAndStops() throws Exception {
        assertEquals(200, get("/auth/callback?code=a%20b&state=right"));
        assertEquals("code=a%20b&state=right", answers.poll(3, TimeUnit.SECONDS));
        Thread.sleep(100);
        try (Socket again = new Socket("127.0.0.1", server.port())) {
            assertFalse("still listening", again.isConnected());
        } catch (IOException closed) {
            assertTrue(answers.isEmpty());
        }
    }

    @Test
    public void ignoresOthers() throws Exception {
        assertEquals(404, get("/favicon.ico"));
        assertEquals(404, get("/auth/callback?code=x&state=wrong"));
        assertEquals(404, get("/auth/callback"));
        assertEquals(404, get("/auth/callback?code=x&notstate=right"));
        try (Socket silent = new Socket("127.0.0.1", server.port())) {
            silent.getOutputStream().write("nonsense\r\n\r\n".getBytes());
            assertEquals(200, get("/auth/callback?state=right&code=y"));
        }
        assertEquals("state=right&code=y", answers.poll(3, TimeUnit.SECONDS));
    }

    @Test
    public void closingBeforeAnAnswerIsQuiet() throws Exception {
        server.close();
        assertEquals(null, answers.poll(200, TimeUnit.MILLISECONDS));
    }
}
