import { describe, expect, test } from 'vitest';
import * as j from '../../src/domain/journal';

const DAY = 86_400_000;
const start = () => j.addChapter(j.emptyJournal(), { id: 'garden', title: ' Garden ', color: 'green' }, 1000);
const texts = (doc: j.Journal, chapter = 'garden') => j.entriesOf(doc, chapter).map((e) => [e.date, e.text]);

describe('chapters', () => {
  test('a new chapter is empty and has a trimmed title', () => {
    const doc = start();
    expect(j.chapters(doc).map((c) => [c.title, c.color])).toEqual([['Garden', 'green']]);
    expect(texts(doc)).toEqual([]);
  });

  test('the title and colour can change afterwards', () => {
    const doc = j.editChapter(start(), 'garden', { title: 'Yard', color: 'blue' }, 2000);
    expect(j.chapters(doc)[0]).toMatchObject({ title: 'Yard', color: 'blue' });
  });

  test('a blank title is refused', () => {
    expect(() => j.addChapter(j.emptyJournal(), { id: 'x', title: '  ', color: 'red' }, 1)).toThrow();
    expect(() => j.editChapter(start(), 'garden', { title: '' }, 1)).toThrow();
  });

  test('the chapter written in most recently comes first', () => {
    let doc = j.addChapter(start(), { id: 'run', title: 'Running', color: 'red' }, 2000);
    expect(j.chapters(doc).map((c) => c.id)).toEqual(['run', 'garden']);
    doc = j.writeEntry(doc, 'garden', '2026-01-01', 'Dug.', 3000);
    expect(j.chapters(doc).map((c) => c.id)).toEqual(['garden', 'run']);
    // Also when that was not its last day.
    doc = j.writeEntry(doc, 'run', '2025-06-01', 'Ran.', 5000);
    doc = j.writeEntry(doc, 'run', '2025-05-01', 'Walked.', 2500);
    doc = j.writeEntry(doc, 'garden', '2026-01-02', 'Planted.', 4000);
    expect(j.chapters(doc).map((c) => c.id)).toEqual(['run', 'garden']);
  });
});

describe('entries', () => {
  test('there is one entry per chapter per day, and later additions join it', () => {
    let doc = j.addToEntry(start(), 'garden', '2026-12-26', 'Morning.', 2000);
    doc = j.addToEntry(doc, 'garden', '2026-12-26', ' Evening. \n', 3000);
    expect(texts(doc)).toEqual([['2026-12-26', 'Morning.\n\nEvening.']]);
  });

  test('two chapters each have their own entry on the same day', () => {
    let doc = j.addChapter(start(), { id: 'run', title: 'Running', color: 'red' }, 2000);
    doc = j.writeEntry(doc, 'garden', '2026-12-26', 'Dug.', 3000);
    doc = j.writeEntry(doc, 'run', '2026-12-26', 'Ran.', 3000);
    expect([texts(doc), texts(doc, 'run')]).toEqual([[['2026-12-26', 'Dug.']], [['2026-12-26', 'Ran.']]]);
  });

  test('a past entry can be changed, and entries read from old to new', () => {
    let doc = j.writeEntry(start(), 'garden', '2026-12-26', 'New', 2000);
    doc = j.writeEntry(doc, 'garden', '2025-01-12', 'Old', 3000);
    doc = j.writeEntry(doc, 'garden', '2025-01-12', 'Old, corrected\n\n', 4000);
    expect(texts(doc)).toEqual([
      ['2025-01-12', 'Old, corrected'],
      ['2026-12-26', 'New'],
    ]);
  });

  test('blank text never makes or wipes an entry', () => {
    const doc = j.writeEntry(start(), 'garden', '2026-12-26', 'Kept', 2000);
    expect(j.writeEntry(doc, 'garden', '2026-12-26', ' \n', 3000)).toBe(doc);
    expect(j.addToEntry(doc, 'garden', '2026-12-26', '', 3000)).toBe(doc);
    expect(texts(j.writeEntry(start(), 'garden', '2026-12-25', '  ', 3000))).toEqual([]);
  });

  test('saving the same text again changes nothing', () => {
    const doc = j.writeEntry(start(), 'garden', '2026-12-26', 'Same', 2000);
    expect(j.writeEntry(doc, 'garden', '2026-12-26', 'Same', 9000)).toBe(doc);
  });

  test('an impossible date or unknown chapter is refused', () => {
    expect(() => j.writeEntry(start(), 'garden', '2026-02-30', 'x', 1)).toThrow();
    expect(() => j.writeEntry(start(), 'nope', '2026-02-03', 'x', 1)).toThrow();
  });

  test('moving an entry to a free day', () => {
    let doc = j.writeEntry(start(), 'garden', '2026-12-26', 'Text', 2000);
    doc = j.moveEntry(doc, 'garden', '2026-12-26', '2026-12-24', 3000);
    expect(texts(doc)).toEqual([['2026-12-24', 'Text']]);
  });

  test('moving an entry to a day that has one joins them, that day first', () => {
    let doc = j.writeEntry(start(), 'garden', '2026-12-24', 'First', 2000);
    doc = j.writeEntry(doc, 'garden', '2026-12-26', 'Second', 2000);
    doc = j.moveEntry(doc, 'garden', '2026-12-26', '2026-12-24', 3000);
    expect(texts(doc)).toEqual([['2026-12-24', 'First\n\nSecond']]);
  });

  test('a clock that was set back never makes a change look older than the last one', () => {
    let doc = j.writeEntry(start(), 'garden', '2026-12-26', 'One', 9000);
    doc = j.writeEntry(doc, 'garden', '2026-12-26', 'Two', 5000);
    expect(j.entriesOf(doc, 'garden')[0]?.updatedAt).toBeGreaterThan(9000);
  });
});

describe('the bin', () => {
  const written = () => j.writeEntry(start(), 'garden', '2026-12-26', 'Text', 2000);

  test('a deleted entry leaves its chapter and can be put back', () => {
    let doc = j.deleteEntry(written(), 'garden', '2026-12-26', 'b1', 3000);
    expect(texts(doc)).toEqual([]);
    expect(j.binned(doc)).toMatchObject([
      { kind: 'entry', id: 'b1', title: 'Garden', date: '2026-12-26', text: 'Text' },
    ]);
    doc = j.restore(doc, 'b1', 4000);
    expect(texts(doc)).toEqual([['2026-12-26', 'Text']]);
    expect(j.binned(doc)).toEqual([]);
  });

  test('putting back an entry joins what was written that day in the meantime', () => {
    let doc = j.deleteEntry(written(), 'garden', '2026-12-26', 'b1', 3000);
    doc = j.writeEntry(doc, 'garden', '2026-12-26', 'Later', 4000);
    expect(texts(j.restore(doc, 'b1', 5000))).toEqual([['2026-12-26', 'Later\n\nText']]);
  });

  test('a deleted chapter comes back with its entries', () => {
    let doc = j.deleteChapter(written(), 'garden', 3000);
    expect(j.chapters(doc)).toEqual([]);
    expect(j.binned(doc)).toMatchObject([{ kind: 'chapter', id: 'garden', title: 'Garden', entries: 1 }]);
    doc = j.restore(doc, 'garden', 4000);
    expect(texts(doc)).toEqual([['2026-12-26', 'Text']]);
  });

  test('putting back an entry of a deleted chapter brings the chapter back too', () => {
    let doc = j.deleteEntry(written(), 'garden', '2026-12-26', 'b1', 3000);
    doc = j.deleteChapter(doc, 'garden', 3500);
    doc = j.restore(doc, 'b1', 4000);
    expect(j.chapters(doc)).toHaveLength(1);
    expect(texts(doc)).toEqual([['2026-12-26', 'Text']]);
  });

  test('after 30 days the words are really gone, not just hidden', () => {
    let doc = j.writeEntry(written(), 'garden', '2026-12-25', 'SECRET', 2000);
    doc = j.deleteEntry(doc, 'garden', '2026-12-25', 'b1', 3000);
    doc = j.addChapter(doc, { id: 'run', title: 'HIDDEN', color: 'red' }, 3000);
    doc = j.writeEntry(doc, 'run', '2026-12-25', 'PRIVATE', 3000);
    doc = j.deleteChapter(doc, 'run', 3000);
    expect(j.purgeBin(doc, 3000 + 29 * DAY)).toBe(doc);
    const later = j.purgeBin(doc, 3001 + 30 * DAY);
    expect(j.binned(later)).toEqual([]);
    expect(JSON.stringify(later)).not.toMatch(/SECRET|PRIVATE|HIDDEN/);
    expect(texts(later)).toEqual([['2026-12-26', 'Text']]);
  });

  test('the bin can be emptied at once', () => {
    const doc = j.deleteEntry(written(), 'garden', '2026-12-26', 'b1', 3000);
    expect(JSON.stringify(j.purgeBin(doc, 3000, 0))).not.toContain('Text');
  });
});

test('deleting a chapter counts as later than anything written in it, whatever the clocks say', () => {
  const written = j.writeEntry(start(), 'garden', '2026-12-26', 'From a phone that is ahead', 9000);
  expect(j.deleteChapter(written, 'garden', 5000).chapters.garden?.deletedAt).toBeGreaterThanOrEqual(9000);
});

describe('a journal without closed chapters', () => {
  test('has nothing of them, also not in the bin', () => {
    let doc = j.addChapter(start(), { id: 'b', title: 'Private', color: 'red' }, 1000);
    doc = j.writeEntry(doc, 'b', '2026-12-25', 'Secret', 1000);
    doc = j.deleteEntry(j.writeEntry(doc, 'b', '2026-12-26', 'Hush', 1000), 'b', '2026-12-26', 'x', 1100);
    const shown = j.without(doc, (id) => id === 'b');
    expect(j.chapters(shown).map((c) => c.id)).toEqual(['garden']);
    expect(JSON.stringify(shown)).not.toMatch(/Private|Secret|Hush/);
    expect(j.without(doc, () => false)).toBe(doc);
  });
});

test('what is gone for good cannot be put back, and that breaks nothing', () => {
  let doc = j.writeEntry(start(), 'garden', '2026-12-26', 'Dug.', 2000);
  doc = j.deleteEntry(doc, 'garden', '2026-12-26', 'b', 3000);
  const emptied = j.purgeBin(doc, 4000, 0);
  expect(j.restore(emptied, 'b', 5000)).toBe(emptied);
  const without = j.purgeBin(j.deleteChapter(doc, 'garden', 4000), 5000, 0);
  expect(j.restore(without, 'garden', 6000)).toBe(without);
  expect(j.restore(without, 'b', 6000)).toBe(without);
  expect(j.restore(doc, 'never there', 6000)).toBe(doc);
});
