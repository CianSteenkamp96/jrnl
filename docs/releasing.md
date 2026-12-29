# Making a new version

1. Set the version in `package.json` with `npm version 1.2.3 --no-git-tag-version`, and commit it.
2. `git tag v1.2.3 && git push origin main v1.2.3`

GitHub then runs all checks, signs the app and publishes it as a release, with the text and QR code of `.github/release-notes.md` on its page. The QR code always leads to the newest version. The app offers it within a day, or at once with **Settings → Check for updates**.

A release that only changes the pages (`src/`) comes in without Android's installer. Anything under `android/`, `capacitor.config.json` or a Capacitor package changes the Android side, and then people have to install it. On a Samsung phone that means turning off Auto Blocker for a moment, so keep such changes together.

## Without GitHub's computers

`scripts/android.sh check` does the Android checks here in Docker, and `scripts/android.sh release <folder with the key>` makes the signed files in `update/docker/<version>`. Put `[skip ci]` in the message of the commit that gets the tag, and publish by hand:

```sh
gh release create v1.2.3 update/docker/1.2.3/* --title "JRNL 1.2.3" --generate-notes --latest --notes-file .github/release-notes.md
```

## Trying a version first

A tag on a branch that is not in `main` yet is published as a **pre-release**: signed and installable, but the app does not offer it. When it is good, merge the branch and run `gh release edit v1.2.3 --prerelease=false --latest`.

## The signing key

Android only installs an update that is signed with the same key as the app that is there. The key is in the repo secrets `KEYSTORE_BASE64` and `KEYSTORE_PASSWORD`, which cannot be read back, so keep the original somewhere safe. It is never in the repo.
