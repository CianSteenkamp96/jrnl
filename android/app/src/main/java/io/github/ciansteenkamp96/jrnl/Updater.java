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
import java.io.IOException;

/**
 * Downloads a newer version from this app's GitHub releases and opens Android's installer for it. Android itself
 * refuses an update that is not signed with the same key.
 */
@CapacitorPlugin(name = "Updater")
public class Updater extends Plugin {

    private boolean busy;

    /** { url }. Sends "progress" { percent }. Resolves when the installer is open; rejects with ALLOW, URL or DOWNLOAD. */
    @PluginMethod
    public void install(PluginCall call) {
        if (!Download.allowed(getContext(), call.getString("url", ""))) call.reject("Not a JRNL release", "URL");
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
                Download.fetch(call.getString("url", ""), apk, (percent) -> notifyListeners("progress", new JSObject().put("percent", percent)));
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
}
