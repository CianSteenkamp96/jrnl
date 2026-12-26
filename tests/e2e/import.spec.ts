import { expect, test } from './phone';

const NOTE = 'Packing list\n\n2025/01/12\nLanded late.\n\n20250113 Walked the old town.';

test('a note shared from ColorNote becomes a chapter', async ({ phone, page }) => {
  await phone.android((note) => {
    window.android.answers['SharedText.take'] = () => {
      delete window.android.answers['SharedText.take'];
      return { title: 'Holiday', text: note };
    };
    window.android.emit('SharedText', 'shared');
  }, NOTE);
  await expect(phone.heading('Import')).toBeVisible();
  await expect(phone.field('Chapter title')).toHaveValue('Holiday');
  await expect(page.locator('.block')).toHaveCount(3);
  await expect(phone.button('Import 3 entries')).toBeDisabled(); // one has no date yet
  await page.locator('.block').first().getByLabel('Date').fill('2025-01-11');
  await phone.tap('Import 3 entries');
  await expect(phone.heading('Holiday')).toBeVisible();
  await expect(page.locator('.entry')).toHaveCount(3);
  await expect(page.locator('.entry').first()).toContainText('Saturday, 11 January 2025');
});

test('a pasted note can go into an existing chapter, leaving a part out', async ({ phone, page }) => {
  await phone.newChapter('Trips');
  await phone.tap('Back');
  await phone.tap('Settings');
  await phone.tap(/^Import from ColorNote/);
  await phone.field('Note').fill(NOTE);
  await phone.field('Put it in').selectOption({ label: 'Trips' });
  await page.locator('.block').first().getByRole('button', { name: 'Leave out' }).click();
  await phone.tap('Import 2 entries');
  await expect(phone.heading('Trips')).toBeVisible();
  await expect(page.locator('.entry')).toHaveCount(2);
});

test('text without a date can join the entry above it', async ({ phone, page }) => {
  await phone.tap('Settings');
  await phone.tap(/^Import from ColorNote/);
  await phone.field('Note').fill('2025/01/12\nOne\n20261326\nTwo');
  await phone.field('Chapter title').fill('Trips');
  await page.locator('.block').nth(1).getByRole('button', { name: 'Join to the one above' }).click();
  await phone.tap('Import 1 entry');
  await expect(page.locator('.entry')).toContainText('One\n\n20261326\nTwo', { useInnerText: true });
});

test('a text file can be imported', async ({ phone, page }) => {
  await phone.tap('Settings');
  await phone.tap(/^Import from ColorNote/);
  await phone
    .field('Choose a text file')
    .setInputFiles({ name: 'Garden.txt', mimeType: 'text/plain', buffer: Buffer.from('2025/01/12\nDug') });
  await expect(phone.field('Chapter title')).toHaveValue('Garden');
  await expect(page.locator('.block')).toHaveCount(1);
});
