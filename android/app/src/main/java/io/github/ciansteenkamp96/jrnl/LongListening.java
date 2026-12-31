package io.github.ciansteenkamp96.jrnl;

/**
 * Decides whether to ask a recogniser to go on listening through pauses. Not all of them can, and Android has no way to
 * find out beforehand. One that refuses is not asked again.
 */
class LongListening {

    private boolean works;
    private boolean refused;

    boolean wanted() {
        return !refused;
    }

    /** Words came in while it was asked for. */
    void heard() {
        works = true;
    }

    /** It went wrong while it was asked for. `passing`: for a reason that has nothing to do with it, such as the connection. */
    void failed(boolean passing) {
        if (!works && !passing) refused = true;
    }
}
