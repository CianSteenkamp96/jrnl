# 3. A visible folder in Google Drive

**Decision:** JRNL makes a normal folder with a data file and a text file per chapter, and asks only for the `drive.file` permission.

**Why:** A journal should still be readable in twenty years, without this app. `drive.file` covers only files that JRNL made, so it cannot see the rest of the Drive, and Google does not require a review for it.

**When it fails:** Settings gives the reason. The first screen has a line about it when Google wants something from the person or gives an error, and when changes have waited for more than a day. Being without a connection for less than that is normal, so nothing is said about it.

**Consequence:** JRNL cannot put its folder inside an existing one. The person can move it; JRNL finds it by a hidden label. Changes made to the text files in Drive are not read back, and are overwritten when that chapter changes.
