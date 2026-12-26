# 6. The journal is stored in two places

**Decision:** Values live in the web view's database (IndexedDB). A few seconds later, and when the app goes to the background, they are also written to files of the app itself. When the database is empty, the files are read.

**Why:** Android may clear the database when the phone runs out of space. A web page can ask to be spared, but the web view on Android 15 refused that (seen on the emulator in CI). Files of the app are never cleared.

The database counts when both have a value. Only when writing to the database failed and the files did work, the files count until the database works again.

**Consequence:** Everything that JRNL keeps on the phone goes through `SafeStorage`, the password included. Otherwise a cleared database would also mean an open lock.
