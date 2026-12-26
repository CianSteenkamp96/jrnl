package io.github.ciansteenkamp96.jrnl;

import android.content.Intent;
import android.content.pm.PackageInfo;
import android.net.Uri;
import android.provider.Settings;
import androidx.activity.result.ActivityResult;
import androidx.core.content.FileProvider;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;

/**
 * Downloads a newer version from this app's GitHub releases and opens Android's installer for it. Android itself
 * refuses an update that is not signed with the same key.
 */
@CapacitorPlugin(name = "Updater")
public class Updater extends Plugin {

    private static final String RELEASES = "https://github.com/CianSteenkamp96/jrnl/releases/download/";
    private boolean busy;

    /** { url }. Sends "progress" { percent }. Resolves when the installer is open; rejects with ALLOW, URL or DOWNLOAD. */
    @PluginMethod
    public void install(PluginCall call) {
        if (!call.getString("url", "").startsWith(RELEASES)) call.reject("Not a JRNL release", "URL");
        else if (getContext().getPackageManager().canRequestPackageInstalls()) download(call);
        else {
            Uri app = Uri.parse("package:" + getContext().getPackageName());
            startActivityForResult(call, new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, app), "asked");
        }
    }

    @ActivityCallback
    private void asked(PluginCall call, ActivityResult result) {
        if (call == null) return;
        if (getContext().getPackageManager().canRequestPackageInstalls()) download(call);
        else call.reject("JRNL may not install updates", "ALLOW");
    }

    private synchronized void download(PluginCall call) {
        if (busy) {
            call.reject("Already downloading", "DOWNLOAD");
            return;
        }
        busy = true;
        new Thread(() -> {
            try {
                File apk = new File(getContext().getCacheDir(), "update.apk");
                fetch(call.getString("url", ""), apk);
                PackageInfo info = getContext().getPackageManager().getPackageArchiveInfo(apk.getPath(), 0);
                if (info == null || !getContext().getPackageName().equals(info.packageName)) throw new IOException("This is not JRNL");
                Uri uri = FileProvider.getUriForFile(getContext(), getContext().getPackageName() + ".fileprovider", apk);
                Intent open = new Intent(Intent.ACTION_VIEW)
                    .setDataAndType(uri, "application/vnd.android.package-archive")
                    .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                getActivity().startActivity(open);
                call.resolve();
            } catch (IOException | RuntimeException e) {
                call.reject("The download did not work", "DOWNLOAD", e);
            } finally {
                synchronized (this) {
                    busy = false;
                }
            }
        }).start();
    }

    private void fetch(String url, File to) throws IOException {
        HttpURLConnection connection = (HttpURLConnection) new URL(url).openConnection();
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
                if (percent != shown) notifyListeners("progress", new JSObject().put("percent", shown = percent));
            }
            if (size > 0 && done != size) throw new IOException("The download stopped halfway");
        } finally {
            connection.disconnect();
        }
    }
}
