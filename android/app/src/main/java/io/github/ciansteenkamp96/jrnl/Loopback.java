package io.github.ciansteenkamp96.jrnl;

import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.net.Uri;
import androidx.browser.customtabs.CustomTabsIntent;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.IOException;

/** Opens a sign-in page in the browser, and gets its answer over an address on the phone itself. */
@CapacitorPlugin(name = "Loopback")
public class Loopback extends Plugin {

    private CallbackServer server;
    private PluginCall waiting;

    /** { state } to { port }. The browser has to come to http://127.0.0.1:port/auth/callback with that state. */
    @PluginMethod
    public void listen(PluginCall call) {
        end();
        try {
            server = new CallbackServer(call.getString("state", ""), this::answered);
            call.resolve(new JSObject().put("port", server.port()));
        } catch (IOException e) {
            call.reject("The phone did not allow it", "FAILED", e);
        }
    }

    /** { url } to { query }. Rejects with CANCELLED when somebody starts again, or BROWSER when there is none. */
    @PluginMethod
    public void open(PluginCall call) {
        synchronized (this) {
            waiting = call;
        }
        getActivity().runOnUiThread(() -> {
            try {
                new CustomTabsIntent.Builder().build().launchUrl(getActivity(), Uri.parse(call.getString("url", "")));
            } catch (ActivityNotFoundException e) {
                take();
                call.reject("There is no browser on this phone", "BROWSER", e);
            }
        });
    }

    private void answered(String query) {
        PluginCall call = take();
        if (call == null) return;
        call.resolve(new JSObject().put("query", query));
        // The browser is on top of this screen; coming back to it closes the browser.
        Intent back = new Intent(getContext(), MainActivity.class).addFlags(
            Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP
        );
        getActivity().runOnUiThread(() -> getActivity().startActivity(back));
    }

    private synchronized PluginCall take() {
        PluginCall call = waiting;
        waiting = null;
        return call;
    }

    private void end() {
        if (server != null) server.close();
        PluginCall call = take();
        if (call != null) call.reject("Cancelled", "CANCELLED");
    }

    @Override
    protected void handleOnDestroy() {
        end();
    }
}
