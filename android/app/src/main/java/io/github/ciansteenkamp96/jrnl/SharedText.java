package io.github.ciansteenkamp96.jrnl;

import android.content.Intent;
import android.net.Uri;
import androidx.core.content.IntentCompat;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;

/** Receives text that another app, such as ColorNote, shares with JRNL. The page collects it with take(). */
@CapacitorPlugin(name = "SharedText")
public class SharedText extends Plugin {

    private static final int MOST_BYTES = 20_000_000;
    private Intent waiting;

    @Override
    public void load() {
        receive(getActivity().getIntent());
    }

    @Override
    protected void handleOnNewIntent(Intent intent) {
        if (receive(intent)) notifyListeners("shared", new JSObject());
    }

    private synchronized boolean receive(Intent intent) {
        // Opening the app from the list of recent apps repeats the intent it was started with.
        boolean repeated = intent != null && (intent.getFlags() & Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY) != 0;
        if (intent == null || repeated || !Intent.ACTION_SEND.equals(intent.getAction())) return false;
        waiting = intent;
        return true;
    }

    /** Resolves to { title, text } once, and to {} when there is nothing (more) to collect. */
    @PluginMethod
    public void take(PluginCall call) {
        Intent intent;
        synchronized (this) {
            intent = waiting;
            waiting = null;
        }
        JSObject result = new JSObject();
        if (intent != null) {
            getActivity().setIntent(new Intent(Intent.ACTION_MAIN));
            result.put("title", first(intent.getStringExtra(Intent.EXTRA_SUBJECT), intent.getStringExtra(Intent.EXTRA_TITLE)));
            CharSequence text = intent.getCharSequenceExtra(Intent.EXTRA_TEXT);
            Uri file = IntentCompat.getParcelableExtra(intent, Intent.EXTRA_STREAM, Uri.class);
            // Only files that another app offers, never a path into our own folder.
            if (text == null && file != null && "content".equals(file.getScheme())) text = read(file);
            result.put("text", text == null ? "" : text.toString());
        }
        call.resolve(result);
    }

    private static String first(String a, String b) {
        return a != null ? a : b != null ? b : "";
    }

    private String read(Uri file) {
        try (InputStream in = getContext().getContentResolver().openInputStream(file)) {
            if (in == null) return null;
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            byte[] part = new byte[65536];
            for (int n; (n = in.read(part)) > 0 && out.size() < MOST_BYTES; ) out.write(part, 0, n);
            return new String(out.toByteArray(), StandardCharsets.UTF_8);
        } catch (IOException | RuntimeException e) {
            return null;
        }
    }
}
