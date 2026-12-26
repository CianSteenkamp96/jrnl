import { beforeEach, describe, expect, test } from 'vitest';
import { EntryDraft } from '../../src/app/entryDraft';
import { JournalStore } from '../../src/app/journalStore';
import * as j from '../../src/domain/journal';
import { FakeClock, MemoryStorage } from './fakes';

const D = '2026-12-26';
let store: JournalStore;
const text = (date = D) => j.entryOn(store.journal, 'c', date)?.text;
const draft = (add = false, date = D) => new EntryDraft(store, { chapterId: 'c', date, add }, () => 'bin1');
beforeEach(async () => {
  store = await JournalStore.open(new MemoryStorage(), new FakeClock());
  await store.change((d, now) => j.addChapter(d, { id: 'c', title: 'C', color: 'red' }, now));
});
const has = (t: string, date = D) => store.change((d, now) => j.writeEntry(d, 'c', date, t, now));

describe('writing an entry', () => {
  test('a new day starts empty and only exists once something is written', async () => {
    const d = draft(true);
    expect(d.text).toBe('');
    await d.save();
    expect(text()).toBeUndefined();
    d.text = 'Hello ';
    await d.save();
    expect(text()).toBe('Hello');
    expect(await d.finish()).toBe('kept');
  });

  test('adding to a day starts a new paragraph, and leaves no trace when nothing is added', async () => {
    await has('Morning.');
    const before = store.journal;
    const d = draft(true);
    expect(d.text).toBe('Morning.\n\n');
    expect(await d.finish()).toBe('kept');
    expect(store.journal).toBe(before);
  });

  test('an entry that was wiped goes to the bin as it was before', async () => {
    await has('All of my words');
    const d = draft();
    d.text = 'A';
    await d.save();
    d.text = '  ';
    await d.save();
    expect(await d.finish()).toBe('binned');
    expect(text()).toBeUndefined();
    expect(j.binned(store.journal)).toMatchObject([{ id: 'bin1', text: 'All of my words' }]);
  });

  test('something new that was wiped again leaves nothing behind', async () => {
    const d = draft(true);
    d.text = 'Oops';
    await d.save();
    d.text = '';
    expect(await d.finish()).toBe('empty');
    expect(text()).toBeUndefined();
    expect(j.binned(store.journal)).toEqual([]);
  });

  test('deleting puts the current words in the bin', async () => {
    await has('Old');
    const d = draft();
    d.text = 'New';
    await d.delete();
    expect(j.binned(store.journal)).toMatchObject([{ text: 'New' }]);
    expect(await d.finish()).toBe('empty');
  });
});

describe('a sync while writing', () => {
  test('words from another device show up in what is being written', async () => {
    await has('Start.');
    const d = draft();
    await has('Start.\n\nElsewhere.');
    expect(d.refresh()).toBe(true);
    expect(d.text).toBe('Start.\n\nElsewhere.');
  });

  test('without losing words that were not saved yet', async () => {
    await has('Start.');
    const d = draft();
    d.text = 'Start.\n\nHere.';
    await has('Start.\n\nElsewhere.');
    d.refresh();
    await d.save();
    expect(text()).toBe('Start.\n\nElsewhere.\n\nHere.');
  });

  test('our own saves are not mistaken for one', async () => {
    const d = draft(true);
    d.text = 'Mine ';
    await d.save();
    expect(d.refresh()).toBe(false);
    expect(d.text).toBe('Mine ');
  });

  test('a delete elsewhere does not take the words away while they are open', async () => {
    await has('Start.');
    const d = draft();
    await store.change((doc, now) => j.deleteEntry(doc, 'c', D, 'x', now));
    d.refresh();
    expect(d.text).toBe('Start.');
  });
});

describe('another date', () => {
  test('moves the entry', async () => {
    await has('Text');
    const d = draft();
    expect(await d.moveTo('2026-12-24')).toBe('moved');
    expect([text(), text('2026-12-24'), d.date]).toEqual([undefined, 'Text', '2026-12-24']);
  });
  test('joins the entry that is there', async () => {
    await has('First', '2026-12-24');
    await has('Second');
    const d = draft();
    expect(await d.moveTo('2026-12-24')).toBe('joined');
    expect(d.text).toBe('First\n\nSecond');
  });
  test('works before anything is written', async () => {
    await has('First', '2026-12-24');
    const d = draft(true);
    await d.moveTo('2026-12-24');
    expect(d.text).toBe('First\n\n');
    expect(j.entriesOf(store.journal, 'c')).toHaveLength(1);
  });
});
