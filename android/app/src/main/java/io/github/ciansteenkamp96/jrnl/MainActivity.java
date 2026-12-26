package io.github.ciansteenkamp96.jrnl;

import android.os.Bundle;
import com.getcapacitor.BridgeActivity;

/** The one screen of the app, which shows the web page in assets. The plugins below are its Android side. */
public class MainActivity extends BridgeActivity {

    @Override
    public void onCreate(Bundle savedInstanceState) {
        Guard.applyHiding(this); // before anything can be seen
        registerPlugin(Dictation.class);
        registerPlugin(DriveAuth.class);
        registerPlugin(Guard.class);
        registerPlugin(Loopback.class);
        registerPlugin(SharedText.class);
        registerPlugin(Updater.class);
        super.onCreate(savedInstanceState);
    }

    /**
     * Capacitor ends the page when the screen leaves its window. When Android starts the screen again before it
     * had one, the first page would stay alive unseen, next to the new one, with its own copy of the journal.
     */
    @Override
    public void onDestroy() {
        super.onDestroy();
        if (bridge != null && !bridge.getWebView().isAttachedToWindow()) bridge.getWebView().destroy();
    }
}
