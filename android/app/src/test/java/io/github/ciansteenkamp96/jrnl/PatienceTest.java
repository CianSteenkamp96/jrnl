package io.github.ciansteenkamp96.jrnl;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertTrue;

import org.junit.Test;

public class PatienceTest {

    @Test
    public void waitsLongerEachTimeAndGivesUpAfterTwentySeconds() {
        Patience patience = new Patience();
        long now = 0;
        int tries = 0;
        for (long wait; (wait = patience.bad(now)) != Patience.GIVE_UP; now += wait) {
            assertTrue(wait >= 200 && wait <= 3_000);
            tries++;
        }
        assertTrue(now > 20_000 && now < 26_000);
        assertTrue(tries >= 8);
    }

    @Test
    public void aHiccupNowAndThenNeverAddsUp() {
        Patience patience = new Patience();
        for (long now = 0; now < 3_600_000; now += 5_000) {
            assertEquals(200, patience.bad(now));
            patience.good();
        }
    }
}
