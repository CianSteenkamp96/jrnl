# Setting up Google Drive

Google has to know the app before it lets anyone sign in. This is done once, by the owner of the app. It is free and takes about ten minutes on a computer. Until then, everything except Google Drive works.

Use your **personal** Google account, not a work account. Google sometimes renames buttons; these names are from December 2026.

1. **Make a project.** Go to <https://console.cloud.google.com/projectcreate>. Name it `JRNL`, leave the organisation empty and click **Create**. Skip any offer of a free trial or billing. Check that **JRNL** is selected at the top of each of the next pages.
2. **Turn on Drive.** Go to <https://console.cloud.google.com/apis/library/drive.googleapis.com> and click **Enable**.
3. **Describe the app.** Go to <https://console.cloud.google.com/auth/overview> and click **Get started**.
   - App name: `JRNL`. Support email: your own address.
   - Audience: **External**.
   - Contact: your own address. Agree, and click **Create**.
4. **Choose the permission.** Open **Data access → Add or remove scopes**. Under **Manually add scopes** paste the line below, then click **Add to table**, **Update** and **Save**.

   ```
   https://www.googleapis.com/auth/drive.file
   ```

   It belongs in the group of non-sensitive scopes. It covers only files that JRNL makes itself.
5. **Fill in the links.** Without them Google does not let you publish. Open **Branding** and fill in:
   - Application home page: `https://github.com/CianSteenkamp96/jrnl`
   - Application privacy policy link: `https://github.com/CianSteenkamp96/jrnl/blob/main/docs/privacy.md`
   - Authorised domains → **Add domain**: `github.com`

   Leave the logo empty, because with a logo Google wants to verify the app. Leave the Terms of Service link empty too. Click **Save**.
6. **Publish.** Open **Audience** and click **Publish app**. The status becomes **In production**. Otherwise Google asks you to sign in again every seven days. You don't have to ask for verification.
7. **Add the Android app.** Open **Clients → Create client** and choose **Android**.
   - Name: `JRNL Android`
   - Package name: `io.github.ciansteenkamp96.jrnl`
   - SHA-1 fingerprint: `91:09:CD:6A:3B:C3:A2:30:89:A9:92:AB:BA:14:53:D0:45:41:91:52`

   Click **Create**. There is nothing to copy back into the app.

Then open JRNL → **Settings → Sign in with Google**. A new client can take from a few minutes to a few hours to work.

## If it does not work

- **"Google does not know JRNL yet"**, or an older version that says "Google sign-in failed (8)": these steps were not done yet. If they were: the package name or fingerprint in step 7 is not exactly right, Google is not ready yet, or the app was not installed from the GitHub release.
- **Publish app is grey, or Google says the branding is incomplete**: check that all of step 5 is filled in and saved, then reload the page.
- **"Access blocked"**: step 6 was missed.
- **"Google Drive gave an error (403)"**: step 2 was missed.
