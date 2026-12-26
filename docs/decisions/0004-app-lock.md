# 4. The password locks the app and does not encrypt

**Decision:** The optional password is checked against a slow hash (PBKDF2). The journal itself is not encrypted with it.

**Why:** It has to keep out somebody who holds the unlocked phone. Android already encrypts the storage and keeps other apps out. Encrypting with the password would mean that a forgotten password loses the journal.

**Consequence:** The files in Drive can be read by whoever can open that Drive. Adding a fingerprint to the phone makes the app ask for the password once, so knowing the PIN of the phone is not enough. Android's own backup is off, so that a fresh install does not bring the old password back.
