package io.github.ciansteenkamp96.jrnl;

import android.content.pm.ApplicationInfo;
import android.util.Base64;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.IOException;
import java.util.HashMap;
import java.util.Iterator;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;

/**
 * A request by Android instead of by the page. A page may only read what a server lets web pages read, and Capacitor's
 * own CapacitorHttp gives an answer only when it is complete.
 */
@CapacitorPlugin(name = "Stream")
public class Stream extends Plugin {

    private final Map<String, StreamingRequest> running = new ConcurrentHashMap<>();

    /**
     * { id, url, method, headers, body? } to { status }, as soon as that is known. Then sends "part" { id, data }, with
     * bytes in base64, and at last "end" { id, problem? }. Rejects with the name of the problem when no answer came.
     */
    @PluginMethod
    public void start(PluginCall call) {
        String id = call.getString("id", "");
        String url = call.getString("url", "");
        if (!allowed(url)) {
            call.reject("Not a safe address", "URL");
            return;
        }
        Map<String, String> headers = new HashMap<>();
        JSObject given = call.getObject("headers", new JSObject());
        for (Iterator<String> names = given.keys(); names.hasNext(); ) {
            String name = names.next();
            headers.put(name, given.getString(name));
        }
        StreamingRequest request = new StreamingRequest();
        running.put(id, request);
        new Thread(() -> {
            boolean[] started = { false };
            String problem = null;
            try {
                request.run(url, call.getString("method", "GET"), headers, call.getString("body"), new StreamingRequest.Answer() {
                    @Override
                    public void started(int status) {
                        started[0] = true;
                        call.resolve(new JSObject().put("status", status));
                    }

                    @Override
                    public void part(byte[] bytes, int length) {
                        String data = Base64.encodeToString(bytes, 0, length, Base64.NO_WRAP);
                        notifyListeners("part", new JSObject().put("id", id).put("data", data));
                    }
                });
            } catch (IOException | RuntimeException e) {
                problem = e.getClass().getSimpleName();
                if (!started[0]) call.reject("No answer", problem, e);
            } finally {
                running.remove(id);
            }
            if (started[0]) notifyListeners("end", new JSObject().put("id", id).put("problem", problem));
        }).start();
    }

    /** { id } */
    @PluginMethod
    public void stop(PluginCall call) {
        StreamingRequest request = running.get(call.getString("id", ""));
        // Not on the thread of the plugins: closing a connection may take a moment.
        if (request != null) new Thread(request::stop).start();
        call.resolve();
    }

    private boolean allowed(String url) {
        boolean testing = (getContext().getApplicationInfo().flags & ApplicationInfo.FLAG_DEBUGGABLE) != 0;
        return url.startsWith("https://") || (testing && url.startsWith("http://127.0.0.1:"));
    }

    @Override
    protected void handleOnDestroy() {
        for (StreamingRequest request : running.values()) new Thread(request::stop).start();
    }
}
