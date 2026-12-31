# Privacy

JRNL is a personal journal app for Android. It has no server, no ads and no tracking, and its maker cannot see what you write.

## What stays on your phone

Your journal, your settings and the app's own password, which is only kept in a scrambled form. Removing the app removes them from the phone.

## What leaves your phone, and when

- **Google Drive**, only if you sign in with Google. JRNL then keeps a copy of your journal in a JRNL folder in your own Drive. It asks for one permission (`drive.file`), which covers only the files that JRNL made itself. It also reads the email address of the account, to show you which one is in use. Both go straight between your phone and Google.
- **OpenAI**, only if you connect ChatGPT. When you ask Jurno a question, the question and the entries it is about go to OpenAI, on your own ChatGPT plan. If you turn on **Tidy up with ChatGPT**, the words that you dictate in an entry go there as text when you stop dictating, to be corrected; not in locked chapters, and never the sound. JRNL asks OpenAI not to store any of this. Your chats are kept on your phone only, until you delete them.
- **Speech recognition**, only while you dictate. If your phone cannot do the language by itself, Android sends the sound to Google. JRNL does not keep recordings.
- **GitHub**, to look for a newer version of the app and to download it. Nothing from your journal is sent.

What JRNL gets from your Google account is used for the copy in your Drive and for nothing else, with one exception that you start yourself: entries that came in from Drive are part of your journal, so they can be in a question to Jurno. Words that you dictate are sent to be tidied up without the rest of the entry. Nothing is sold or used for ads, or to train AI by JRNL.

## Stopping and deleting

- Sign out of Google in JRNL's settings, or take the permission back at <https://myaccount.google.com/connections>.
- The files in your Drive are yours. Delete the JRNL folder there to remove them.
- What you delete in JRNL stays in its bin for 30 days.

## Questions

Ask them at <https://github.com/CianSteenkamp96/jrnl/issues>. That page is public, so leave out anything private.

Last changed: 30 December 2026.
