package io.github.ciansteenkamp96.jrnl;

import android.content.Context;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.content.pm.Signature;
import android.os.Build;
import com.getcapacitor.JSObject;
import com.getcapacitor.Logger;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.BufferedReader;
import java.io.ByteArrayInputStream;
import java.io.File;
import java.io.IOException;
import java.io.InputStreamReader;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.security.GeneralSecurityException;
import java.security.PublicKey;
import java.security.cert.CertificateFactory;

/** Brings in newer pages from this app's GitHub releases, without Android installing anything. See WebVersions. */
@CapacitorPlugin(name = "WebUpdate")
public class WebUpdate extends Plugin {

    private static WebVersions versions;
    private boolean busy;

    private static synchronized WebVersions versions(Context context) throws IOException {
        if (versions == null) versions = new WebVersions(new File(context.getFilesDir(), "web"), packageInfo(context, 0).versionName, side(context));
        return versions;
    }

    /** The folder with the pages to start with, or null for the pages inside the app. */
    static File pages(Context context) {
        try {
            return versions(context).start();
        } catch (IOException | RuntimeException e) {
            Logger.error("The newer pages cannot be used", e);
            return null;
        }
    }

    private static PackageInfo packageInfo(Context context, int flags) throws IOException {
        try {
            return context.getPackageManager().getPackageInfo(context.getPackageName(), flags);
        } catch (PackageManager.NameNotFoundException e) {
            throw new IOException(e);
        }
    }

    private static String side(Context context) throws IOException {
        try (
            BufferedReader in = new BufferedReader(new InputStreamReader(context.getAssets().open("native-id.txt"), StandardCharsets.UTF_8))
        ) {
            return String.valueOf(in.readLine()).trim();
        }
    }

    /** The key that this app itself is signed with. */
    private static PublicKey key(Context context) throws IOException, GeneralSecurityException {
        Signature[] signers = Build.VERSION.SDK_INT >= Build.VERSION_CODES.P
            ? packageInfo(context, PackageManager.GET_SIGNING_CERTIFICATES).signingInfo.getApkContentsSigners()
            : packageInfo(context, PackageManager.GET_SIGNATURES).signatures;
        return CertificateFactory.getInstance("X.509").generateCertificate(new ByteArrayInputStream(signers[0].toByteArray())).getPublicKey();
    }

    /** Resolves to { native }, the name of the Android side. */
    @PluginMethod
    public void info(PluginCall call) {
        try {
            call.resolve(new JSObject().put("native", side(getContext())));
        } catch (IOException e) {
            call.resolve(new JSObject().put("native", ""));
        }
    }

    /** { url, version }. Sends "progress" { percent }. Rejects with URL or DOWNLOAD; then nothing has changed. */
    @PluginMethod
    public void install(PluginCall call) {
        String url = call.getString("url", "");
        if (!Download.allowed(getContext(), url)) {
            call.reject("Not a JRNL release", "URL");
            return;
        }
        synchronized (this) {
            if (busy) {
                call.reject("Already downloading", "DOWNLOAD");
                return;
            }
            busy = true;
        }
        new Thread(() -> {
            File zip = new File(getContext().getCacheDir(), "web.zip");
            File signature = new File(getContext().getCacheDir(), "web.zip.sig");
            try {
                Download.fetch(url + ".sig", signature, (percent) -> {});
                Download.fetch(url, zip, (percent) -> notifyListeners("progress", new JSObject().put("percent", percent)));
                byte[] signed = Files.readAllBytes(signature.toPath());
                versions(getContext()).add(zip, signed, key(getContext()), call.getString("version", ""));
                call.resolve();
            } catch (IOException | GeneralSecurityException | RuntimeException e) {
                call.reject("The update did not work", "DOWNLOAD", e);
            } finally {
                boolean gone = zip.delete() & signature.delete();
                if (!gone) Logger.debug("Nothing to clean up");
                synchronized (this) {
                    busy = false;
                }
            }
        }).start();
    }

    /** Load the page again, now from the newest pages. */
    @PluginMethod
    public void restart(PluginCall call) {
        File pages = pages(getContext());
        call.resolve();
        if (pages != null) getBridge().setServerBasePath(pages.getPath());
    }

    @PluginMethod
    public void ready(PluginCall call) {
        try {
            versions(getContext()).ready();
            call.resolve();
        } catch (IOException e) {
            call.reject("Not saved", e);
        }
    }
}
