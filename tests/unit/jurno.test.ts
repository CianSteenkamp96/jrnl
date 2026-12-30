import { expect, test } from 'vitest';
import * as j from '../../src/domain/journal';
import {
  citedIn,
  EVERYTHING,
  gather,
  instructions,
  parseAnswer,
  period,
  scopeOf,
  wordsOf,
} from '../../src/domain/jurno';

const doc = (() => {
  let d = j.addChapter(j.emptyJournal(), { id: 'a', title: 'Garden', color: 'green' }, 1);
  d = j.addChapter(d, { id: 'b', title: 'Work', color: 'blue' }, 1);
  d = j.addChapter(d, { id: 'c', title: 'Old', color: 'red' }, 1);
  d = j.writeEntry(d, 'a', '2026-12-10', 'Planted garlic.', 2);
  d = j.writeEntry(d, 'b', '2026-12-11', 'Long day.', 2);
  d = j.writeEntry(d, 'a', '2026-12-12', 'It rained.', 2);
  d = j.writeEntry(d, 'c', '2026-12-12', 'Thrown away.', 2);
  return j.deleteChapter(d, 'c', 3);
})();
const dates = (scope: Parameters<typeof gather>[1]) => gather(doc, scope).sources.map((s) => s.date);

test('everything means every entry outside the bin, oldest first and numbered', () => {
  expect(gather(doc, EVERYTHING)).toEqual({
    leftOut: 0,
    sources: [
      { n: 1, chapterId: 'a', title: 'Garden', date: '2026-12-10', text: 'Planted garlic.' },
      { n: 2, chapterId: 'b', title: 'Work', date: '2026-12-11', text: 'Long day.' },
      { n: 3, chapterId: 'a', title: 'Garden', date: '2026-12-12', text: 'It rained.' },
    ],
  });
});
test('a chapter, a range of dates, one entry, or a mix', () => {
  expect(dates({ ...EVERYTHING, chapterId: 'a' })).toEqual(['2026-12-10', '2026-12-12']);
  expect(dates({ ...EVERYTHING, from: '2026-12-11' })).toEqual(['2026-12-11', '2026-12-12']);
  expect(dates({ ...EVERYTHING, to: '2026-12-11' })).toEqual(['2026-12-10', '2026-12-11']);
  expect(dates({ ...EVERYTHING, chapterId: 'a', from: '2026-12-12', to: '2026-12-12' })).toEqual([
    '2026-12-12',
  ]);
  expect(dates({ ...EVERYTHING, from: '2026-12-12', to: '2026-12-10' })).toHaveLength(3); // the wrong way round
  expect(dates({ ...EVERYTHING, chapterId: 'c' })).toEqual([]);
});
test('a folder means the chapters that are in it now, and only those', () => {
  let d = j.addFolder(doc, { id: 'f', title: 'Free time' }, 4);
  d = j.fillFolder(d, 'f', ['a'], 5);
  const read = (d: j.Journal, folderId: string) =>
    gather(d, { ...EVERYTHING, folderId }).sources.map((s) => s.date);
  expect(read(d, 'f')).toEqual(['2026-12-10', '2026-12-12']);
  expect(read(j.fillFolder(d, 'f', ['a', 'b'], 6), 'f')).toHaveLength(3);
  expect(gather(d, { ...EVERYTHING, folderId: 'f', from: '2026-12-11' }).sources).toHaveLength(1);
  // Never more than was asked for: a folder that is gone is not "everything".
  expect(read(j.removeFolder(d, 'f', 6), 'f')).toEqual([]);
});
test('Jurno is told which folder a chapter is in, because people ask by that name', () => {
  const d = j.fillFolder(j.addFolder(doc, { id: 'f', title: '2025-2026' }, 4), 'f', ['a'], 5);
  const text = instructions(gather(d, EVERYTHING), '2026-12-26');
  expect(text).toContain('chapter “Garden” in folder “2025-2026”\nPlanted garlic.');
  expect(text).toContain('chapter “Work”\nLong day.');
});
test('"last 7 days" moves along with the days, and chosen dates stay', () => {
  const about = { chapterId: 'a', folderId: null, from: '2026-12-01', to: '2026-12-02' };
  expect(scopeOf({ ...about, when: 'week' }, '2026-12-26').from).toBe('2026-12-20');
  expect(scopeOf({ ...about, when: 'week' }, '2026-12-27').from).toBe('2026-12-21');
  expect(scopeOf({ ...about, when: 'dates' }, '2026-12-27')).toEqual({
    chapterId: 'a',
    folderId: null,
    from: '2026-12-01',
    to: '2026-12-02',
  });
});
test('when it is too much, the newest entries are kept', () => {
  const { sources, leftOut } = gather(doc, EVERYTHING, 20);
  expect(sources.map((s) => [s.n, s.date])).toEqual([
    [1, '2026-12-11'],
    [2, '2026-12-12'],
  ]);
  expect(leftOut).toBe(1);
});
test('one entry that is too long by itself is cut, not dropped', () => {
  const { sources, leftOut } = gather(doc, EVERYTHING, 5);
  expect(sources.map((s) => s.text)).toEqual(['It ra…']);
  expect(leftOut).toBe(2);
});

test('the instructions hold the entries with their numbers, and today', () => {
  const text = instructions(gather(doc, EVERYTHING, 20), '2026-12-26');
  expect(text).toContain('Today is 2026-12-26');
  expect(text).toContain('[#1] 2026-12-11 (Friday), chapter “Work”\nLong day.');
  expect(text).toContain('1 older entry');
  expect(instructions(gather(doc, EVERYTHING), '2026-12-26')).not.toContain('older');
});

const { sources } = gather(doc, EVERYTHING);
test('numbers in an answer become the entries they stand for', () => {
  expect(parseAnswer('You planted garlic [#1]. Then it rained [#2, #3].', sources)).toEqual([
    'You planted garlic ',
    sources[0],
    '. Then it rained ',
    sources[1],
    sources[2],
    '.',
  ]);
});
test('the entries that an answer points to, each once', () =>
  expect(citedIn('Rain [#3]. Garlic [#1]. Rain again [#3]. [#9]', sources).map((s) => s.n)).toEqual([3, 1]));
test('a number that does not exist is left out, and so is Markdown bold', () =>
  expect(parseAnswer('**Rain** [#9] fell.', sources)).toEqual(['Rain ', ' fell.']));
test('half a number at the end of an unfinished answer is not shown', () => {
  for (const end of ['[', '[#', '[#1', '[#1, ', '*'])
    expect(parseAnswer(`Rain ${end}`, sources)).toEqual(['Rain ']);
});
test('an old answer is told again with dates, since numbers may have moved', () =>
  expect(wordsOf('Garlic [#1].', sources)).toBe('Garlic (Garden, 2026-12-10).'));

test.each([
  ['any', null, null],
  ['week', '2026-12-26', '2027-01-01'],
  ['month', '2026-12-03', '2027-01-01'],
  ['year', '2027-01-01', '2027-01-01'],
] as const)('the period %s', (name, from, to) => expect(period(name, '2027-01-01')).toEqual({ from, to }));
