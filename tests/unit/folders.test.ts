import { describe, expect, test } from 'vitest';
import { readBackup, writeBackup } from '../../src/domain/backupFile';
import * as j from '../../src/domain/journal';
import { merge, sameJournal } from '../../src/domain/merge';

/** Garden, Running and Work, with Garden and Running in the folder "Free time". */
function start() {
  let doc = j.emptyJournal();
  for (const [i, title] of ['Garden', 'Running', 'Work'].entries())
    doc = j.addChapter(doc, { id: title.toLowerCase(), title, color: 'green' }, 1000 + i);
  doc = j.addFolder(doc, { id: 'f', title: ' Free  time ' }, 2000);
  return j.fillFolder(doc, 'f', ['garden', 'running'], 2000);
}
const titles = (doc: j.Journal, folderId: string | null) => j.chaptersIn(doc, folderId).map((c) => c.title);
const both = (b: j.Journal | null, x: j.Journal, y: j.Journal) => {
  const one = merge(b, x, y);
  expect(merge(b, y, x)).toEqual(one);
  return one;
};
/** The journal as versions before folders kept it. */
const old = (doc: j.Journal) => {
  const { folders: _, ...rest } = doc;
  return rest as j.Journal;
};

describe('folders', () => {
  test('hold chapters, and the others stay outside', () => {
    const doc = start();
    expect(j.folders(doc).map((f) => f.title)).toEqual(['Free time']);
    expect(titles(doc, 'f')).toEqual(['Running', 'Garden']);
    expect(titles(doc, null)).toEqual(['Work']);
  });

  test('are in the order of the alphabet', () => {
    let doc = j.addFolder(start(), { id: 'a', title: 'archive' }, 3000);
    doc = j.addFolder(doc, { id: 'z', title: 'Zoo' }, 3000);
    expect(j.folders(doc).map((f) => f.title)).toEqual(['archive', 'Free time', 'Zoo']);
  });

  test('need a title', () => {
    expect(() => j.addFolder(start(), { id: 'x', title: ' ' }, 1)).toThrow(/title/);
    expect(() => j.editFolder(start(), 'f', { title: ' ' }, 1)).toThrow(/title/);
  });

  test('can be renamed', () => {
    const doc = j.editFolder(start(), 'f', { title: 'Hobbies' }, 3000);
    expect(j.folders(doc)[0]).toMatchObject({ title: 'Hobbies', updatedAt: 3000 });
    expect(j.editFolder(doc, 'f', { title: 'Hobbies' }, 4000)).toBe(doc);
  });

  test('have a colour, which can be changed; grey until one is chosen', () => {
    expect(j.colorOf(j.folderById(start(), 'f') as j.Folder)).toBe('grey');
    const doc = j.editFolder(start(), 'f', { color: 'blue' }, 3000);
    expect(j.folderById(doc, 'f')).toMatchObject({ title: 'Free time', color: 'blue', updatedAt: 3000 });
    expect(j.editFolder(doc, 'f', { color: 'blue' }, 4000)).toBe(doc);
    expect(j.editFolder(start(), 'f', { color: 'grey' }, 4000)).toEqual(start());
    const made = j.addFolder(doc, { id: 'g', title: 'Sport', color: 'red' }, 3000);
    expect(j.folderById(made, 'g')?.color).toBe('red');
  });

  test('keep their colour when a removal is undone', () => {
    const doc = j.editFolder(start(), 'f', { color: 'blue' }, 3000);
    const folder = j.folderById(doc, 'f') as j.Folder;
    expect(j.folderById(j.restoreFolder(j.removeFolder(doc, 'f', 4000), folder, 5000), 'f')?.color).toBe(
      'blue',
    );
  });

  test('filling one takes in what is chosen and lets the rest out', () => {
    const doc = j.fillFolder(start(), 'f', ['running', 'work'], 3000);
    expect(titles(doc, 'f').sort()).toEqual(['Running', 'Work']);
    expect(titles(doc, null)).toEqual(['Garden']);
    expect(j.fillFolder(doc, 'f', ['work', 'running'], 4000)).toBe(doc);
  });

  test('a chapter can be put in or taken out by itself', () => {
    let doc = j.editChapter(start(), 'work', { folderId: 'f' }, 3000);
    expect(titles(doc, null)).toEqual([]);
    doc = j.editChapter(doc, 'garden', { folderId: null }, 3000);
    expect(titles(doc, null)).toEqual(['Garden']);
    doc = j.addChapter(doc, { id: 'n', title: 'New', color: 'red', folderId: 'f' }, 3000);
    expect(titles(doc, 'f')).toContain('New');
  });

  test('removing one keeps its chapters and every word in them, and can be undone', () => {
    const doc = j.writeEntry(start(), 'garden', '2026-12-26', 'Dug.', 2500);
    const folder = j.folders(doc)[0] as j.Folder;
    const without = j.removeFolder(doc, 'f', 3000);
    expect(j.folders(without)).toEqual([]);
    expect(titles(without, null).sort()).toEqual(['Garden', 'Running', 'Work']);
    expect(j.entriesOf(without, 'garden')[0]?.text).toBe('Dug.');
    const back = j.restoreFolder(without, folder, 4000);
    expect(titles(back, 'f').sort()).toEqual(['Garden', 'Running']);
  });

  test('a chapter that comes back from the bin is in its folder again', () => {
    const doc = j.restore(j.deleteChapter(start(), 'garden', 3000), 'garden', 4000);
    expect(titles(doc, 'f')).toContain('Garden');
  });
});

describe('folders on two devices', () => {
  test('a folder made on one and a chapter changed on the other are both kept', () => {
    const b = start();
    const x = j.editChapter(b, 'work', { folderId: 'f' }, 3000);
    const y = j.editChapter(b, 'work', { title: 'Office' }, 4000);
    const merged = both(b, x, y);
    expect(titles(merged, 'f')).toContain('Office');
  });

  test('moving a chapter to another folder, or out of one, reaches the other device', () => {
    const b = j.addFolder(start(), { id: 'g', title: 'Sport' }, 2500);
    const moved = j.editChapter(b, 'running', { folderId: 'g' }, 3000);
    expect(titles(both(b, moved, b), 'g')).toEqual(['Running']);
    const out = j.editChapter(b, 'running', { folderId: null }, 3000);
    expect(titles(both(b, out, b), 'f')).toEqual(['Garden']);
  });

  test('renamed on one and removed on the other: it stays', () => {
    const b = start();
    const merged = both(b, j.editFolder(b, 'f', { title: 'Hobbies' }, 3000), j.removeFolder(b, 'f', 4000));
    expect(j.folders(merged).map((f) => f.title)).toEqual(['Hobbies']);
  });

  test('a name from one and a colour from the other are both kept', () => {
    const b = start();
    const named = j.editFolder(b, 'f', { title: 'Hobbies' }, 3000);
    const blue = j.editFolder(b, 'f', { color: 'blue' }, 4000);
    expect(j.folders(both(b, named, blue))).toMatchObject([{ title: 'Hobbies', color: 'blue' }]);
    const later = j.editFolder(b, 'f', { title: 'Hobbies' }, 5000);
    expect(j.folders(both(b, later, blue))).toMatchObject([{ title: 'Hobbies', color: 'blue' }]);
  });

  test('back to grey on one, renamed on the other', () => {
    const b = j.editFolder(start(), 'f', { color: 'blue' }, 2500);
    const grey = j.editFolder(b, 'f', { color: 'grey' }, 3000);
    const named = j.editFolder(b, 'f', { title: 'Hobbies' }, 4000);
    expect(j.colorOf(j.folders(both(b, grey, named))[0] as j.Folder)).toBe('grey');
  });

  test('a device with a version before folders does not make them disappear', () => {
    const b = start();
    const there = old(j.writeEntry(b, 'work', '2026-12-26', 'Late.', 3000));
    const merged = both(b, b, there);
    expect(titles(merged, 'f').sort()).toEqual(['Garden', 'Running']);
    expect(j.entriesOf(merged, 'work')).toHaveLength(1);
    expect(both(old(b), b, old(b)).folders).toEqual(b.folders);
  });

  test('a journal from before folders is the same as one without any', () => {
    const plain = j.addChapter(j.emptyJournal(), { id: 'a', title: 'A', color: 'red' }, 1);
    expect(sameJournal(plain, old(plain))).toBe(true);
    expect(sameJournal(start(), old(start()))).toBe(false);
  });
});

describe('saving what somebody changed, while the journal changed underneath', () => {
  const running = () => j.chapterById(start(), 'running') as j.Chapter;
  const free = () => j.folderById(start(), 'f') as j.Folder;

  test('only what they touched in a chapter is changed', () => {
    let doc = j.addFolder(start(), { id: 'g', title: 'Sport' }, 3000);
    doc = j.editChapter(doc, 'running', { title: 'Running diary', folderId: 'g' }, 3000);
    doc = j.changeChapter(doc, running(), { title: 'Running', color: 'red', folderId: 'f' }, 4000);
    expect(j.chapterById(doc, 'running')).toMatchObject({
      title: 'Running diary',
      color: 'red',
      folderId: 'g',
    });
  });

  test('a chapter that was deleted meanwhile comes back with the change, and stays away without one', () => {
    const doc = j.deleteChapter(start(), 'running', 3000);
    const { title, color } = running();
    expect(j.changeChapter(doc, running(), { title, color, folderId: 'f' }, 4000)).toBe(doc);
    const back = j.changeChapter(doc, running(), { title: 'Running in spring', color, folderId: 'f' }, 4000);
    expect(titles(back, 'f')).toContain('Running in spring');
  });

  test('another folder is a change too', () => {
    const { title, color } = running();
    const doc = j.changeChapter(start(), running(), { title, color, folderId: null }, 4000);
    expect(titles(doc, 'f')).toEqual(['Garden']);
  });

  test('a name from elsewhere stays when the chapter was deleted after that', () => {
    let doc = j.editChapter(start(), 'running', { title: 'Running diary' }, 3000);
    doc = j.deleteChapter(doc, 'running', 3500);
    doc = j.changeChapter(doc, running(), { title: 'Running', color: 'red', folderId: 'f' }, 4000);
    expect(j.chapterById(doc, 'running')).toMatchObject({ title: 'Running diary', color: 'red' });
  });

  test('chapters that came into a folder meanwhile stay in it', () => {
    let doc = j.editChapter(start(), 'work', { folderId: 'f' }, 3000);
    doc = j.changeFolder(doc, free(), { title: 'Hobbies', color: 'grey', put: [], take: ['garden'] }, 4000);
    expect(j.folderById(doc, 'f')?.title).toBe('Hobbies');
    expect(titles(doc, 'f').sort()).toEqual(['Running', 'Work']);
  });

  test('a name from elsewhere stays when only the chapters were changed', () => {
    let doc = j.editFolder(start(), 'f', { title: 'Hobbies' }, 3000);
    doc = j.changeFolder(doc, free(), { title: 'Free time', color: 'grey', put: ['work'], take: [] }, 4000);
    expect([j.folderById(doc, 'f')?.title, titles(doc, 'f').length]).toEqual(['Hobbies', 3]);
  });

  test('only a new colour changes only the colour, and an old one does not undo it', () => {
    let doc = j.editFolder(start(), 'f', { title: 'Hobbies' }, 3000);
    doc = j.changeFolder(doc, free(), { title: 'Free time', color: 'blue', put: [], take: [] }, 4000);
    expect(j.folderById(doc, 'f')).toMatchObject({ title: 'Hobbies', color: 'blue' });
    doc = j.changeFolder(doc, free(), { title: 'Sport', color: 'grey', put: [], take: [] }, 5000);
    expect(j.folderById(doc, 'f')).toMatchObject({ title: 'Sport', color: 'blue' });
  });

  test('a folder that was removed meanwhile comes back with the change, and stays away without one', () => {
    const doc = j.removeFolder(start(), 'f', 3000);
    expect(j.changeFolder(doc, free(), { title: 'Free time', color: 'grey', put: [], take: [] }, 4000)).toBe(
      doc,
    );
    const back = j.changeFolder(
      doc,
      free(),
      { title: 'Hobbies', color: 'grey', put: ['work'], take: [] },
      4000,
    );
    expect(j.folderById(back, 'f')?.title).toBe('Hobbies');
    expect(titles(back, 'f')).toHaveLength(3);
  });

  test('undoing a removal does not undo a name from elsewhere', () => {
    const doc = j.editFolder(start(), 'f', { title: 'Hobbies' }, 3000);
    expect(j.restoreFolder(doc, free(), 4000)).toBe(doc);
  });
});

test('a device from before folders that renames a chapter leaves it in its folder', () => {
  const b = j.editChapter(start(), 'work', { color: 'red' }, 2500);
  const here = j.editChapter(b, 'work', { folderId: 'f' }, 3000);
  const there = old(j.editChapter(b, 'work', { title: 'Office' }, 4000));
  expect(titles(both(b, here, there), 'f')).toContain('Office');
  expect(titles(both(here, here, there), 'f')).toContain('Office');
  expect(titles(both(null, here, there), 'f')).toContain('Office');
});

describe('folders in a backup', () => {
  test('read back as they were', () => expect(readBackup(writeBackup(start()))).toEqual(start()));
  test('with their colour', () => {
    const doc = j.editFolder(start(), 'f', { color: 'blue' }, 3000);
    expect(readBackup(writeBackup(doc))).toEqual(doc);
  });
  test('are not needed', () => {
    const plain = j.addChapter(j.emptyJournal(), { id: 'a', title: 'A', color: 'red' }, 1);
    expect(readBackup(writeBackup(old(plain)))).toEqual(plain);
  });
  test.each([
    ['a folder without a title', (d: j.Journal) => Object.assign(d.folders.f as object, { title: 5 })],
    [
      'a folder with an unknown colour',
      (d: j.Journal) => Object.assign(d.folders.f as object, { color: 'x' }),
    ],
    ['a folder under another name', (d: j.Journal) => Object.assign(d.folders.f as object, { id: 'g' })],
    [
      'a chapter in something else',
      (d: j.Journal) => Object.assign(d.chapters.work as object, { folderId: 5 }),
    ],
  ])('%s counts as damaged', (_, spoil) => {
    const file = JSON.parse(writeBackup(start()));
    spoil(file.journal);
    expect(() => readBackup(JSON.stringify(file))).toThrow(/damaged/);
  });
});
