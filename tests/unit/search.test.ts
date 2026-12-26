import { expect, test } from 'vitest';
import * as j from '../../src/domain/journal';
import { search } from '../../src/domain/search';

const doc = (() => {
  let d = j.addChapter(j.emptyJournal(), { id: 'a', title: 'House', color: 'blue' }, 1);
  d = j.addChapter(d, { id: 'b', title: 'Kettle notes', color: 'red' }, 1);
  d = j.writeEntry(
    d,
    'a',
    '2026-12-12',
    `${'word '.repeat(30)}I found the kettle in a box. ${'more '.repeat(40)}`,
    2,
  );
  d = j.writeEntry(d, 'a', '2026-12-13', 'Môre is nog ’n dag', 2);
  d = j.writeEntry(d, 'b', '2026-12-14', 'KETTLE!', 2);
  return j.deleteEntry(j.writeEntry(d, 'b', '2026-12-15', 'kettle gone', 2), 'b', '2026-12-15', 'x', 3);
})();

test('finds words in every chapter, newest first, but not in the bin', () => {
  const { entries } = search(doc, 'kettle');
  expect(entries.map((h) => [h.chapterId, h.date, h.match])).toEqual([
    ['b', '2026-12-14', 'KETTLE'],
    ['a', '2026-12-12', 'kettle'],
  ]);
});
test('shows a short piece around the word', () => {
  const hit = search(doc, 'kettle').entries[1];
  expect(hit?.before).toMatch(/^….*found the $/);
  expect((hit?.before.length ?? 0) + (hit?.after.length ?? 0)).toBeLessThan(180);
  expect(hit?.after).toMatch(/^ in a box\..*…$/);
});
test('accents do not matter, and the original spelling is shown', () => {
  expect(search(doc, 'more is').entries[0]?.match).toBe('Môre is');
});
test('chapter titles are found too', () =>
  expect(search(doc, 'kettle').chapters.map((c) => c.id)).toEqual(['b']));
test('nothing to look for finds nothing', () =>
  expect(search(doc, '  ')).toEqual({ chapters: [], entries: [] }));
