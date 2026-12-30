import type { Page } from '@playwright/test';
import { expect, fakeDrive, test } from './phone';

test('signing in backs up the journal, and later changes follow by themselves', async ({ phone, page }) => {
  const files = await fakeDrive(page);
  await phone.android(() => {
    window.android.answers['DriveAuth.authorize'] = () => ({ token: 't' });
  });
  await phone.newChapter('Garden');
  await phone.write('Dug.');
  await phone.tap('Back');
  await phone.tap('Settings');
  await phone.tap(/^Sign in with Google/);
  await expect(page.getByText('me@example.com')).toBeVisible();
  await expect(page.getByText(/Backed up/)).toBeVisible();
  const names = () => [...files.values()].map((f) => f.name).sort();
  expect(names()).toEqual(['Garden.txt', 'JRNL', 'jrnl-data.json']);
  await phone.tap('Back');
  await phone.write('Planted.');
  await page.clock.runFor(15_000);
  await expect
    .poll(() => [...files.values()].find((f) => f.name === 'Garden.txt')?.body)
    .toContain('Planted.');
  expect((await phone.calls('DriveAuth.authorize'))[0]).toMatchObject({ interactive: true });
});

test('when Google wants a tap, the app says so and does not open anything by itself', async ({
  phone,
  page,
}) => {
  await fakeDrive(page);
  await phone.android(() => {
    let first = true;
    window.android.answers['DriveAuth.authorize'] = ({ interactive }: { interactive: boolean }) => {
      if (first || interactive) {
        first = false;
        return { token: 't' };
      }
      throw Object.assign(new Error('tap'), { code: 'TAP' });
    };
  });
  await phone.tap('Settings');
  await phone.tap(/^Sign in with Google/);
  await expect(page.getByText(/Backed up/)).toBeVisible();
  await phone.restart();
  await phone.android(() => {
    window.android.answers['DriveAuth.authorize'] = () => {
      throw Object.assign(new Error('tap'), { code: 'TAP' });
    };
  });
  await phone.tap('Settings');
  await phone.tap('Back up now');
  await expect(page.getByText('Google wants you to confirm')).toBeVisible();
});

test('the first screen says when the backup needs attention, and leads to the reason', async ({
  phone,
  page,
}) => {
  await fakeDrive(page);
  await phone.android(() => {
    window.android.answers['DriveAuth.authorize'] = () => ({ token: 't' });
  });
  await phone.newChapter('Garden');
  await phone.tap('Back');
  await phone.tap('Settings');
  await phone.tap(/^Sign in with Google/);
  await expect(page.getByText(/Backed up/)).toBeVisible();
  await phone.tap('Back');
  await expect(phone.button(/^Garden/)).toBeVisible();
  const warning = phone.button(/^Not backed up since/);
  await expect(warning).toHaveCount(0);

  await page.route(/googleapis\.com/, (route) =>
    route.fulfill({ status: 403, body: 'storageQuotaExceeded' }),
  );
  await phone.write('Dug.');
  await phone.tap('Back');
  await page.clock.runFor(15_000);
  await expect(warning).toBeVisible();
  await warning.click();
  await expect(page.getByText('Your Google Drive is full.')).toBeVisible();

  await page.unroute(/googleapis\.com/);
  await fakeDrive(page);
  await phone.tap('Back up now');
  await expect(page.getByText('Your Google Drive is full.')).toHaveCount(0);
  await phone.tap('Back');
  await expect(phone.button(/^Garden/)).toBeVisible();
  await expect(warning).toHaveCount(0);
});

test('a phone without a connection is no reason to warn on the first screen', async ({ phone, page }) => {
  await fakeDrive(page);
  await phone.android(() => {
    window.android.answers['DriveAuth.authorize'] = () => ({ token: 't' });
  });
  await phone.newChapter('Garden');
  await phone.tap('Back');
  await phone.tap('Settings');
  await phone.tap(/^Sign in with Google/);
  await expect(page.getByText(/Backed up/)).toBeVisible();
  await phone.restart(); // so that Google is asked again
  await phone.android(() => {
    window.android.answers['DriveAuth.authorize'] = () => {
      throw Object.assign(new Error('Google cannot be reached. Is there a connection?'), { code: 'FAILED' });
    };
  });
  await phone.tap('Settings');
  await phone.tap('Back up now');
  await expect(page.getByText('Google cannot be reached')).toBeVisible();
  await phone.tap('Back');
  await expect(phone.button(/^Garden/)).toBeVisible();
  await expect(phone.button(/^Not backed up/)).toHaveCount(0);
});

test('a failed sign-in is explained', async ({ phone, page }) => {
  await phone.android(() => {
    window.android.answers['DriveAuth.authorize'] = () => {
      throw Object.assign(new Error('Google sign-in failed (17).'), { code: 'FAILED' });
    };
  });
  await phone.tap('Settings');
  await phone.tap(/^Sign in with Google/);
  await expect(page.getByRole('status')).toContainText('sign-in failed');
});

for (const said of ['Google sign-in failed (8).', 'Google does not know this app yet. See docs.'])
  test(`“${said}” leads to what has to be set up`, async ({ phone, page }) => {
    await phone.android((message) => {
      window.android.answers['DriveAuth.authorize'] = () => {
        throw Object.assign(new Error(message), { code: 'FAILED' });
      };
    }, said);
    await phone.tap('Settings');
    await phone.tap(/^Sign in with Google/);
    await page.clock.fastForward(20_000); // it stays, unlike a message at the bottom
    await expect(page.getByText(/does not know JRNL yet/)).toBeVisible();
    await expect(page.getByRole('link', { name: /google-setup/ })).toHaveAttribute(
      'href',
      'https://github.com/CianSteenkamp96/jrnl/blob/main/docs/google-setup.md',
    );
    await fakeDrive(page);
    await phone.android(() => {
      window.android.answers['DriveAuth.authorize'] = () => ({ token: 't' });
    });
    await phone.tap(/^Sign in with Google/);
    await expect(page.getByText(/Backed up/)).toBeVisible();
    await expect(page.getByText(/does not know JRNL yet/)).toHaveCount(0);
  });

test('an export can be restored on an empty phone', async ({ phone, page }) => {
  await phone.newChapter('Garden');
  await phone.write('Dug.');
  await phone.tap('Back');
  await phone.tap('Settings');
  await phone.tap(/^Export/);
  const files = async () =>
    ((await phone.calls('Filesystem.writeFile')) as { path: string; data: string }[]).filter(
      (f) => !f.path.startsWith('copy-'),
    );
  await expect.poll(async () => (await files()).length).toBe(1);
  const [file] = await files();
  expect(file?.path).toBe('jrnl-2026-12-26.json');
  await page.evaluate(
    () =>
      new Promise((done) => {
        const r = indexedDB.deleteDatabase('jrnl');
        r.onblocked = r.onsuccess = () => done(null);
      }),
  );
  await phone.restart();
  await expect(page.getByText('Start with a chapter')).toBeVisible();
  await phone.tap('Settings');
  await phone
    .field('Restore from an export')
    .setInputFiles({ name: 'x.json', mimeType: 'application/json', buffer: Buffer.from('nonsense') });
  await expect(page.getByRole('status')).toContainText('not a JRNL backup');
  await phone
    .field('Restore from an export')
    .setInputFiles({ name: 'x.json', mimeType: 'application/json', buffer: Buffer.from(file?.data ?? '') });
  await expect(page.getByRole('status')).toContainText('Restored');
  await phone.tap('Back');
  await expect(phone.button(/^Garden/)).toBeVisible();
});

const newer = (page: Page, ...files: string[]) =>
  page.route('https://api.github.com/**', (r) =>
    r.fulfill({
      json: { tag_name: 'v99.0.0', assets: ['jrnl.apk', ...files].map((name) => ({ name })) },
    }),
  );
const FILES = 'https://github.com/CianSteenkamp96/jrnl/releases/download/v99.0.0';

test('a newer version comes in without Android installing anything', async ({ phone, page }) => {
  await newer(page, 'web-n1.zip', 'web-n1.zip.sig');
  await phone.tap('Settings');
  await expect(page.getByText('Version 99.0.0 is ready')).toBeVisible();
  await phone.tap('Update');
  await expect.poll(() => phone.calls('WebUpdate.restart')).toHaveLength(1);
  expect(await phone.calls('WebUpdate.install')).toEqual([{ url: `${FILES}/web-n1.zip`, version: '99.0.0' }]);
  expect(await phone.calls('Updater.install')).toEqual([]);
});

test('Android installs a version that needs more than new pages', async ({ phone, page }) => {
  await newer(page, 'web-n2.zip', 'web-n2.zip.sig');
  await phone.tap('Settings');
  await expect(page.getByText(/Android has to install this one.*Auto Blocker/)).toBeVisible();
  await phone.tap('Update');
  expect(await phone.calls('Updater.install')).toEqual([{ url: `${FILES}/jrnl.apk` }]);
  expect(await phone.calls('WebUpdate.install')).toEqual([]);
});

test('when the new pages do not come in, nothing changes and it says so', async ({ phone, page }) => {
  await newer(page, 'web-n1.zip', 'web-n1.zip.sig');
  await phone.android(() => {
    window.android.answers['WebUpdate.install'] = () => {
      throw Object.assign(new Error('no'), { code: 'DOWNLOAD' });
    };
  });
  await phone.tap('Settings');
  await phone.tap('Update');
  await expect(page.getByText('The update did not work')).toBeVisible();
  expect(await phone.calls('WebUpdate.restart')).toEqual([]);
});

test('the app reports that it started, so that a broken update can be undone', async ({ phone }) => {
  await expect.poll(() => phone.calls('WebUpdate.ready')).toHaveLength(1);
});

test('looks for a newer version when asked', async ({ phone, page }) => {
  await phone.tap('Settings');
  await phone.tap('Check for updates');
  await expect(page.getByRole('status')).toContainText('GitHub cannot be reached');
  await page.route('https://api.github.com/**', (r) => r.fulfill({ json: { tag_name: 'v1.0.0' } }));
  await phone.tap('Check for updates');
  await expect(page.getByRole('status')).toContainText('You have the newest version');
});

test('a language that the phone can learn has a download button', async ({ phone, page }) => {
  await phone.android(() => {
    window.android.answers['Dictation.offline'] = ({ language }: { language: string }) => ({
      state: { 'en-GB': 'ready', 'nl-NL': 'download' }[language] ?? 'no',
    });
  });
  await phone.tap('Settings');
  await expect(page.getByText('Afrikaans: through Google')).toBeVisible();
  await phone.tap('Download Nederlands');
  expect(await phone.calls('Dictation.download')).toEqual([{ language: 'nl-NL' }]);
});

test('Android has to allow installing first, and then it can be tried again', async ({ phone, page }) => {
  await newer(page);
  await phone.android(() => {
    window.android.answers['Updater.install'] = () => {
      throw Object.assign(new Error('no'), { code: 'ALLOW' });
    };
  });
  await phone.tap('Settings');
  await phone.tap('Update');
  await expect(page.getByText(/Allow it, and tap Update again/)).toBeVisible();
  await phone.android(() => {
    window.android.answers['Updater.install'] = () => ({});
  });
  await phone.tap('Update');
  await expect(page.getByText(/Android is installing version 99.0.0/)).toBeVisible();
});

test('the English accent is used for dictation, and remembered', async ({ phone }) => {
  await phone.newChapter('Garden');
  await phone.tap('Back');
  await phone.tap('Settings');
  await phone.field('English accent').selectOption('South African');
  await expect
    .poll(async () => (await phone.calls('Dictation.offline')).map((o) => o.language))
    .toContain('en-ZA');
  await phone.restart();
  await phone.tap('Write today');
  await phone.tap('Dictate');
  expect((await phone.calls('Dictation.start'))[0]).toMatchObject({ language: 'en-ZA' });
});
