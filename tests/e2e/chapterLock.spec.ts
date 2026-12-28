import { expect, fakeDrive, type Phone, test } from './phone';

const PASSWORD = 'geheim';
const chapterSwitch = (phone: Phone) => phone.page.getByRole('switch', { name: /Lock this chapter/ });

/** Lock the chapter whose options can be opened now; `first` also sets the password. */
async function lock(phone: Phone, { first = true } = {}) {
  await phone.tap('Chapter options');
  await chapterSwitch(phone).click();
  await phone.tap('Save');
  if (!first) return;
  await phone.field('New password').fill(PASSWORD);
  await phone.field('Same password again').fill(PASSWORD);
  await phone.tap('Turn on');
  await expect(phone.field('New password')).toHaveCount(0);
}
async function unlock(phone: Phone) {
  await phone.field('Password').fill(PASSWORD);
  await phone.tap('Unlock');
}
/** Private is locked and has "Secret words", Garden is not; on the first screen. */
async function start(phone: Phone) {
  await phone.newChapter('Garden');
  await phone.write('Dug the secret path.');
  await phone.tap('Back');
  await phone.page.clock.fastForward(1000);
  await phone.newChapter('Private');
  await phone.write('Secret words');
  await lock(phone);
  await expect(phone.button(/Secret words/)).toBeVisible(); // still open for who locked it
  await phone.tap('Back');
}

test('a locked chapter asks for the password each time, and the others do not', async ({ phone, page }) => {
  await start(phone);
  await phone.tap(/^Garden/);
  await expect(phone.button(/Dug/)).toBeVisible();
  await phone.tap('Back');
  for (const _ of [1, 2]) {
    await phone.tap(/^Private/);
    await expect(phone.field('Password')).toBeVisible();
    expect(await page.content()).not.toContain('Secret words');
    await phone.field('Password').fill('wrong');
    await phone.tap('Unlock');
    await expect(page.getByText('That is not the password')).toBeVisible();
    await unlock(phone);
    await expect(phone.button(/Secret words/)).toBeVisible();
    await phone.tap(/Secret words/); // an entry and back: no second time
    await phone.tap('Done');
    await expect(phone.button(/Secret words/)).toBeVisible();
    await phone.tap('Back');
  }
});

test('the lock is still there after a restart, and Back leaves it', async ({ phone }) => {
  await start(phone);
  await phone.restart();
  await expect(phone.heading('JRNL')).toBeVisible(); // the app itself is not locked
  await phone.tap(/^Private/);
  await phone.emit('App', 'backButton');
  await expect(phone.heading('JRNL')).toBeVisible();
});

test('writing today from the first screen asks too', async ({ phone, page }) => {
  await start(phone);
  await phone.tap('Write today'); // Private was used last
  await expect(phone.field('Password')).toBeVisible();
  expect(await page.content()).not.toContain('Secret words');
  await unlock(phone);
  await expect(phone.field('Entry')).toHaveValue(/Secret words/);
});

test('after a minute away it closes again, and what was being written is there', async ({ phone, page }) => {
  await start(phone);
  await phone.tap('Write today');
  await unlock(phone);
  await phone.field('Entry').pressSequentially('More');
  await phone.away(30_000);
  await expect(phone.field('Entry')).toBeVisible();
  await phone.away(61_000);
  await expect(phone.field('Password')).toBeVisible();
  expect(await page.content()).not.toContain('Secret words');
  await unlock(phone);
  await expect(phone.field('Entry')).toHaveValue('Secret words\n\nMore');
});

test('search does not look into it', async ({ phone, page }) => {
  await start(phone);
  await phone.tap('Search');
  await phone.field('Search all chapters').fill('secret');
  await expect(phone.button(/Dug the/)).toBeVisible();
  await expect(page.locator('.entry')).toHaveCount(1);
  await expect(page.getByText('Locked chapters are not searched')).toBeVisible();
});

test('the bin and its emptying keep the secret', async ({ phone, page }) => {
  await start(phone);
  await phone.tap(/^Private/);
  await unlock(phone);
  await phone.tap(/Secret words/);
  await phone.tap('Delete entry');
  await phone.tap('Back');
  await phone.tap('Settings');
  await phone.tap(/^Bin/);
  await expect(page.getByText(/^Private/)).toBeVisible();
  expect(await page.content()).not.toContain('Secret words');
  await phone.tap('Empty the bin');
  await expect(phone.field('Password')).toBeVisible();
  await phone.tap('Cancel');
  await phone.tap('Put back');
  await phone.tap('Back');
  await phone.tap('Back');
  await phone.tap(/^Private/);
  await unlock(phone);
  await expect(phone.button(/Secret words/)).toBeVisible();
});

test('changing or deleting it from the list needs the password', async ({ phone, page }) => {
  await start(phone);
  await phone.hold(/^Private/);
  await expect(phone.field('Title')).toHaveCount(0);
  await phone.field('Password').fill(PASSWORD);
  await phone.tap('Continue');
  await expect(phone.field('Title')).toHaveValue('Private');
  await expect(chapterSwitch(phone)).toBeChecked();
  await chapterSwitch(phone).click();
  await phone.tap('Save');
  await phone.tap(/^Private/);
  await expect(phone.button(/Secret words/)).toBeVisible();
  await phone.tap('Back');
  await phone.tap('Settings'); // that was the last lock, so there is no password any more
  await expect(page.getByRole('switch', { name: /Fingerprint/ })).toHaveCount(0);
});

test('an export and a Google account need the password, or they would be a way around it', async ({
  phone,
}) => {
  await start(phone);
  await phone.tap('Settings');
  await phone.tap(/^Export/);
  await expect(phone.field('Password')).toBeVisible();
  expect(await phone.calls('Filesystem.writeFile')).not.toContainEqual(
    expect.objectContaining({ path: expect.stringContaining('jrnl-') }),
  );
  await phone.tap('Cancel');
  await phone.tap(/^Sign in with Google/);
  await expect(phone.field('Password')).toBeVisible();
  expect(await phone.calls('DriveAuth.authorize')).toHaveLength(0);
});

test('the app and a chapter share one password, and each can be on or off', async ({ phone, page }) => {
  await start(phone);
  await phone.tap('Settings');
  const app = page.getByRole('switch', { name: /App password/ });
  await expect(app).not.toBeChecked();
  await app.click();
  await expect(app).toBeChecked(); // no new password
  await phone.restart();
  await expect(phone.heading('JRNL')).toBeVisible();
  await expect(phone.button(/^Garden/)).toHaveCount(0);
  await unlock(phone);
  await phone.tap(/^Private/);
  await unlock(phone);
  await expect(phone.button(/Secret words/)).toBeVisible();
  await phone.away(61_000);
  await unlock(phone); // once, not twice
  await expect(phone.button(/Secret words/)).toBeVisible();
  await phone.tap('Back');
  await phone.tap('Settings');
  await app.click();
  await phone.field('Password').fill(PASSWORD);
  await phone.tap('Turn off');
  await expect(app).not.toBeChecked();
  await phone.restart();
  await phone.tap(/^Private/);
  await expect(phone.field('Password')).toBeVisible();
});

test('a second chapter uses the same password without asking for a new one', async ({ phone }) => {
  await start(phone);
  await phone.tap(/^Garden/);
  await lock(phone, { first: false });
  await phone.tap('Back');
  await phone.tap(/^Garden/);
  await unlock(phone);
  await expect(phone.button(/Dug/)).toBeVisible();
});

test('a fingerprint opens it, and switching that on needs the password', async ({ phone, page }) => {
  await start(phone);
  await phone.tap('Settings');
  await page.getByRole('switch', { name: /Fingerprint/ }).click();
  await phone.field('Password').fill(PASSWORD);
  await phone.tap('Continue');
  await expect(page.getByRole('switch', { name: /Fingerprint/ })).toBeChecked();
  await phone.tap('Back');
  await phone.tap(/^Private/); // the stand-in accepts at once
  await expect(phone.button(/Secret words/)).toBeVisible();
  await phone.tap('Back');
  await phone.tap('Write today'); // two screens deep, one question
  await expect(phone.field('Entry')).toHaveValue(/Secret words/);
  expect(await phone.calls('Guard.check')).toHaveLength(2);
});

test('the list of recent apps does not show an open one', async ({ phone, page }) => {
  await start(phone);
  const hidden = async () => (await phone.calls('Guard.hide')).at(-1)?.on;
  await page.clock.fastForward(2000);
  await expect.poll(hidden).toBe(false);
  await phone.tap(/^Private/);
  await unlock(phone);
  await expect.poll(hidden).toBe(true);
  await phone.tap('Back');
  await page.clock.fastForward(2000);
  await expect.poll(hidden).toBe(false);
  const told = (await phone.calls('Guard.hide')).length;
  await phone.tap(/^Garden/);
  await phone.write('More.');
  await page.clock.fastForward(5000);
  expect(await phone.calls('Guard.hide')).toHaveLength(told); // Android hears it only when it changes
});

test('a sync does not disturb who is typing the password', async ({ phone, page }) => {
  await fakeDrive(page);
  await phone.android(() => {
    window.android.answers['DriveAuth.authorize'] = () => ({ token: 't' });
  });
  await phone.tap('Settings');
  await phone.tap(/^Sign in with Google/);
  await expect(page.getByText(/Backed up/)).toBeVisible();
  await phone.tap('Back');
  await start(phone);
  await phone.tap(/^Private/);
  await phone.field('Password').fill('gehe');
  const asked = page.waitForResponse(/drive\/v3\/files/);
  await phone.android(() => window.dispatchEvent(new Event('online')));
  await asked;
  await page.waitForTimeout(200);
  await expect(phone.field('Password')).toHaveValue('gehe');
});

for (const how of ['turning on the app password', 'both locks on'])
  test(`${how} does not open a way around a locked chapter`, async ({ phone, page }) => {
    await start(phone);
    await phone.tap('Settings');
    const app = page.getByRole('switch', { name: /App password/ });
    await app.click();
    await expect(app).toBeChecked();
    if (how === 'both locks on') {
      await phone.restart();
      await unlock(phone);
      await phone.tap('Settings');
    }
    for (const way of [/^Export/, /^Sign in with Google/]) {
      await phone.tap(way);
      await expect(phone.field('Password')).toBeVisible();
      await phone.tap('Cancel');
    }
    await page.getByRole('switch', { name: /Fingerprint/ }).click();
    await expect(phone.field('Password')).toBeVisible();
    await phone.tap('Cancel');
    await expect(page.getByRole('switch', { name: /Fingerprint/ })).not.toBeChecked();
    await phone.field('Lock after').selectOption('After five minutes away');
    await expect(phone.field('Password')).toBeVisible();
    await phone.tap('Cancel');
    await expect(phone.field('Lock after')).toHaveValue('60000');
    expect(await phone.calls('DriveAuth.authorize')).toHaveLength(0);
  });

test('options that were opened with the password close after a while away', async ({ phone }) => {
  await start(phone);
  await phone.hold(/^Private/);
  await phone.field('Password').fill(PASSWORD);
  await phone.tap('Continue');
  await phone.away(30_000);
  await expect(phone.field('Title')).toBeVisible();
  await phone.away(61_000);
  await expect(phone.field('Title')).toHaveCount(0);
  await phone.tap('New chapter'); // this needed no password, so it stays
  await phone.field('Title').fill('Half a name');
  await phone.away(61_000);
  await expect(phone.field('Title')).toHaveValue('Half a name');
});

test('a password that turns out right after leaving does not disturb what came next', async ({ phone }) => {
  await start(phone);
  await phone.tap(/^Private/);
  await phone.android(() => {
    const real = crypto.subtle.deriveBits.bind(crypto.subtle);
    const slow = async (...args: Parameters<typeof real>) => {
      const bits = await real(...args);
      await new Promise<void>((done) => window.addEventListener('go', () => done(), { once: true }));
      return bits;
    };
    crypto.subtle.deriveBits = slow as typeof real;
  });
  await unlock(phone);
  await phone.tap('Back');
  await phone.tap('New chapter');
  await phone.field('Title').fill('Next');
  await phone.android(() => window.dispatchEvent(new Event('go')));
  await phone.page.waitForTimeout(200);
  await expect(phone.field('Title')).toHaveValue('Next');
});

test('words written while another device emptied the chapter come back behind the lock', async ({
  phone,
  page,
}) => {
  const files = await fakeDrive(page);
  await phone.android(() => {
    window.android.answers['DriveAuth.authorize'] = () => ({ token: 't' });
  });
  await phone.tap('Settings');
  await phone.tap(/^Sign in with Google/);
  await expect(page.getByText(/Backed up/)).toBeVisible();
  await phone.tap('Back');
  await start(phone);
  await phone.emit('App', 'appStateChange', { isActive: true });
  const data = () => [...files.values()].find((f) => f.name === 'jrnl-data.json') as { body: string };
  await expect.poll(() => data().body).toContain('Secret words');
  await phone.tap(/^Private/);
  await unlock(phone);
  await phone.tap(/Secret words/);

  const there = JSON.parse(data().body);
  const later = Date.parse('2026-12-26T12:00:00Z');
  const [id] = Object.entries<{ title: string }>(there.journal.chapters).find(
    ([, c]) => c.title === 'Private',
  ) as [string, unknown];
  Object.assign(there.journal.chapters[id], { title: '', gone: true, deletedAt: later, updatedAt: later });
  for (const e of Object.values<{ chapterId: string }>(there.journal.entries))
    if (e.chapterId === id) Object.assign(e, { text: '', gone: true, updatedAt: later });
  data().body = JSON.stringify(there);
  await phone.emit('App', 'appStateChange', { isActive: true });
  await page.waitForTimeout(400);
  await phone.field('Entry').pressSequentially(' and more');
  await phone.tap('Done');
  await phone.tap('Back');
  await phone.tap(/^Private/);
  await expect(phone.field('Password')).toBeVisible();
  await unlock(phone);
  await expect(phone.button(/and more/)).toBeVisible();
});
