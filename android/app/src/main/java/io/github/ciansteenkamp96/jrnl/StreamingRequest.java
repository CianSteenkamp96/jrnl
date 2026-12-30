package io.github.ciansteenkamp96.jrnl;

import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.Map;

/** One request over the internet, of which the answer is handed over while it comes in. */
class StreamingRequest {

    interface Answer {
        void started(int status);
        void part(byte[] bytes, int length);
    }

    private static final int CONNECT = 20_000;
    /** Of silence, in ms: a model may think for a while before it says something. */
    private static final int SILENCE = 180_000;

    private HttpURLConnection connection;
    private boolean stopped;

    /** Comes back when the answer is complete. `body` may be null. */
    void run(String url, String method, Map<String, String> headers, String body, Answer answer) throws IOException {
        HttpURLConnection c = (HttpURLConnection) new URL(url).openConnection();
        synchronized (this) {
            connection = c;
        }
        try {
            checkStopped();
            c.setConnectTimeout(CONNECT);
            c.setReadTimeout(SILENCE);
            c.setRequestMethod(method);
            c.setUseCaches(false);
            c.setRequestProperty("Accept-Encoding", "identity"); // unpacking would hold back what is there already
            for (Map.Entry<String, String> header : headers.entrySet()) c.setRequestProperty(header.getKey(), header.getValue());
            if (body != null) {
                byte[] bytes = body.getBytes(StandardCharsets.UTF_8);
                c.setDoOutput(true);
                c.setFixedLengthStreamingMode(bytes.length);
                c.getOutputStream().write(bytes);
            }
            int status = c.getResponseCode();
            checkStopped(); // stop() has no effect on a connection that was not there yet
            answer.started(status);
            try (InputStream in = status < 400 ? c.getInputStream() : c.getErrorStream()) {
                if (in == null) return;
                byte[] part = new byte[65536];
                for (int n; (n = in.read(part)) >= 0; ) {
                    checkStopped();
                    if (n > 0) answer.part(part, n);
                }
            }
        } finally {
            c.disconnect();
        }
    }

    private synchronized void checkStopped() throws IOException {
        if (stopped) throw new IOException("Stopped");
    }

    /** May be called from anywhere. run() then ends with an IOException, unless it was done already. */
    void stop() {
        HttpURLConnection c;
        synchronized (this) {
            stopped = true;
            c = connection;
        }
        if (c != null) c.disconnect();
    }
}
