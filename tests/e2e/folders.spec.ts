import { expect, fakeDrive, type Phone, test } from './phone';

/** Garden and Running, on the first screen. */
async function two(phone: Phone) {
  for (const title of ['Garden', 'Running']) {
    await phone.newChapter(title);
    await phone.tap('Back');
  }
}
const check = (phone: Phone, title: string) => phone.page.getByRole('checkbox', { name: title }).click();

test('a folder holds the chapters that are chosen for it', async ({ phone, page }) => {
  await two(phone);
  await phone.tap('New folder');
  await phone.field('Name').fill('Free time');
  await check(phone, 'Garden');
  await phone.tap('Create');
  await expect(phone.heading('Free time')).toBeVisible();
  await expect(phone.button(/^Garden/)).toBeVisible();
  await phone.tap('Back');
  await expect(phone.button(/^Free time.*1 chapter/)).toBeVisible();
  await expect(phone.button(/^Garden/)).toHaveCount(0);
  await expect(phone.button(/^Running/)).toBeVisible();
  await phone.restart();
  await phone.tap(/^Free time/);
  await phone.tap(/^Garden/);
  await phone.write('Dug.');
  await phone.tap('Back');
  await expect(phone.heading('Free time')).toBeVisible();
  await phone.tap('Back');
  await expect(page.locator('.chapter')).toHaveCount(2);
});

test('a chapter chooses its folder, also a new one', async ({ phone }) => {
  await two(phone);
  await phone.tap(/^Garden/);
  await phone.tap('Chapter options');
  await phone.field('Folder').selectOption('New folder…');
  await phone.field('Name of the folder').fill('Outside');
  await phone.tap('Save');
  await phone.tap('Back');
  await phone.hold(/^Running/);
  await phone.field('Folder').selectOption('Outside');
  await phone.tap('Save');
  await expect(phone.button(/^Outside.*2 chapters/)).toBeVisible();
  await phone.tap(/^Outside/);
  await phone.hold(/^Garden/);
  await expect(phone.field('Folder').locator('option:checked')).toHaveText('Outside');
  await phone.field('Folder').selectOption('No folder');
  await phone.tap('Save');
  await expect(phone.button(/^Garden/)).toHaveCount(0);
  await phone.tap('Back');
  await expect(phone.button(/^Garden/)).toBeVisible();
});

test('a new chapter in a folder starts there', async ({ phone }) => {
  await two(phone);
  await phone.tap('New folder');
  await phone.field('Name').fill('Free time');
  await phone.tap('Create');
  await phone.newChapter('Chess');
  await phone.tap('Back');
  await expect(phone.heading('Free time')).toBeVisible();
  await expect(phone.button(/^Chess/)).toBeVisible();
});

test('a folder can be renamed, and removed without its chapters', async ({ phone, page }) => {
  await two(phone);
  await phone.tap('New folder');
  await phone.field('Name').fill('Free time');
  await check(phone, 'Garden');
  await phone.tap('Create');
  await phone.tap('Folder options');
  await phone.field('Name').fill('Hobbies');
  await check(phone, 'Running');
  await phone.tap('Save');
  await expect(phone.heading('Hobbies')).toBeVisible();
  await expect(page.locator('.chapter')).toHaveCount(2);
  await phone.tap('Folder options');
  await phone.tap('Remove folder');
  await expect(phone.button(/^Garden/)).toBeVisible();
  await expect(phone.button(/^Running/)).toBeVisible();
  await phone.tap('Undo');
  await expect(phone.button(/^Hobbies.*2 chapters/)).toBeVisible();
  await phone.hold(/^Hobbies/);
  await expect(phone.field('Name')).toHaveValue('Hobbies');
});

test('a folder has a colour, which can be changed', async ({ phone, page }) => {
  await two(phone);
  await phone.tap('New folder');
  await expect(page.getByRole('radio', { name: 'Grey' })).toBeChecked();
  await phone.field('Name').fill('Free time');
  await page.getByRole('radio', { name: 'Blue' }).click();
  await phone.tap('Create');
  await phone.tap('Back');
  await expect(phone.button(/^Free time/)).toHaveClass(/c-blue/);
  await phone.hold(/^Free time/);
  await expect(page.getByRole('radio', { name: 'Blue' })).toBeChecked();
  await page.getByRole('radio', { name: 'Red' }).click();
  await phone.tap('Save');
  await expect(phone.button(/^Free time/)).toHaveClass(/c-red/);
  await phone.restart();
  await expect(phone.button(/^Free time/)).toHaveClass(/c-red/);
});

test('a sync while the options are open takes nothing away from what is typed', async ({ phone, page }) => {
  const files = await fakeDrive(page);
  await phone.android(() => {
    window.android.answers['DriveAuth.authorize'] = () => ({ token: 't' });
  });
  await two(phone);
  await phone.tap('Settings');
  await phone.tap(/^Sign in with Google/);
  await expect(page.getByText(/Backed up/)).toBeVisible();
  await phone.tap('Back');
  await phone.hold(/^Running/);
  await phone.field('Title').fill('Running in spring');
  await phone.field('Folder').selectOption('New folder…');
  await phone.field('Name of the folder').fill('Sport');

  const data = [...files.values()].find((f) => f.name === 'jrnl-data.json') as { body: string };
  const there = JSON.parse(data.body);
  for (const c of Object.values<{ title: string }>(there.journal.chapters))
    if (c.title === 'Running')
      Object.assign(c, {
        deletedAt: Date.parse('2026-12-26T12:00Z'),
        updatedAt: Date.parse('2026-12-26T12:00Z'),
      });
  data.body = JSON.stringify(there);
  await phone.android(() => window.dispatchEvent(new Event('online')));
  await expect(page.locator('.chapter')).toHaveCount(1); // the deletion came in, behind the sheet
  await phone.tap('Save');
  await phone.tap(/^Sport.*1 chapter/);
  await expect(phone.button(/^Running in spring/)).toBeVisible();
});

test('on a small screen with the keyboard open, the buttons and the field in use are in sight', async ({
  phone,
  page,
}) => {
  await page.setViewportSize({ width: 360, height: 320 });
  await phone.tap('New chapter');
  await expect(phone.button('Create')).toBeInViewport({ ratio: 1 });
  await phone.field('Title').fill('Garden');
  await phone.field('Folder').selectOption('New folder…');
  const name = phone.field('Name of the folder');
  await expect(name).toBeFocused();
  await name.click({ trial: true }); // nothing lies over it
  await expect(name).toBeInViewport({ ratio: 1 });
});
