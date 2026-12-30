import { describe, expect, test } from 'vitest';
import * as j from '../../src/domain/journal';
import { merge, mergeText } from '../../src/domain/merge';

const D = '2026-12-26';
const base = () => {
  const doc = j.addChapter(j.emptyJournal(), { id: 'c', title: 'Garden', color: 'green' }, 1000);
  return j.writeEntry(doc, 'c', D, 'Start.', 1000);
};
const text = (doc: j.Journal, date = D) => j.entriesOf(doc, 'c').find((e) => e.date === date)?.text;
/** Whatever side a device is on, both must end up with the same journal. */
const both = (b: j.Journal | null, x: j.Journal, y: j.Journal) => {
  const one = merge(b, x, y);
  expect(merge(b, y, x)).toEqual(one);
  return one;
};

describe('merging two devices', () => {
  test('a change on one side wins over no change on the other', () => {
    const changed = j.writeEntry(base(), 'c', D, 'Rewritten.', 2000);
    expect(text(both(base(), changed, base()))).toBe('Rewritten.');
  });

  test('entries written on each device are all kept', () => {
    const a = j.writeEntry(base(), 'c', '2026-12-24', 'A', 2000);
    const b = j.writeEntry(base(), 'c', '2026-12-25', 'B', 2500);
    expect(j.entriesOf(both(base(), a, b), 'c').map((e) => e.text)).toEqual(['A', 'B', 'Start.']);
  });

  test('additions to the same day on both devices are both kept, oldest first', () => {
    const a = j.addToEntry(base(), 'c', D, 'From A.', 2000);
    const b = j.addToEntry(base(), 'c', D, 'From B.', 3000);
    expect(text(both(base(), a, b))).toBe('Start.\n\nFrom A.\n\nFrom B.');
  });

  test('two rewrites of the same entry are both kept, and marked', () => {
    const a = j.writeEntry(base(), 'c', D, 'Version A.', 2000);
    const b = j.writeEntry(base(), 'c', D, 'Version B.', 3000);
    const merged = text(both(base(), a, b)) ?? '';
    expect(merged).toContain('Version A.');
    expect(merged).toContain('Version B.');
    expect(merged).toMatch(/another device/i);
  });

  test('a day first written on two devices keeps both texts', () => {
    const empty = j.addChapter(j.emptyJournal(), { id: 'c', title: 'Garden', color: 'green' }, 1000);
    const merged = both(
      empty,
      j.writeEntry(empty, 'c', D, 'A', 2000),
      j.writeEntry(empty, 'c', D, 'B', 3000),
    );
    expect(text(merged)).toBe('A\n\nB');
  });

  test('an edit is stronger than a delete', () => {
    const deleted = j.deleteEntry(base(), 'c', D, 'b1', 3000);
    const edited = j.writeEntry(base(), 'c', D, 'Edited.', 2000);
    expect(text(both(base(), deleted, edited))).toBe('Edited.');
  });

  test('a delete reaches the other device', () => {
    const merged = both(base(), j.deleteEntry(base(), 'c', D, 'b1', 3000), base());
    expect(text(merged)).toBeUndefined();
    expect(j.binned(merged)).toHaveLength(1);
  });

  test('a new title and a new colour from different devices are both kept', () => {
    const a = j.editChapter(base(), 'c', { title: 'Yard' }, 2000);
    const b = j.editChapter(base(), 'c', { color: 'blue' }, 3000);
    expect(j.chapters(both(base(), a, b))[0]).toMatchObject({ title: 'Yard', color: 'blue' });
  });

  test('a chapter renamed twice takes the newest name', () => {
    const a = j.editChapter(base(), 'c', { title: 'Old' }, 2000);
    const b = j.editChapter(base(), 'c', { title: 'New' }, 3000);
    expect(j.chapters(both(base(), a, b))[0]?.title).toBe('New');
  });

  test('without a shared past (a new phone) nothing is lost', () => {
    const phone = j.writeEntry(
      j.addChapter(j.emptyJournal(), { id: 'n', title: 'New', color: 'red' }, 5000),
      'n',
      D,
      'Phone',
      5000,
    );
    const merged = both(null, phone, base());
    expect(j.chapters(merged)).toHaveLength(2);
    expect(text(merged)).toBe('Start.');
  });

  test('a Drive copy that went back in time does not undo what this device already sent', () => {
    // Another device overwrote our upload: the remote is older than what we last synced.
    const synced = j.writeEntry(
      j.addToEntry(base(), 'c', D, 'Mine.', 2000),
      'c',
      '2026-12-27',
      'Next day',
      2000,
    );
    const merged = merge(synced, synced, base());
    expect(text(merged)).toBe('Start.\n\nMine.');
    expect(text(merged, '2026-12-27')).toBe('Next day');
  });

  test('changes at the very same moment end up the same on both devices', () => {
    const merged = both(
      base(),
      j.editChapter(base(), 'c', { title: 'Yard' }, 2000),
      j.editChapter(base(), 'c', { title: 'Allotment' }, 2000),
    );
    expect(['Yard', 'Allotment']).toContain(j.chapters(merged)[0]?.title);
    const day = text(
      both(base(), j.addToEntry(base(), 'c', D, 'A.', 2000), j.addToEntry(base(), 'c', D, 'B.', 2000)),
    );
    expect(day).toMatch(/^Start\.\n\n(A\.\n\nB\.|B\.\n\nA\.)$/);
  });

  test('merging again changes nothing', () => {
    const a = j.addToEntry(base(), 'c', D, 'From A.', 2000);
    const b = j.addToEntry(base(), 'c', D, 'From B.', 3000);
    const once = merge(base(), a, b);
    expect(merge(b, b, once)).toEqual(once);
    expect(merge(once, once, once)).toEqual(once);
  });
});

test.each([
  ['', 'a', 'a', 'a'],
  ['x', 'x y', 'x y z', 'x y z'],
  ['One.', 'One.\n\nA', 'One.\n\nB', 'One.\n\nA\n\nB'],
])('mergeText(%j, %j, %j)', (b, older, newer, expected) => expect(mergeText(b, older, newer)).toBe(expected));

describe('writing in a chapter that another device deleted', () => {
  const written = j.writeEntry(base(), 'c', '2026-12-27', 'New words', 9000);
  test('brings the chapter back from the bin', () => {
    const merged = both(base(), j.deleteChapter(base(), 'c', 3000), written);
    expect(j.chapters(merged).map((c) => c.title)).toEqual(['Garden']);
    expect(text(merged, '2026-12-27')).toBe('New words');
  });
  test('and even after the bin was emptied', () => {
    const purged = j.purgeBin(j.deleteChapter(base(), 'c', 3000), 4000, 0);
    const merged = both(base(), purged, written);
    expect(j.chapters(merged).map((c) => c.title)).toEqual(['Garden']);
    expect(text(merged, '2026-12-27')).toBe('New words');
  });
});

describe('a chapter that one device removed for good while another had put it back', () => {
  const deleted = j.deleteChapter(base(), 'c', 3000);
  const purged = j.purgeBin(deleted, 4000, 0);
  test('keeps its entries', () => {
    const merged = both(deleted, purged, j.restore(deleted, 'c', 3500));
    expect(j.chapters(merged)).toHaveLength(1);
    expect(text(merged)).toBe('Start.');
    expect(merge(merged, merged, merged)).toEqual(merged);
  });
  test('keeps its entries when somebody wrote in it as well', () => {
    const merged = both(base(), purged, j.writeEntry(base(), 'c', '2026-12-27', 'New', 9000));
    expect(j.entriesOf(merged, 'c').map((e) => e.text)).toEqual(['Start.', 'New']);
  });
  test('keeps what was in the bin from it', () => {
    const binned = j.deleteEntry(
      j.writeEntry(base(), 'c', '2026-12-27', 'Binned', 2000),
      'c',
      '2026-12-27',
      'b',
      2500,
    );
    const gone = j.deleteChapter(binned, 'c', 3000);
    const merged = both(gone, j.purgeBin(gone, 4000, 0), j.restore(gone, 'c', 3500));
    expect(j.binned(merged)).toMatchObject([{ text: 'Binned' }]);
  });
});

describe('a Drive copy written by a device that had missed the last one', () => {
  const fromA = j.addToEntry(base(), 'c', D, 'From A.', 6000);
  test('its words are kept', () => {
    const merged = text(merge(fromA, fromA, j.addToEntry(base(), 'c', D, 'From B.', 2000))) ?? '';
    expect(merged).toContain('From A.');
    expect(merged).toContain('From B.');
  });
  test('but an entry that is in the bin here stays there', () => {
    const removed = j.deleteEntry(base(), 'c', D, 'b', 6000);
    expect(text(merge(removed, removed, base()))).toBeUndefined();
  });
  test.each([
    ['of another day', 'c', '2026-12-27'],
    ['in another chapter', 'other', D],
  ])('the same words in the bin, %s, are no reason to drop them', (_, chapter, date) => {
    let here = j.addChapter(base(), { id: 'other', title: 'Other', color: 'red' }, 1500);
    here = j.writeEntry(here, chapter, date, 'From B.', 2000);
    here = j.deleteEntry(here, chapter, date, 'b', 3000);
    here = j.writeEntry(here, 'c', D, 'From A.', 6000);
    const there = j.writeEntry(base(), 'c', D, 'From B.', 2000);
    expect(text(both(here, here, there))).toContain('From B.');
  });
});

describe('a sentence that went on while another device added something', () => {
  test('stays in one piece', () => {
    expect(mergeText('I am hap', 'I am hap\n\nElsewhere', 'I am happy today')).toBe(
      'I am happy today\n\nElsewhere',
    );
    expect(mergeText('I am hap', 'I am happy today', 'I am hap\n\nElsewhere')).toBe(
      'I am happy today\n\nElsewhere',
    );
  });
  test('and when it went on differently on both, both are kept whole', () => {
    const merged = mergeText('I am hap', 'I am happy', 'I am hapless');
    expect(merged).toContain('I am happy');
    expect(merged).toContain('I am hapless');
  });
});
