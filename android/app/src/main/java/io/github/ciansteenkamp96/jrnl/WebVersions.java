package io.github.ciansteenkamp96.jrnl;

import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import java.security.PublicKey;
import java.security.Signature;
import java.util.Properties;
import java.util.zip.ZipEntry;
import java.util.zip.ZipInputStream;

/**
 * The newer pages that came in without Android installing anything: one folder per version.
 *
 * Pages are only used when they are signed with the key of the app, are newer than the pages inside the app, and were
 * made for this same Android side. The first time they run they are on trial. When the app starts again and they
 * never said that they started well, the pages from before are used again.
 */
class WebVersions {

    private static final String NAME = "[0-9]{1,6}[.][0-9]{1,6}[.][0-9]{1,6}";
    private static final long MOST_BYTES = 50_000_000;

    private final File root;
    private final String builtIn;
    private final String side;

    /** `builtIn`: the version of the pages inside the app. `side`: names the Android side, see scripts/native-id.mjs. */
    WebVersions(File root, String builtIn, String side) {
        this.root = root;
        this.builtIn = builtIn;
        this.side = side;
    }

    /** The folder to start with, or null for the pages inside the app. Call this once for each start. */
    synchronized File start() throws IOException {
        Properties state = state();
        String now = state.getProperty("now", "");
        if ("trial".equals(state.getProperty("how"))) now = state.getProperty("before", ""); // it never said ready
        if (!usable(now)) now = "";
        boolean fresh = "new".equals(state.getProperty("how")) && now.equals(state.getProperty("now"));
        save(now, fresh ? "trial" : "good", fresh ? state.getProperty("before", "") : "");
        clean();
        return now.isEmpty() ? null : new File(root, now);
    }

    /** The pages of this start work. */
    synchronized void ready() throws IOException {
        Properties state = state();
        if ("trial".equals(state.getProperty("how"))) save(state.getProperty("now", ""), "good", "");
        clean();
    }

    /** Unpack pages that were checked. They are used from the next start. */
    synchronized void add(File zip, byte[] signature, PublicKey key, String version) throws IOException, GeneralSecurityException {
        if (!version.matches(NAME)) throw new IOException("Not a version");
        Signature check = Signature.getInstance("SHA256withRSA");
        check.initVerify(key);
        try (InputStream in = new FileInputStream(zip)) {
            byte[] part = new byte[65536];
            for (int n; (n = in.read(part)) > 0; ) check.update(part, 0, n);
        }
        if (!check.verify(signature)) throw new IOException("Not signed by JRNL");
        File folder = new File(root, version);
        remove(folder);
        unpack(zip, folder);
        if (!usable(version)) {
            remove(folder);
            throw new IOException("These pages are not for this app");
        }
        Properties state = state();
        String before = "good".equals(state.getProperty("how")) ? state.getProperty("now", "") : "";
        save(version, "new", before.equals(version) ? "" : before);
    }

    private boolean usable(String version) {
        if (!version.matches(NAME) || !newer(version, builtIn)) return false;
        File folder = new File(root, version);
        try (InputStream in = new FileInputStream(new File(folder, "update.txt"))) {
            Properties about = new Properties();
            about.load(in);
            return (
                version.equals(about.getProperty("version")) &&
                side.equals(about.getProperty("native")) &&
                new File(folder, "index.html").isFile()
            );
        } catch (IOException | IllegalArgumentException e) {
            return false;
        }
    }

    static boolean newer(String a, String b) {
        String[] x = a.split("[.]"), y = b.split("[.]");
        for (int i = 0; i < 3; i++) {
            int difference = Integer.parseInt(x[i]) - Integer.parseInt(y[i]);
            if (difference != 0) return difference > 0;
        }
        return false;
    }

    private static void unpack(File zip, File folder) throws IOException {
        String inside = folder.getCanonicalPath() + File.separator;
        long total = 0;
        try (ZipInputStream in = new ZipInputStream(new FileInputStream(zip))) {
            byte[] part = new byte[65536];
            for (ZipEntry entry; (entry = in.getNextEntry()) != null; ) {
                File to = new File(folder, entry.getName());
                if (!to.getCanonicalPath().startsWith(inside)) throw new IOException("A file outside the folder");
                if (entry.isDirectory()) continue;
                File parent = to.getParentFile();
                if (parent != null && !parent.isDirectory() && !parent.mkdirs()) throw new IOException("No room");
                try (OutputStream out = new FileOutputStream(to)) {
                    for (int n; (n = in.read(part)) > 0; out.write(part, 0, n)) {
                        if ((total += n) > MOST_BYTES) throw new IOException("Too big");
                    }
                }
            }
        }
    }

    private Properties state() {
        Properties state = new Properties();
        try (InputStream in = new FileInputStream(new File(root, "state.txt"))) {
            state.load(in);
        } catch (IOException | IllegalArgumentException e) {
            state.clear(); // nothing came in yet
        }
        return state;
    }

    private void save(String now, String how, String before) throws IOException {
        if (!root.isDirectory() && !root.mkdirs()) throw new IOException("No room");
        File next = new File(root, "state.new");
        try (FileOutputStream out = new FileOutputStream(next)) {
            out.write(("now=" + now + "\nhow=" + how + "\nbefore=" + before + "\n").getBytes(StandardCharsets.UTF_8));
            out.getFD().sync();
        }
        if (!next.renameTo(new File(root, "state.txt"))) throw new IOException("The state could not be saved");
    }

    /** Remove the versions that are not used any more. */
    private void clean() {
        Properties state = state();
        File[] files = root.listFiles(File::isDirectory);
        if (files == null) return;
        for (File file : files) {
            String name = file.getName();
            if (!name.equals(state.getProperty("now")) && !name.equals(state.getProperty("before"))) remove(file);
        }
    }

    private static void remove(File file) {
        File[] inside = file.listFiles();
        if (inside != null) for (File each : inside) remove(each);
        if (file.exists() && !file.delete()) file.deleteOnExit();
    }
}
