package io.github.ciansteenkamp96.jrnl;

import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;

import org.junit.Test;

public class LongListeningTest {

    private final LongListening listening = new LongListening();

    @Test
    public void isTriedAtFirst() {
        assertTrue(listening.wanted());
    }

    @Test
    public void isLeftOutWhenTheRecogniserRefusesIt() {
        listening.failed(false);
        assertFalse(listening.wanted());
    }

    @Test
    public void aBadConnectionSaysNothingAboutIt() {
        listening.failed(true);
        assertTrue(listening.wanted());
    }

    @Test
    public void onceWordsCameInItIsNotToBlame() {
        listening.heard();
        listening.failed(false);
        assertTrue(listening.wanted());
    }
}
