import type { Page } from '@playwright/test';
import { expect, test } from './phone';

/** A small Google Drive behind the real web addresses. */
async function fakeDrive(page: Page) {
  const files = new Map<string, { name: string; appProperties: Record<string, string>; body: string }>();
  await page.route('https://www.googleapis.com/**', async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const id = /\/files\/([^/]+)$/.exec(url.pathname)?.[1];
    if (url.pathname.endsWith('/about'))
      return route.fulfill({ json: { user: { emailAddress: 'me@example.com' } } });
    if (request.method() === 'GET' && id) return route.fulfill({ body: files.get(id)?.body ?? '' });
    if (request.method() === 'GET') {
      return route.fulfill({
        json: { files: [...files].map(([k, f]) => ({ id: k, createdTime: k, ...f, body: undefined })) },
      });
    }
    const data = request.postData() ?? '';
    const parts = data.startsWith('--')
      ? data.split(/\r\n--jrnl-[^\r]+/).map((p) => p.slice(p.indexOf('\r\n\r\n') + 4))
      : [data, ''];
    const key = id ?? `f${files.size + 1}`;
    files.set(key, { ...files.get(key), ...JSON.parse(parts[0] ?? '{}'), body: parts[1] ?? '' });
    return route.fulfill({ json: { id: key } });
  });
  return files;
}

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
  await page.reload();
  await phone.android(() => {
    window.android.answers['DriveAuth.authorize'] = () => {
      throw Object.assign(new Error('tap'), { code: 'TAP' });
    };
  });
  await phone.tap('Settings');
  await phone.tap('Back up now');
  await expect(page.getByText('Google wants you to confirm')).toBeVisible();
});

test('a failed sign-in is explained', async ({ phone, page }) => {
  await phone.android(() => {
    window.android.answers['DriveAuth.authorize'] = () => {
      throw Object.assign(new Error('Google sign-in failed (10)'), { code: 'FAILED' });
    };
  });
  await phone.tap('Settings');
  await phone.tap(/^Sign in with Google/);
  await expect(page.getByRole('status')).toContainText('sign-in failed');
});

test('an export can be restored on an empty phone', async ({ phone, page }) => {
  await phone.newChapter('Garden');
  await phone.write('Dug.');
  await phone.tap('Back');
  await phone.tap('Settings');
  await phone.tap(/^Export/);
  await expect.poll(async () => (await phone.calls('Filesystem.writeFile')).length).toBe(1);
  const [file] = (await phone.calls('Filesystem.writeFile')) as { path: string; data: string }[];
  expect(file?.path).toBe('jrnl-2026-12-26.json');
  await page.evaluate(
    () =>
      new Promise((done) => {
        const r = indexedDB.deleteDatabase('jrnl');
        r.onblocked = r.onsuccess = () => done(null);
      }),
  );
  await page.reload();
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

test('offers a newer version and installs it', async ({ phone, page }) => {
  await page.route('https://api.github.com/**', (r) => r.fulfill({ json: { tag_name: 'v99.0.0' } }));
  await phone.tap('Settings');
  await expect(page.getByText('Version 99.0.0 is ready')).toBeVisible();
  await phone.tap('Update');
  expect(await phone.calls('Updater.install')).toEqual([
    { url: 'https://github.com/CianSteenkamp96/jrnl/releases/download/v99.0.0/jrnl.apk' },
  ]);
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
