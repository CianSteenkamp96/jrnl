import { expect, test } from 'vitest';
import { readBackup, writeBackup } from '../../src/domain/backupFile';
import * as j from '../../src/domain/journal';

const doc = j.writeEntry(
  j.addChapter(j.emptyJournal(), { id: 'c', title: 'T', color: 'blue' }, 1),
  'c',
  '2026-12-26',
  'Hi',
  2,
);

test('a backup reads back as the same journal', () => expect(readBackup(writeBackup(doc))).toEqual(doc));

test.each(['', 'nonsense', '{}', '[]', 'null', '{"app":"other","version":1}', '{"app":"jrnl","version":1}'])(
  'refuses %j',
  (text) => expect(() => readBackup(text)).toThrow(/not a JRNL backup/),
);
test('says so when the backup is from a newer version', () =>
  expect(() => readBackup(JSON.stringify({ app: 'jrnl', version: 2, journal: doc }))).toThrow(
    /newer version/,
  ));
test('refuses a backup with a broken entry rather than losing it silently', () => {
  const broken = JSON.parse(writeBackup(doc));
  broken.journal.entries['c/2026-12-26'].text = 5;
  expect(() => readBackup(JSON.stringify(broken))).toThrow(/damaged/);
});
test('an entry whose chapter is missing counts as damaged', () => {
  const broken = JSON.parse(writeBackup(doc));
  broken.journal.chapters = {};
  expect(() => readBackup(JSON.stringify(broken))).toThrow(/damaged/);
});
