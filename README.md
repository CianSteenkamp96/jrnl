# JRNL

A plain journal for Android. It has chapters, one entry a day in each, and a microphone for when typing is too slow.

[**Download for Android**](https://github.com/CianSteenkamp96/jrnl/releases/latest/download/jrnl.apk) (Android 8 or newer). It is a personal app: free, no ads, no account needed.

Or scan this with the camera of your phone:

<img src="docs/install-qr.png" alt="QR code that downloads JRNL" width="220">

Open the file when it is downloaded. The first time, Android asks whether your browser may install apps: allow it. On a Samsung phone, turn off **Auto Blocker** until it is installed. Most updates after that come in without all this.

## What it does

- **Chapters** have a title and a colour, which you can change at any time.
- **Folders** to group chapters, if you want, also with a colour.
- **One entry per chapter per day.** What you add later that day joins the same entry. Older entries can be edited, or given another date.
- **Dictation** in English, Afrikaans and Dutch, on the phone itself where it can. If you want, ChatGPT corrects what you said when you stop.
- **Import from ColorNote**, one note at a time, with a preview.
- **Jurno**, if you want: an AI that answers questions about everything, a folder, a chapter or one entry, and names the entries it got that from. You can have several chats, each with its own title; they are kept on the phone only. It runs on your own ChatGPT Plus or Pro plan.
- **Google Drive**, if you want: a JRNL folder with a text file per chapter that you can read anywhere, and a data file that keeps your devices the same. The first screen says so when the backup needs attention.
- **A password and fingerprint** on the app, on single chapters, or on both, if you want. It is one password for everything.
- **Deleting** an entry or a whole chapter: open it and tap the bin, or press and hold it in the list. The bin in Settings keeps it for 30 days.
- Search, export, and updates from the Settings screen.

There are no reminders, streaks or word counts.

## Your words

The journal is kept on your phone. It only leaves the phone when you sign in to Google Drive, and then it goes straight to your own Drive. JRNL can only see the files that it made there. There is no server in between. More in [Privacy](docs/privacy.md).

When you ask Jurno something, the entries that you ask about go to OpenAI. With **Tidy up with ChatGPT** on in Settings, what you dictate in an entry goes there too, as text and not from locked chapters. The app asks OpenAI not to store any of it. Otherwise nothing goes there.

When you dictate in a language that your phone cannot do by itself, Android sends the sound to Google; the app shows this while it listens. JRNL does not keep recordings. Once a day the app asks GitHub whether there is a newer version, and sends nothing about you.

The password keeps people out of the app or of the chapters that you lock. It does not encrypt the journal, and it does not cover the files in Drive ([why](docs/decisions/0004-app-lock.md)).

## For developers

TypeScript without a UI framework, wrapped as an Android app with [Capacitor](https://capacitorjs.com). You need Node 24.

```sh
npm ci
npx playwright install chromium   # once, for the click-through tests
npm run dev                       # the app in a browser, without the Android parts
npm run check                     # lint, unit tests, types, build, click-through tests
```

| Read                                         | For                                          |
| -------------------------------------------- | -------------------------------------------- |
| [docs/architecture.md](docs/architecture.md) | how the code is laid out, and how sync works |
| [docs/testing.md](docs/testing.md)           | what is tested where, and what is not        |
| [docs/releasing.md](docs/releasing.md)       | making a new version                         |
| [docs/google-setup.md](docs/google-setup.md) | the one-time setup for Google Drive          |
| [docs/decisions](docs/decisions)             | why things are as they are                   |
| [GLOSSARY.md](GLOSSARY.md)                   | what the words mean                          |
