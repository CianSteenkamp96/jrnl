# Testing

Tests come first: write one that fails, make it pass, then tidy up.

`tests/unit/devices.test.ts` lets three devices write, delete and sync in random order. When it fails it names the seed and shows what happened, so the same run can be repeated.

| Where          | What                                                                                                                                         | Run                  |
| -------------- | -------------------------------------------------------------------------------------------------------------------------------------------- | -------------------- |
| `tests/unit`   | The rules, and the app layer with a stand-in clock, disk and Google Drive. Two devices that sync are two objects here.                       | `npm test`           |
| `tests/e2e`    | Clicking through the real app in a browser. `phone.ts` answers for Android over the same bridge that Capacitor uses, and controls the clock. | `npm run test:e2e`   |
| `tests/device` | The app on an Android emulator: the real plugins, sharing from another app, the keyboard, the lock after a restart, both kinds of update.    | `scripts/android.sh` |

`tests/e2e/sync.spec.ts` is about what another device does while this one is in use. How two versions of the journal become one is in `tests/unit/merge.test.ts` and `devices.test.ts`.

`android/app/src/debug` holds a stand-in for ColorNote and one for the speech recogniser (`FakeSpeech`), only for the emulator test. `android/app/src/test` tests the plain Java classes.

`scripts/android.sh` needs Docker and `/dev/kvm`. It tries the app on Android 15 and on Android 17, because Android and its web view treat the edges of the screen and the network differently there; `ANDROIDS=37.2` picks one. On GitHub it is Android 15 only. CI runs all three for a pull request and on `main`, plus lint, types and Android's own lint, unless the commit says `[skip ci]`; then run them here. It also checks how much of `domain` and `app` the unit tests reach: at least 95% of the lines and functions, and 90% of the branches. Locally: `npm test -- --coverage`. The screens have no unit tests; clicking through the app covers those.

`SHOTS=1 npx playwright test looks` puts pictures of the screens in `shots/`.

**Not tested automatically**, because it needs a real phone, account or finger: how well dictation understands each language, signing in to Google and ChatGPT, what Jurno answers, and the fingerprint. Try these by hand after changing `Dictation.java`, `DriveAuth.java`, `Loopback.java`, `Stream.java` or `Guard.java`.
