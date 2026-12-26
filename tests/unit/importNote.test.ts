import { describe, expect, test } from 'vitest';
import { chapterText } from '../../src/domain/chapterText';
import { addNote, parseNote, splitTitle } from '../../src/domain/importNote';
import * as j from '../../src/domain/journal';

const parse = (t: string) => parseNote(t, '2026-12-26').map((b) => [b.date, b.text, b.problem]);

describe('reading a note from ColorNote', () => {
  test('both date styles, on a line of their own or followed by text', () => {
    expect(
      parse('2025/01/12\nLanded late.\n\n20250113 Walked the old town.\nSlept well.\n\n2025/1/4: Tea'),
    ).toEqual([
      ['2025-01-12', 'Landed late.', null],
      ['2025-01-13', 'Walked the old town.\nSlept well.', null],
      ['2025-01-04', 'Tea', null],
    ]);
  });

  test.each([
    '2025-01-12',
    '2025.01.12',
    '  2025/01/12  ',
    '2025/01/12 -',
    '20250112:',
    '- 2025/01/12',
    '[2025/01/12]',
  ])('the heading %j is a date', (line) =>
    expect(parse(`${line}\nText`)).toEqual([['2025-01-12', 'Text', null]]),
  );

  test('numbers and dates inside the text are left alone', () => {
    const text = '2025/01/12\nCall 20250113999\nWe met on 2024/05/06 in town\n12345678 steps';
    expect(parse(text)).toEqual([
      ['2025-01-12', 'Call 20250113999\nWe met on 2024/05/06 in town\n12345678 steps', null],
    ]);
  });

  test('text before the first date is flagged, never guessed', () => {
    expect(parse('Packing list\n2025/01/12\nText')).toEqual([
      [null, 'Packing list', 'no-date'],
      ['2025-01-12', 'Text', null],
    ]);
  });

  test('an impossible date is flagged and its line stays readable', () => {
    expect(parse('2025/01/12\nA\n20261326\nB')).toEqual([
      ['2025-01-12', 'A', null],
      [null, '20261326\nB', 'bad-date'],
    ]);
  });

  test('a date in the future is kept but flagged', () => {
    expect(parse('2027/01/12\nA')).toEqual([['2027-01-12', 'A', 'future']]);
  });

  test('a date that appears twice becomes one entry, in the original order', () => {
    expect(parse('2025/01/12\nA\n2025/01/13\nB\n20250112\nC')).toEqual([
      ['2025-01-12', 'A\n\nC', null],
      ['2025-01-13', 'B', null],
    ]);
  });

  test('dates without text, Windows line ends and blank notes', () => {
    expect(parse('2025/01/12\r\n\r\n2025/01/13\r\nB\r\n')).toEqual([['2025-01-13', 'B', null]]);
    expect(parse('  \n')).toEqual([]);
  });

  test('a title on the first line is split off, unless it is a date', () => {
    expect(splitTitle('Holiday\n\n2025/01/12\nText')).toEqual({ title: 'Holiday', text: '2025/01/12\nText' });
    expect(splitTitle('2025/01/12\nText')).toEqual({ title: '', text: '2025/01/12\nText' });
    expect(splitTitle('Just a thought\nwithout dates')).toEqual({
      title: '',
      text: 'Just a thought\nwithout dates',
    });
  });
});

describe('adding a note to the journal', () => {
  const doc = j.addChapter(j.emptyJournal(), { id: 'c', title: 'Holiday', color: 'blue' }, 1);
  const blocks = [
    { date: '2025-01-12', text: 'A' },
    { date: '2025-01-13', text: 'B' },
  ];

  test('every block becomes an entry', () => {
    expect(j.entriesOf(addNote(doc, 'c', blocks, 2), 'c').map((e) => e.text)).toEqual(['A', 'B']);
  });

  test('importing the same note twice adds nothing', () => {
    const once = addNote(doc, 'c', blocks, 2);
    expect(addNote(once, 'c', blocks, 3)).toBe(once);
  });

  test('new text on an existing day joins it', () => {
    const once = addNote(doc, 'c', blocks, 2);
    const more = addNote(once, 'c', [{ date: '2025-01-12', text: 'More' }], 3);
    expect(j.entriesOf(more, 'c')[0]?.text).toBe('A\n\nMore');
  });

  test('what JRNL writes as text can be imported again', () => {
    const full = addNote(
      doc,
      'c',
      [
        { date: '2025-01-12', text: 'A\n\nsecond' },
        { date: '2025-01-13', text: 'B' },
      ],
      2,
    );
    const { title, text } = splitTitle(chapterText(full, 'c'));
    expect(title).toBe('Holiday');
    const again = addNote(
      doc,
      'c',
      parseNote(text, '2026-12-26').map((b) => ({ date: b.date as string, text: b.text })),
      2,
    );
    expect(j.entriesOf(again, 'c')).toEqual(j.entriesOf(full, 'c'));
  });
});

test('words that are only part of a sentence somewhere in the entry are still added', () => {
  let doc = j.addChapter(j.emptyJournal(), { id: 'c', title: 'C', color: 'red' }, 1);
  doc = j.writeEntry(doc, 'c', '2025-01-12', 'Slept badly. Not a good day.', 1);
  const added = addNote(doc, 'c', [{ date: '2025-01-12', text: 'good day' }], 2);
  expect(j.entriesOf(added, 'c')[0]?.text).toBe('Slept badly. Not a good day.\n\ngood day');
});
