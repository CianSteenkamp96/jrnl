# 1. A web app in Capacitor

**Decision:** The app is TypeScript in a web view, with small Java plugins for what a web page cannot do. There is no UI framework.

**Why:** The rules, the sync and nearly all screens can be tested in seconds without an emulator. The app has about ten simple screens, so a framework would add more than it saves.

**Consequence:** Anything close to the phone needs a plugin and a test on the emulator.
