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
  await phone.tap('Chapter options');
  await phone.field('Title').fill('Yard');
  await page.getByRole('radio', { name: 'Pink' }).click();
  await phone.tap('Save');
  await expect(phone.heading('Yard')).toBeVisible();
  await phone.tap('Chapter options');
  await expect(page.getByRole('radio', { name: 'Pink' })).toBeChecked();
  await page.getByRole('dialog').getByRole('button', { name: 'Delete chapter' }).click();
  await expect(page.getByText('Start with a chapter')).toBeVisible();
  await phone.tap('Undo');
  await expect(phone.button(/^Yard/)).toBeVisible();
});

test('the bin at the top of a chapter deletes the whole chapter, after a question', async ({
  phone,
  page,
}) => {
  await phone.newChapter('Garden');
  await phone.write('Dug.');
  await phone.tap('Delete chapter');
  await expect(page.getByRole('dialog')).toContainText('“Garden” and its entry go to the bin');
  await phone.tap('Cancel');
  await expect(phone.button(/Dug\./)).toBeVisible();

  await phone.tap('Delete chapter');
  await phone.tap('Delete');
  await expect(page.getByText('Start with a chapter')).toBeVisible();
  await phone.tap('Settings');
  await phone.tap(/^Bin/);
  await phone.tap('Put back');
  await phone.tap('Back');
  await phone.tap('Back');
  await phone.tap(/^Garden/);
  await expect(phone.button(/Dug\./)).toBeVisible();
});

test('holding an entry offers to delete it, and tapping still opens it', async ({ phone, page }) => {
  await phone.newChapter('Garden');
  await phone.write('Dug.');
  await phone.hold(/Dug\./);
  await expect(page.getByRole('dialog')).toContainText('Today, 26 December');
  await phone.tap('Cancel');
  await phone.tap(/Dug\./);
  await expect(phone.field('Entry')).toHaveValue('Dug.');
  await phone.tap('Done');

  await phone.hold(/Dug\./);
  await phone.tap('Delete');
  await expect(page.locator('.entry')).toHaveCount(0);
  await expect(phone.heading('Garden')).toBeVisible();
  await phone.tap('Undo');
  await expect(phone.button(/Dug\./)).toBeVisible();
});

test('holding a chapter on the first screen offers its name, colour and deleting', async ({
  phone,
  page,
}) => {
  await phone.newChapter('Garden');
  await phone.tap('Back');
  await phone.hold(/^Garden/);
  await expect(phone.field('Title')).toHaveValue('Garden');
  await phone.tap('Delete chapter');
  await expect(page.getByText('Start with a chapter')).toBeVisible();
  expect(await phone.calls('App.minimizeApp')).toHaveLength(0);
  await phone.tap('Undo');
  await expect(phone.button(/^Garden/)).toBeVisible();
});

test('a message waits behind a sheet, and keeps its time', async ({ phone, page }) => {
  await phone.newChapter('Garden');
  await phone.write('Dug.');
  await phone.tap(/Dug\./);
  await phone.field('Date').fill('2026-12-20');
  await phone.tap('Done');
  await phone.write('Planted.');
  await phone.hold(/Dug\./);
  await phone.tap('Delete');
  await phone.hold(/Planted\./);
  // Nothing lies over the words of the sheet.
  await page.getByText('This entry goes to the bin.').click({ trial: true, timeout: 1000 });
  await page.clock.fastForward(20_000);
  await phone.tap('Cancel');
  await phone.tap('Undo');
  await expect(phone.button(/Dug\./)).toBeVisible();

  await phone.hold(/Dug\./);
  await phone.tap('Delete');
  await phone.hold(/Planted\./);
  await phone.tap('Cancel');
  await expect(phone.button('Undo')).toBeVisible();
  await page.clock.fastForward(5000);
  await phone.tap('Back'); // going to another screen gives it no extra time
  await page.clock.fastForward(4000);
  await expect(phone.button('Undo')).toHaveCount(0);
});

// With a clock of our own the sheet came up first, and then Android's long press selected text in it.
test('the phone decides when holding is long enough', async ({ phone, page }) => {
  await phone.newChapter('Garden');
  await phone.write('Dug.');
  for (const name of [/Dug\./, /^Garden/]) {
    await phone.button(name).hover();
    await page.mouse.down();
    await page.clock.fastForward(5000);
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await page.mouse.move(0, 0);
    await page.mouse.up();
    await phone.hold(name);
    await expect(page.getByRole('dialog')).toBeVisible();
    expect(await page.evaluate(() => `${getSelection()}`)).toBe('');
    await phone.emit('App', 'backButton'); // closes the sheet
    if (name.test('Dug.')) await phone.tap('Back');
  }
});

test('only what is being written can be selected, so that holding never selects a title', async ({
  phone,
  page,
}) => {
  const selectAll = async () => {
    await page.keyboard.press('Control+a');
    return page.evaluate(() => `${getSelection()}`.trim());
  };
  await phone.newChapter('Garden');
  await phone.write('Dug.');
  expect(await selectAll()).toBe('');
  await phone.hold(/Dug\./);
  expect(await selectAll()).toBe('');
  await phone.tap('Cancel');
  await phone.tap(/Dug\./);
  expect(await selectAll()).toBe('Dug.');
  await phone.tap('Done');
  await phone.tap('Back');
  expect(await selectAll()).toBe('');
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
  await phone.tap('Chapter options');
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

test('emptying the bin asks first, and is for good', async ({ phone, page }) => {
  await phone.newChapter('Garden');
  await phone.write('Dug.');
  await phone.tap(/Dug\./);
  await phone.tap('Delete entry');
  await phone.write('Planted.');
  await phone.tap('Back');
  await phone.tap('Settings');
  await phone.tap(/^Bin.*1 thing/);
  await phone.tap('Empty the bin');
  await phone.tap('Cancel');
  await expect(page.getByText('Dug.')).toBeVisible();
  await phone.tap('Empty the bin');
  await page.getByRole('dialog').getByRole('button', { name: 'Empty the bin' }).click();
  await expect(page.getByText('The bin is empty')).toBeVisible();
  await phone.restart();
  await phone.tap('Settings');
  await expect(phone.button(/^Bin.*Empty/)).toBeVisible();
  await phone.tap('Back');
  await phone.tap(/^Garden/);
  await expect(page.locator('.entry')).toHaveText(/Planted\./); // and nothing else is gone
});

test('search finds a chapter by its title, and says when there is nothing', async ({ phone, page }) => {
  await phone.newChapter('Garden');
  await phone.tap('Back');
  await phone.tap('Search');
  await phone.field('Search all chapters').fill('kettle');
  await expect(page.getByText('Nothing found.')).toBeVisible();
  await phone.field('Search all chapters').fill('gard');
  await expect(page.getByText('Nothing found.')).toHaveCount(0);
  await phone.tap('Garden');
  await expect(phone.heading('Garden')).toBeVisible();
});

test('a full phone is mentioned, and the words are saved as soon as there is room', async ({
  phone,
  page,
}) => {
  await phone.newChapter('Garden');
  await phone.tap('Write today');
  await phone.android(() => {
    const { put } = IDBObjectStore.prototype;
    IDBObjectStore.prototype.put = () => {
      throw new DOMException('Full', 'QuotaExceededError');
    };
    window.android.answers['Filesystem.writeFile'] = () => {
      throw new Error('ENOSPC');
    };
    window.addEventListener('room', () => {
      IDBObjectStore.prototype.put = put;
      window.android.answers['Filesystem.writeFile'] = () => ({ uri: '' });
    });
  });
  await phone.field('Entry').pressSequentially('Dug the path');
  await page.clock.runFor(1000);
  await expect(page.getByRole('status')).toContainText('could not be saved');
  await expect(phone.field('Entry')).toHaveValue('Dug the path');
  await phone.android(() => window.dispatchEvent(new Event('room')));
  await phone.field('Entry').pressSequentially(' again');
  await phone.tap('Done');
  await phone.restart();
  await phone.tap(/^Garden/);
  await expect(phone.button(/Dug the path again/)).toBeVisible();
});

test('a journal that cannot be opened is left alone, and the app says so', async ({ phone, page }) => {
  await phone.newChapter('Garden');
  await phone.write('Dug.');
  await page.addInitScript(() => {
    if (sessionStorage.getItem('well')) return;
    sessionStorage.setItem('well', 'yes'); // only broken once
    indexedDB.open = () => {
      throw new Error('broken');
    };
  });
  await phone.restart();
  await expect(page.getByText(/could not open your journal. Nothing was changed. \(broken\)/)).toBeVisible();
  await page.reload();
  await phone.tap(/^Garden/);
  await expect(phone.button(/Dug\./)).toBeVisible();
});
