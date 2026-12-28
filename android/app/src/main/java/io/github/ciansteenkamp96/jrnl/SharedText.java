package io.github.ciansteenkamp96.jrnl;

import android.content.Intent;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/** Text that another app shared, which ShareActivity took in. The page collects it with take(). */
@CapacitorPlugin(name = "SharedText")
public class SharedText extends Plugin {

    static final String ACTION = "io.github.ciansteenkamp96.jrnl.SHARED";
    private static JSObject waiting;

    static synchronized void hold(String title, String text) {
        waiting = new JSObject().put("title", title).put("text", text);
    }

    private static synchronized JSObject release() {
        JSObject result = waiting == null ? new JSObject() : waiting;
        waiting = null;
        return result;
    }

    @Override
    protected void handleOnNewIntent(Intent intent) {
        if (ACTION.equals(intent.getAction())) notifyListeners("shared", new JSObject());
    }

    /** Resolves to { title, text } once, and to {} when there is nothing (more) to collect. */
    @PluginMethod
    public void take(PluginCall call) {
        call.resolve(release());
    }
}
