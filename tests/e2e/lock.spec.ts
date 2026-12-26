import { expect, type Phone, test } from './phone';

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

test('the back button does not get past the lock', async ({ phone, page }) => {
  await turnOn(phone);
  await page.reload();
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
  expect((await phone.calls('Guard.hide')).at(-1)).toEqual({ on: false });
});
