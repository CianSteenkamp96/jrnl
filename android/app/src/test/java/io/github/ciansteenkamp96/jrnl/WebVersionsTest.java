package io.github.ciansteenkamp96.jrnl;

import static org.junit.Assert.*;

import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.nio.file.Files;
import java.security.KeyPair;
import java.security.KeyPairGenerator;
import java.security.Signature;
import java.util.zip.ZipEntry;
import java.util.zip.ZipOutputStream;
import org.junit.Before;
import org.junit.BeforeClass;
import org.junit.Rule;
import org.junit.Test;
import org.junit.rules.TemporaryFolder;

public class WebVersionsTest {

    @Rule
    public final TemporaryFolder folder = new TemporaryFolder();

    private static KeyPair ours, theirs;
    private WebVersions versions;

    @BeforeClass
    public static void keys() throws Exception {
        KeyPairGenerator generator = KeyPairGenerator.getInstance("RSA");
        generator.initialize(2048);
        ours = generator.generateKeyPair();
        theirs = generator.generateKeyPair();
    }

    @Before
    public void app() {
        versions = app("1.2.0", "side");
    }

    private WebVersions app(String builtIn, String side) {
        return new WebVersions(new File(folder.getRoot(), "web"), builtIn, side);
    }

    private File zip(String... namesAndTexts) throws IOException {
        File zip = folder.newFile();
        try (ZipOutputStream out = new ZipOutputStream(new FileOutputStream(zip))) {
            for (int i = 0; i < namesAndTexts.length; i += 2) {
                out.putNextEntry(new ZipEntry(namesAndTexts[i]));
                out.write(namesAndTexts[i + 1].getBytes());
            }
        }
        return zip;
    }

    private File pages(String version, String side) throws IOException {
        return zip("index.html", "pages " + version, "assets/a.js", "1", "update.txt", "version=" + version + "\nnative=" + side + "\n");
    }

    private static byte[] sign(File file, KeyPair key) throws Exception {
        Signature signature = Signature.getInstance("SHA256withRSA");
        signature.initSign(key.getPrivate());
        signature.update(Files.readAllBytes(file.toPath()));
        return signature.sign();
    }

    private void add(String version) throws Exception {
        File zip = pages(version, "side");
        versions.add(zip, sign(zip, ours), ours.getPublic(), version);
    }

    private static String name(File file) {
        return file == null ? "built in" : file.getName();
    }

    @Test
    public void usesNewPagesFromTheNextStart() throws Exception {
        assertEquals("built in", name(versions.start()));
        versions.ready();
        add("1.2.1");
        File now = versions.start();
        assertEquals("pages 1.2.1", new String(Files.readAllBytes(new File(now, "index.html").toPath())));
        assertTrue(new File(now, "assets/a.js").isFile());
        versions.ready();
        assertEquals("1.2.1", name(versions.start()));
        assertEquals("1.2.1", name(versions.start()));
    }

    @Test
    public void goesBackWhenNewPagesNeverSaidReady() throws Exception {
        add("1.2.1");
        versions.start();
        versions.ready();
        add("1.2.2");
        assertEquals("1.2.2", name(versions.start()));
        assertEquals("1.2.1", name(versions.start())); // it hung, and the person opened the app again
        versions.ready();
        assertEquals("1.2.1", name(versions.start()));
        add("1.2.2"); // it may be tried again
        assertEquals("1.2.2", name(versions.start()));
        versions.ready();
        assertEquals("1.2.2", name(versions.start()));
    }

    @Test
    public void goesBackToThePagesInsideTheApp() throws Exception {
        add("1.2.1");
        assertEquals("1.2.1", name(versions.start()));
        assertEquals("built in", name(versions.start()));
        assertEquals("built in", name(versions.start()));
    }

    @Test
    public void refusesWhatIsNotSignedByUs() throws Exception {
        File zip = pages("1.2.1", "side");
        assertThrows(IOException.class, () -> versions.add(zip, sign(zip, theirs), ours.getPublic(), "1.2.1"));
        File other = pages("1.2.1", "side");
        try (FileOutputStream out = new FileOutputStream(other, true)) {
            byte[] good = sign(other, ours);
            out.write(0);
            out.flush();
            assertThrows(IOException.class, () -> versions.add(other, good, ours.getPublic(), "1.2.1"));
        }
        assertEquals("built in", name(versions.start()));
    }

    @Test
    public void refusesPagesForAnotherAppOrVersion() throws Exception {
        File side = pages("1.2.1", "other side");
        assertThrows(IOException.class, () -> versions.add(side, sign(side, ours), ours.getPublic(), "1.2.1"));
        File old = pages("1.2.0", "side");
        assertThrows(IOException.class, () -> versions.add(old, sign(old, ours), ours.getPublic(), "1.2.0"));
        File wrong = pages("1.2.1", "side");
        assertThrows(IOException.class, () -> versions.add(wrong, sign(wrong, ours), ours.getPublic(), "1.3.0"));
        assertThrows(IOException.class, () -> versions.add(wrong, sign(wrong, ours), ours.getPublic(), "../1.3.0"));
        assertEquals("built in", name(versions.start()));
    }

    @Test
    public void neverWritesOutsideItsFolder() throws Exception {
        File zip = zip("../../stolen.txt", "x");
        assertThrows(IOException.class, () -> versions.add(zip, sign(zip, ours), ours.getPublic(), "1.2.1"));
        assertFalse(new File(folder.getRoot(), "stolen.txt").exists());
    }

    @Test
    public void anAppThatAndroidInstalledLaterWins() throws Exception {
        add("1.2.1");
        versions.start();
        versions.ready();
        assertEquals("built in", name(app("1.3.0", "side").start()));
        assertEquals(0, new File(folder.getRoot(), "web").listFiles(File::isDirectory).length);
    }

    @Test
    public void anotherAndroidSideDoesNotUseThePages() throws Exception {
        add("1.2.1");
        versions.start();
        versions.ready();
        assertEquals("built in", name(app("1.2.0", "new side").start()));
    }

    @Test
    public void aDamagedStateMeansThePagesInsideTheApp() throws Exception {
        add("1.2.1");
        Files.write(new File(folder.getRoot(), "web/state.txt").toPath(), new byte[] { 0, 1, 2 });
        assertEquals("built in", name(versions.start()));
    }
}
