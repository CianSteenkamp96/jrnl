# Architecture

```mermaid
flowchart TD
  main["main.ts: puts everything together"]
  ui["ui: screens"]
  platform["platform: disk, Drive, Android"]
  app["app: saving, sync, lock, dictation, Jurno"]
  domain["domain: the rules of the journal"]
  java["Java plugins in android/"]
  main --> ui & platform & app
  ui --> app & domain
  platform --> app
  platform --> java
  app --> domain
```

An arrow means "knows about". The linter refuses imports in the other direction for `domain` and `app`.

| Layer            | What is in it                                                                                                                                                                                                                                   |
| ---------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `src/domain`     | Pure functions: a journal goes in, a new journal comes out. No clock, no disk, no screen.                                                                                                                                                       |
| `src/app`        | Things with a state: the store, a draft, sync, the lock. They reach the outside through the interfaces in `ports.ts`, so tests can use stand-ins.                                                                                               |
| `src/platform`   | The real versions of those interfaces: IndexedDB, Google Drive and ChatGPT over their web APIs, and typed doors to the Java plugins (`native.ts`).                                                                                              |
| `src/ui`         | Each screen is a function that builds its elements. `ui.ts` shows one at a time and remembers the way back.                                                                                                                                     |
| `android/…/jrnl` | One Java class per thing that a web page cannot do: `Dictation`, `DriveAuth`, `Guard` (fingerprint, hiding), `Loopback` (signing in through the browser), `SharedText`, `Stream` (answers of Jurno while they come in), `Updater`, `WebUpdate`. |

## Saving

The whole journal is one value in IndexedDB, written after every change. While somebody types, that is half a second after the last key, and at once when the app is left. If writing fails, the change stays in memory, the app says so, and the next save includes it.

An entry is stored under `chapter/date`. That key is what guarantees one entry per chapter per day.

## Sync

Each device keeps the **base**: the journal as it was after its last sync. To sync, a device

1. downloads the data file,
2. merges base, own journal and data file, record by record,
3. uploads the result if it differs, and keeps it as the new base,
4. rewrites the readable files that changed.

The merge (`src/domain/merge.ts`) follows one rule: words are never lost.

- Changed on one side only: that side wins.
- Both added to the same entry: both additions are kept, oldest first.
- Both rewrote the same entry: both versions are kept, with a line between them.
- Edited on one side, deleted on the other: the edit wins. Writing in a chapter that was deleted elsewhere brings it back.
- Text that goes on in the same paragraph stays in one piece; what the other side added comes after it.
- A data file with records that are older than the base was made by a device that had missed our upload. Our version is then sent again, together with any words in that file that we do not know.

Drive cannot refuse an upload because somebody else was first, so of two uploads at the same moment only the last one stays. The data file therefore lists how many uploads of each device its writer had seen (`src/app/uploads.ts`). A device that finds one of its own uploads missing merges with what the file held before that upload, not with the base.

Files are found by a label that only JRNL can see, not by name or place, so the folder can be moved or renamed. A data file that JRNL cannot read is never overwritten.

## Dictation

Android's recogniser normally stops at every pause, and starting it again takes a moment in which nothing is heard. So `Dictation.java` asks for a session that goes on through pauses and gives each sentence when it is ready (`EXTRA_SEGMENTED_SESSION`, from Android 13). A recogniser may ignore that, and then it is started again after each pause; or refuse it, and then it is not asked again (`LongListening`). This goes on until the person taps stop, or is silent for three minutes. The page says "One moment…" until Android reports that it really listens (`ready`), because words before that are lost. It keeps the screen on, because Android stops the microphone when the app is out of sight. When Android's recogniser trips, it tries again for twenty seconds (`Patience`) before it gives up. It uses the phone's own recogniser when that has the language, and Google's otherwise. `Dictator` passes the words on to the field that is listening now, and `SpokenField` puts them at the cursor.

Each guess of the recogniser normally holds the whole phrase, and replaces the guess before it. After a pause it can begin again with only the new words, without saying so. `hearPart` in `domain/speechText.ts` tells the two apart by comparing the words and the time in between, and when it cannot be sure it keeps the words: twice is better than gone.

A recogniser that goes on through pauses can also give a finished phrase again, with the next words behind it. `repeated` recognises that, and only the new words are added. It leaves short words, and sentences that somebody had the time to say again. Each phrase also begins with a capital, which `joinSpeech` makes small in the middle of a sentence, except for `I`, days, months, abbreviations and names that are in the text already.

**Tidying up**, when it is on: once dictation stops, `tidyUp` sends the words that were just spoken (`SpokenField.spoken()`) to the same `ChatModel` as Jurno, and nothing else of the entry. `keepsWords` compares the answer with what was said and refuses one that lost, added or translated words. `replaceSpoken` puts the answer in the place of those words only if they are still there, in the open field or, after Done, in the stored entry. See [decision 10](decisions/0010-tidying-dictation.md).

## Jurno

A **chat** (`JurnoChat`) gathers the entries it is about, sends them with the question to a `ChatModel`, and grows while the answer comes in. `JurnoChats` holds all of them and keeps them under one key on the phone. They are not part of the journal, so they are not in Drive or in an export ([issue 26](https://github.com/CianSteenkamp96/jrnl/issues/26)). A question that is still waiting when the app closes can be asked again. See [decision 7](decisions/0007-jurno-on-chatgpt.md).

## Sharing

`ShareActivity` takes in what another app shares and hands it to the one JRNL that runs in its own window. Some apps start the receiver inside _their_ window. If that were `MainActivity`, two JRNLs would run at once, each with its own copy of the journal in memory, and the last one to save would win.

## Updates

A release has the whole app (`jrnl.apk`) and the pages alone (`web-<name>.zip`, signed). The name stands for the Android side: the Java code, the settings and the plugins (`scripts/native-id.mjs`). When it is the same as that of the installed app, only the pages are fetched and JRNL starts again with them. Otherwise Android's installer opens. See [decision 8](decisions/0008-pages-update-themselves.md).
