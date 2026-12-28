package io.github.ciansteenkamp96.jrnl;

import android.app.Activity;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import androidx.core.content.IntentCompat;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;

/**
 * Takes in what another app shares, hands it to JRNL and is gone; there is nothing to see.
 *
 * Some apps, ColorNote among them, start what they share with inside their own window. When that was JRNL itself,
 * a second JRNL ran inside ColorNote, and the first one later wrote its own journal over what was imported there.
 */
public class ShareActivity extends Activity {

    private static final int MOST_BYTES = 20_000_000;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        Intent intent = getIntent();
        if (savedInstanceState != null || !Intent.ACTION_SEND.equals(intent.getAction())) {
            finish();
            return;
        }
        String title = first(intent.getStringExtra(Intent.EXTRA_SUBJECT), intent.getStringExtra(Intent.EXTRA_TITLE));
        CharSequence text = intent.getCharSequenceExtra(Intent.EXTRA_TEXT);
        Uri file = IntentCompat.getParcelableExtra(intent, Intent.EXTRA_STREAM, Uri.class);
        // Only files that another app offers, never a path into our own folder.
        if (text != null || file == null || !"content".equals(file.getScheme())) {
            handOver(title, text == null ? "" : text.toString());
            return;
        }
        new Thread(() -> {
            String read = read(file); // here, because Android takes the permission away when this screen ends
            runOnUiThread(() -> handOver(title, read));
        }).start();
    }

    private void handOver(String title, String text) {
        SharedText.hold(title, text);
        startActivity(new Intent(this, MainActivity.class).setAction(SharedText.ACTION).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
        finish();
    }

    private static String first(String a, String b) {
        return a != null ? a : b != null ? b : "";
    }

    private String read(Uri file) {
        try (InputStream in = getContentResolver().openInputStream(file)) {
            if (in == null) return "";
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            byte[] part = new byte[65536];
            for (int n; (n = in.read(part)) > 0 && out.size() < MOST_BYTES; ) out.write(part, 0, n);
            return new String(out.toByteArray(), StandardCharsets.UTF_8);
        } catch (IOException | RuntimeException e) {
            return "";
        }
    }
}
