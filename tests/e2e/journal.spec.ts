import { expect, test } from './phone';

test('the first chapter and the first words', async ({ phone, page }) => {
  await expect(page.getByText('Start with a chapter')).toBeVisible();
  await expect(phone.button('Write today')).toHaveCount(0);
  await phone.newChapter('Garden', 'Green');
  await phone.write('Dug up the <b>old</b> path.');
  await expect(phone.button(/Today, 26 December.*Dug up the <b>old<\/b> path\./)).toBeVisible();
  await phone.restart();
  await expect(phone.button(/Garden.*Today/)).toBeVisible();
});

test('writing again on the same day joins the same entry', async ({ phone, page }) => {
  await phone.newChapter('Garden');
  await phone.write('Morning.');
  await phone.write('Evening.');
  await expect(page.locator('.entry')).toHaveCount(1);
  await expect(page.locator('.entry')).toContainText('Morning.\n\nEvening.', { useInnerText: true });
});

test('write today, from home, goes to the chapter used last', async ({ phone, page }) => {
  await phone.newChapter('Garden');
  await phone.tap('Back');
  await page.clock.fastForward(1000);
  await phone.newChapter('Running');
  await phone.tap('Back');
  await page.clock.fastForward(1000);
  await phone.tap(/^Garden/);
  await phone.write('Dug.');
  await phone.tap('Back');
  await expect(page.locator('.chapter').first()).toContainText('Garden');
  await phone.tap('Write today');
  await expect(phone.heading('Garden')).toBeVisible();
});

test('a past entry can be changed and given another date', async ({ phone, page }) => {
  await phone.newChapter('Garden');
  await phone.write('Dug.');
  await phone.tap(/Dug\./);
  await phone.field('Entry').fill('Dug, and planted.');
  await phone.field('Date').fill('2026-12-20');
  await phone.tap('Done');
  await expect(phone.button(/Sunday, 20 December 2026.*Dug, and planted\./)).toBeVisible();
  await expect(page.locator('.entry')).toHaveCount(1);
});

test('words are saved while typing, without tapping Done', async ({ phone, page }) => {
  await phone.newChapter('Garden');
  await phone.tap('Write today');
  await phone.field('Entry').pressSequentially('Half a thought');
  await page.clock.fastForward(1000);
  await phone.restart();
  await phone.tap(/^Garden/);
  await expect(phone.button(/Half a thought/)).toBeVisible();
});

test('leaving the app saves at once', async ({ phone }) => {
  await phone.newChapter('Garden');
  await phone.tap('Write today');
  await phone.field('Entry').pressSequentially('Quick');
  await phone.emit('App', 'pause');
  await phone.restart();
  await phone.tap(/^Garden/);
  await expect(phone.button(/Quick/)).toBeVisible();
});

test('a deleted entry can be undone, or put back from the bin', async ({ phone, page }) => {
  await phone.newChapter('Garden');
  await phone.write('Dug.');
  await phone.tap(/Dug\./);
  await phone.tap('Delete entry');
  await expect(page.locator('.entry')).toHaveCount(0);
  await phone.tap('Undo');
  await expect(phone.button(/Dug\./)).toBeVisible();

  await phone.tap(/Dug\./);
  await phone.tap('Delete entry');
  await phone.tap('Back');
  await phone.tap('Settings');
  await phone.tap(/^Bin/);
  await expect(page.getByText('Dug.')).toBeVisible();
  await phone.tap('Put back');
  await expect(page.getByText('The bin is empty')).toBeVisible();
});

test('a chapter can be renamed, recoloured and deleted', async ({ phone, page }) => {
  await phone.newChapter('Garden', 'Green');
  await phone.write('Dug.');
  await phone.tap('Name and colour');
  await phone.field('Title').fill('Yard');
  await page.getByRole('radio', { name: 'Pink' }).click();
  await phone.tap('Save');
  await expect(phone.heading('Yard')).toBeVisible();
  await phone.tap('Name and colour');
  await expect(page.getByRole('radio', { name: 'Pink' })).toBeChecked();
  await phone.tap('Delete chapter');
  await expect(page.getByText('Start with a chapter')).toBeVisible();
  await phone.tap('Undo');
  await expect(phone.button(/^Yard/)).toBeVisible();
});

test('search finds words in all chapters and opens the entry', async ({ phone, page }) => {
  await phone.newChapter('House');
  await phone.write('Found the kettle.');
  await phone.tap('Back');
  await phone.tap('Search');
  await phone.field('Search all chapters').fill('KETTLE');
  await expect(page.locator('mark')).toHaveText('kettle');
  await phone.tap(/Found the kettle/);
  await expect(phone.field('Entry')).toHaveValue('Found the kettle.');
  await phone.emit('App', 'backButton');
  await expect(phone.field('Search all chapters')).toHaveValue('KETTLE');
});

test('the back button of the phone goes back, and leaves the app from home', async ({ phone }) => {
  await phone.newChapter('Garden');
  await phone.tap('Name and colour');
  await phone.emit('App', 'backButton'); // closes the sheet
  await expect(phone.field('Title')).toHaveCount(0);
  await phone.emit('App', 'backButton');
  await expect(phone.heading('JRNL')).toBeVisible();
  await phone.emit('App', 'backButton');
  expect(await phone.calls('App.minimizeApp')).toHaveLength(1);
});

test('the journal comes back when Android cleared the storage of the web view', async ({ phone, page }) => {
  await phone.newChapter('Garden');
  await phone.write('Dug.');
  await phone.away(1000);
  const copy = async () => {
    const files = await phone.calls('Filesystem.writeFile');
    return files.filter((f) => f.path === 'copy-journal.json').at(-1)?.data;
  };
  await expect.poll(copy).toContain('Dug.');
  const journal = await copy();
  await page.addInitScript((data) => {
    window.android.answers['Filesystem.readFile'] = ({ path }: { path: string }) => {
      if (path !== 'copy-journal.json') throw new Error('There is no such file');
      return { data };
    };
    indexedDB.deleteDatabase('jrnl');
  }, journal);
  await phone.restart();
  await phone.tap(/^Garden/);
  await expect(page.getByText('Dug.')).toBeVisible();
});
