import { expect, test } from 'vitest';
import { JournalStore } from '../../src/app/journalStore';
import * as j from '../../src/domain/journal';
import { FakeClock, MemoryStorage } from './fakes';

const open = (storage = new MemoryStorage(), clock = new FakeClock()) => JournalStore.open(storage, clock);
const add = (id: string) => (doc: j.Journal, now: number) =>
  j.addChapter(doc, { id, title: id, color: 'red' }, now);

test('what was changed is there after a restart', async () => {
  const storage = new MemoryStorage();
  await (await open(storage)).change(add('a'));
  expect(j.chapters((await open(storage)).journal).map((c) => c.id)).toEqual(['a']);
});

test('listeners hear about real changes only', async () => {
  const store = await open();
  let heard = 0;
  store.subscribe(() => heard++);
  await store.change(add('a'));
  await store.change((doc) => doc);
  expect(heard).toBe(1);
});

test('quick changes are saved in order, the last one wins', async () => {
  const storage = new MemoryStorage();
  const store = await open(storage);
  await Promise.all([store.change(add('a')), store.change(add('b')), store.change(add('c'))]);
  expect(j.chapters((await open(storage)).journal)).toHaveLength(3);
});

test('a failed save is reported, the words stay in memory, and the next save has them all', async () => {
  const storage = new MemoryStorage();
  const store = await open(storage);
  storage.fail = true;
  await expect(store.change(add('a'))).rejects.toThrow('disk is full');
  expect(j.chapters(store.journal)).toHaveLength(1);
  storage.fail = false;
  await store.change(add('b'));
  expect(j.chapters((await open(storage)).journal)).toHaveLength(2);
});

test('opening removes what has been in the bin for too long', async () => {
  const storage = new MemoryStorage();
  const clock = new FakeClock();
  const store = await open(storage, clock);
  await store.change(add('a'));
  await store.change((doc, now) => j.deleteChapter(doc, 'a', now));
  clock.tick(31 * 86_400_000);
  expect(j.binned((await open(storage, clock)).journal)).toEqual([]);
});

test('words written while a sync was busy are kept', async () => {
  const store = await open();
  await store.change(add('a'));
  const sent = store.journal;
  const fromDrive = add('b')(sent, 5);
  await store.change((doc, now) => j.writeEntry(doc, 'a', '2026-12-26', 'Meanwhile', now));
  await store.adopt(sent, fromDrive);
  expect(j.chapters(store.journal)).toHaveLength(2);
  expect(j.entriesOf(store.journal, 'a')[0]?.text).toBe('Meanwhile');
  expect(store.base).toEqual(fromDrive);
});

test('a change that is not possible rejects, and changes nothing', async () => {
  const store = await open();
  const before = store.journal;
  await expect(
    store.change((doc, now) => j.writeEntry(doc, 'nope', '2026-12-26', 'x', now)),
  ).rejects.toThrow();
  expect(store.journal).toBe(before);
});

test('a journal that was saved before there were folders opens as it was', async () => {
  const storage = new MemoryStorage();
  const doc = j.writeEntry(
    j.addChapter(j.emptyJournal(), { id: 'c', title: 'Garden', color: 'green' }, 1),
    'c',
    '2026-12-26',
    'Dug.',
    2,
  );
  const { folders: _, ...old } = doc;
  await storage.set('journal', { journal: old, base: old });
  const store = await JournalStore.open(storage, new FakeClock());
  expect(store.journal).toEqual(doc);
  await store.change((d, now) => j.addFolder(d, { id: 'f', title: 'Free time' }, now));
  expect(j.folders(store.journal)).toHaveLength(1);
});

test('what Drive had in common is still known after a restart, so a deletion stays one', async () => {
  const storage = new MemoryStorage();
  const store = await open(storage);
  await store.change(add('a'));
  await store.adopt(store.journal, store.journal);
  expect((await open(storage)).base).toEqual(store.journal);
});
