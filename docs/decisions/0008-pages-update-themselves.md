# 8. New pages come in without an installation

**Decision:** Most of JRNL is web pages inside the app. A release that only changes those is fetched by the app itself. Android's installer is only needed when the Android side changed too.

**Why:** Samsung's Auto Blocker refuses every installation and update from outside a store, so each small fix would mean turning off the security of the phone for a moment.

**How it stays safe:**

- The pages are signed with the key of the app, and the app checks them against its own key. A changed file, or a release that somebody else made, is refused.
- Only pages newer than the present ones, made for exactly this Android side, are used.
- New pages are on trial the first time. When the app is started again and they never said that they started well, the pages from before are back.
- A newer app that Android installed always wins over pages that came in earlier.

**Consequence:** An app from the Play Store may not do this, so a version for the store has to leave it out.
