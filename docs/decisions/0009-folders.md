# 9. A chapter points to its folder

**Decision:** Folders are records of their own with only a name and a colour. A chapter holds the id of its folder. There are no folders in folders, and the files in Drive are not put in folders.

**Why:** Two devices can then each move a different chapter into the same folder without a conflict. A folder that is removed takes nothing with it: its chapters point to something that is gone, so they are outside again, and Undo only has to bring back the folder.

**Consequence:** The data file stays readable for versions from before folders. They leave the folders out when they write it, and the merge then keeps ours, also which folder a chapter is in. As long as such a version is in use, the names of folders are only safe on the devices that know them.
