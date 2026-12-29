# Testing

Tests come first: write one that fails, make it pass, then tidy up.

`tests/unit/devices.test.ts` lets three devices write, delete and sync in random order. When it fails it names the seed and shows what happened, so the same run can be repeated.

| Where          | What                                                                                                                                         | Run                  |
| -------------- | -------------------------------------------------------------------------------------------------------------------------------------------- | -------------------- |
| `tests/unit`   | The rules, and the app layer with a stand-in clock, disk and Google Drive. Two devices that sync are two objects here.                       | `npm test`           |
| `tests/e2e`    | Clicking through the real app in a browser. `phone.ts` answers for Android over the same bridge that Capacitor uses, and controls the clock. | `npm run test:e2e`   |
| `tests/device` | The app on an Android emulator: the real plugins, sharing from another app, the keyboard, the lock after a restart, both kinds of update.    | `scripts/android.sh` |

`android/app/src/debug` holds a stand-in for ColorNote, only for the emulator test. `android/app/src/test` tests the plain Java classes.

`scripts/android.sh` needs Docker and `/dev/kvm`. CI runs all three on every push, plus lint, types and Android's own lint. It also checks that at least 90% of the lines in `domain` and `app` are tested.

`SHOTS=1 npx playwright test looks` puts pictures of the screens in `shots/`.

**Not tested automatically**, because it needs a real phone, account or finger: how well dictation understands each language, signing in to Google and ChatGPT, what Jurno answers, and the fingerprint. Try these by hand after changing `Dictation.java`, `DriveAuth.java` or `Guard.java`.
