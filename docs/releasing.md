# Making a new version

1. Set the version in `package.json` with `npm version 1.2.3 --no-git-tag-version`, and commit it.
2. `git tag v1.2.3 && git push origin main v1.2.3`

GitHub then runs all checks, signs the app and publishes it as a release, with the text and QR code of `.github/release-notes.md` on its page. The QR code always leads to the newest version. The app offers it within a day, or at once with **Settings → Check for updates**.

## The signing key

Android only installs an update that is signed with the same key as the app that is there. The key is in the repo secrets `KEYSTORE_BASE64` and `KEYSTORE_PASSWORD`, which cannot be read back, so keep the original somewhere safe. It is never in the repo.
