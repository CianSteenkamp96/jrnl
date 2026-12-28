package io.github.ciansteenkamp96.jrnl;

import android.content.Context;
import android.content.pm.ApplicationInfo;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.URL;
import java.net.URLConnection;
import java.util.function.IntConsumer;

/** Fetches files from the GitHub releases of this app. */
class Download {

    private static final String RELEASES = "https://github.com/CianSteenkamp96/jrnl/releases/download/";

    static boolean allowed(Context context, String url) {
        boolean testing = (context.getApplicationInfo().flags & ApplicationInfo.FLAG_DEBUGGABLE) != 0;
        return url.startsWith(RELEASES) || (testing && url.startsWith("file:"));
    }

    /** `progress` gets the percentage, when that is known. */
    static void fetch(String url, File to, IntConsumer progress) throws IOException {
        URLConnection connection = new URL(url).openConnection();
        connection.setConnectTimeout(20_000);
        connection.setReadTimeout(30_000);
        try (InputStream in = connection.getInputStream(); OutputStream out = new FileOutputStream(to)) {
            long size = connection.getContentLengthLong();
            long done = 0;
            int shown = -1;
            byte[] part = new byte[65536];
            for (int n; (n = in.read(part)) > 0; ) {
                out.write(part, 0, n);
                done += n;
                int percent = size > 0 ? (int) ((100 * done) / size) : 0;
                if (percent != shown) progress.accept(shown = percent);
            }
            if (size > 0 && done != size) throw new IOException("The download stopped halfway");
        }
    }
}
