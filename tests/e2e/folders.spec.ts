import { expect, type Phone, test } from './phone';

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
