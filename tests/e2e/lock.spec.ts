import { expect, fakeDrive, type Phone, test } from './phone';

async function turnOn(phone: Phone) {
  await phone.newChapter('Garden');
  await phone.write('Secret words');
  await phone.tap('Back');
  await phone.tap('Settings');
  await phone.page.getByRole('switch', { name: /App password/ }).click();
  await phone.field('New password').fill('geheim');
  await phone.field('Same password again').fill('geheim');
  await phone.tap('Turn on');
  await expect(phone.page.getByRole('switch', { name: /App password/ })).toBeChecked();
}

test('after a minute away the app asks for the password, and shows nothing', async ({ phone, page }) => {
  await turnOn(phone);
  expect((await phone.calls('Guard.hide')).at(-1)).toEqual({ on: true });
  await phone.tap('Back');
  await phone.away(30_000);
  await expect(phone.button(/^Garden/)).toBeVisible();
  await phone.away(61_000);
  await expect(phone.field('Password')).toBeVisible();
  expect(await page.content()).not.toContain('Garden');
  await phone.field('Password').fill('wrong');
  await phone.tap('Unlock');
  await expect(page.getByText('That is not the password')).toBeVisible();
  await phone.field('Password').fill('geheim');
  await phone.tap('Unlock');
  await expect(phone.button(/^Garden/)).toBeVisible();
});

test('an entry that was open is saved before locking, and open again after it', async ({ phone, page }) => {
  await turnOn(phone);
  await phone.tap('Back');
  await phone.tap('Write today');
  await phone.field('Entry').pressSequentially('More');
  await phone.away(61_000);
  expect(await page.content()).not.toContain('Secret');
  await phone.field('Password').fill('geheim');
  await phone.tap('Unlock');
  await expect(phone.field('Entry')).toHaveValue('Secret words\n\nMore');
});

test('the back button does not get past the lock', async ({ phone }) => {
  await turnOn(phone);
  await phone.restart();
  await expect(phone.field('Password')).toBeVisible();
  await phone.emit('App', 'backButton');
  await expect(phone.field('Password')).toBeVisible();
  expect(await phone.calls('App.minimizeApp')).toHaveLength(1);
});

test('a fingerprint opens it, unless fingerprints were added to the phone', async ({ phone, page }) => {
  await turnOn(phone);
  await page.getByRole('switch', { name: /Fingerprint/ }).click();
  await expect(page.getByRole('switch', { name: /Fingerprint/ })).toBeChecked();
  expect(await phone.calls('Guard.trust')).toHaveLength(1);
  await phone.away(61_000);
  await expect(phone.heading('Settings')).toBeVisible(); // the stand-in accepts at once

  await phone.android(() => {
    window.android.answers['Guard.check'] = () => {
      throw Object.assign(new Error('changed'), { code: 'CHANGED' });
    };
  });
  await phone.away(61_000);
  await expect(page.getByText('The fingerprints on this phone changed')).toBeVisible();
  await phone.field('Password').fill('geheim');
  await phone.tap('Unlock');
  await expect(phone.heading('Settings')).toBeVisible();
  expect(await phone.calls('Guard.trust')).toHaveLength(2);
});

test('turning it off needs the password', async ({ phone, page }) => {
  await turnOn(phone);
  await page.getByRole('switch', { name: /App password/ }).click();
  await phone.field('Password').fill('geheim');
  await phone.tap('Turn off');
  await expect(page.getByRole('switch', { name: /App password/ })).not.toBeChecked();
  await page.clock.fastForward(2000); // a moment later, in case Android is taking a picture of the app
  await expect.poll(async () => (await phone.calls('Guard.hide')).at(-1)).toEqual({ on: false });
});

test('sharing a note into JRNL does not get past the lock', async ({ phone, page }) => {
  await turnOn(phone);
  await phone.emit('App', 'pause');
  await phone.emit('App', 'appStateChange', { isActive: false });
  await page.clock.fastForward(61_000);
  // Android hands over the note before it says that the app is back, and answers a little later.
  await phone.android(() => {
    let give = (_: unknown) => {};
    const note = new Promise((resolve) => {
      give = resolve;
    });
    let first = true;
    window.android.answers['SharedText.take'] = () => {
      if (!first) return {};
      first = false;
      return note;
    };
    window.android.emit('SharedText', 'shared');
    window.android.emit('App', 'appStateChange', { isActive: true });
    give({ title: 'Garden', text: '2025/01/12 Planted' });
  });
  await expect(phone.field('Password')).toBeVisible();
  await page.waitForTimeout(100);
  await expect(phone.heading('Import')).toHaveCount(0);
  await phone.field('Password').fill('geheim');
  await phone.tap('Unlock');
  await expect(phone.heading('Import')).toBeVisible(); // and the note is not lost
});

test('the app still locks, and keeps every word, when another device deleted the open chapter', async ({
  phone,
  page,
}) => {
  const files = await fakeDrive(page);
  await phone.android(() => {
    window.android.answers['DriveAuth.authorize'] = () => ({ token: 't' });
  });
  await turnOn(phone);
  await phone.tap(/^Sign in with Google/);
  await expect(page.getByText(/Backed up/)).toBeVisible();
  await phone.tap('Back');
  await phone.tap('Write today');
  const data = [...files.values()].find((f) => f.name === 'jrnl-data.json');
  if (!data) throw new Error('There is no data file');
  const there = JSON.parse(data.body);
  for (const c of Object.values<{ deletedAt: number; updatedAt: number }>(there.journal.chapters))
    c.deletedAt = c.updatedAt = Date.parse('2026-12-26T09:30:00Z');
  data.body = JSON.stringify(there);
  await phone.emit('App', 'appStateChange', { isActive: true }); // back up, and take in the deletion
  await page.waitForTimeout(300);
  await phone.field('Entry').pressSequentially('A whole evening');
  await phone.away(61_000);
  await expect(phone.field('Password')).toBeVisible();
  await phone.field('Password').fill('geheim');
  await phone.tap('Unlock');
  await expect(phone.field('Entry')).toHaveValue('Secret words\n\nA whole evening');
  await phone.tap('Done');
  await expect(phone.heading('Garden')).toBeVisible();
});

test('a new password has to be typed twice the same, and not be too short', async ({ phone, page }) => {
  await phone.tap('Settings');
  const app = page.getByRole('switch', { name: /App password/ });
  await app.click();
  await phone.field('New password').fill('geheim');
  await phone.field('Same password again').fill('gehiem');
  await phone.tap('Turn on');
  await expect(page.getByText('These are not the same.')).toBeVisible();
  for (const field of ['New password', 'Same password again']) await phone.field(field).fill('abc');
  await phone.tap('Turn on');
  await expect(page.getByText('Use at least four characters.')).toBeVisible();
  await phone.tap('Cancel');
  await expect(app).not.toBeChecked();
});

test('guessing the password gets slow', async ({ phone, page }) => {
  await turnOn(phone);
  await phone.away(61_000);
  const wait = page.getByText(/Try again in \d+ seconds/);
  for (let tries = 0; tries < 20 && !(await wait.isVisible()); tries++) {
    await phone.field('Password').fill('wrong');
    await phone.tap('Unlock');
    await expect(phone.field('Password')).toHaveValue('');
  }
  await expect(wait).toBeVisible();
  await phone.field('Password').fill('geheim'); // also the right one has to wait
  await phone.tap('Unlock');
  await expect(phone.field('Password')).toHaveValue('');
  await page.clock.fastForward(31_000);
  await phone.field('Password').fill('geheim');
  await phone.tap('Unlock');
  await expect(phone.heading('Settings')).toBeVisible();
});

test('a fingerprint cannot be used when the phone has none, or refuses', async ({ phone, page }) => {
  await turnOn(phone);
  const finger = page.getByRole('switch', { name: /Fingerprint/ });
  await phone.android(() => {
    window.android.answers['Guard.available'] = () => ({ fingerprint: false });
  });
  await finger.click();
  await expect(page.getByRole('status')).toContainText('Add a fingerprint in Android');
  await phone.android(() => {
    window.android.answers['Guard.available'] = () => ({ fingerprint: true });
    window.android.answers['Guard.trust'] = () => {
      throw new Error('Android said no.');
    };
  });
  await finger.click();
  await expect(page.getByRole('status')).toContainText('Android said no.');
  await expect(finger).not.toBeChecked();
});
