# 4. The password locks the app and does not encrypt

**Decision:** The optional password is checked against a slow hash (PBKDF2). The journal itself is not encrypted with it.

**Why:** It has to keep out somebody who holds the unlocked phone. Android already encrypts the storage and keeps other apps out. Encrypting with the password would mean that a forgotten password loses the journal.

**Consequence:** The files in Drive can be read by whoever can open that Drive. Adding a fingerprint to the phone makes the app ask for the password once, so knowing the PIN of the phone is not enough. Android's own backup is off, so that a fresh install does not bring the old password back.

## Chapters can be locked too

**Decision:** There is one password, for the app and for any chapter that somebody locks. Which chapters are locked is kept with the password on the phone, not in the journal.

**Why:** Two passwords are one more to forget. If the lock went to other devices without the password, it would mean nothing there, or lock people out.

**Consequence:** After installing again, no chapter is locked until it is done again. Each screen about a chapter is made with `aboutChapter()`, which asks for the password when the chapter is closed. A chat with Jurno is about every chapter that was read in it (`aboutChapters()`). A chapter closes when no screen about it is left on the way back, and after a while away. What would show a closed chapter by a detour leaves it out (search, Jurno, the bin) or asks first (export, signing in to Google, emptying the bin, changing the lock). It also asks when the whole app has a lock and is open.
