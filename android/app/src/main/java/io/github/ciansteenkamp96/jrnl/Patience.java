package io.github.ciansteenkamp96.jrnl;

/** Decides how long to wait before listening again after a hiccup, and when it is no use any more. */
class Patience {

    static final long GIVE_UP = -1;
    private static final long FIRST_MS = 200;
    private static final long LONGEST_MS = 3_000;
    private static final long MOST_MS = 20_000;

    private long began = -1;
    private long wait = FIRST_MS;

    /** Listening works again. */
    void good() {
        began = -1;
        wait = FIRST_MS;
    }

    /** It went wrong at `now`. Returns how many milliseconds to wait, or GIVE_UP when it has gone wrong all the time. */
    long bad(long now) {
        if (began < 0) began = now;
        else if (now - began > MOST_MS) return GIVE_UP;
        long result = wait;
        wait = Math.min(LONGEST_MS, wait * 2);
        return result;
    }
}
