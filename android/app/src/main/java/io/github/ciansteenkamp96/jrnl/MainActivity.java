package io.github.ciansteenkamp96.jrnl;

import android.os.Bundle;
import androidx.activity.EdgeToEdge;
import com.getcapacitor.BridgeActivity;
import com.getcapacitor.ServerPath;
import java.io.File;

/** The one screen of the app, which shows the web page in assets, or a newer one (see WebVersions). The plugins below are its Android side. */
public class MainActivity extends BridgeActivity {

    @Override
    public void onCreate(Bundle savedInstanceState) {
        Guard.applyHiding(this); // before anything can be seen
        registerPlugin(Dictation.class);
        registerPlugin(DriveAuth.class);
        registerPlugin(Guard.class);
        registerPlugin(Loopback.class);
        registerPlugin(SharedText.class);
        registerPlugin(Stream.class);
        registerPlugin(Updater.class);
        registerPlugin(WebUpdate.class);
        File pages = WebUpdate.pages(this);
        if (pages != null) bridgeBuilder.setServerPath(new ServerPath(ServerPath.PathType.BASE_PATH, pages.getPath()));
        super.onCreate(savedInstanceState);
        EdgeToEdge.enable(this);
    }
}
