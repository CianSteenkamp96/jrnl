// Three devices that write, delete, restore and sync in any order, also at the same moment. Whatever happens:
// as long as nobody empties the bin, every word is still there, and the devices end up the same.
import { expect, test } from 'vitest';
import { DriveSync } from '../../src/app/driveSync';
import { JournalStore } from '../../src/app/journalStore';
import { Uploads } from '../../src/app/uploads';
import * as j from '../../src/domain/journal';
import { sameJournal } from '../../src/domain/merge';
import { FakeDrive, MemoryStorage } from './fakes';

/** Random, but the same every time for the same seed (mulberry32). */
function dice(seed: number) {
  let s = seed;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32;
  };
}

async function story(seed: number, sameMoment: boolean) {
  const roll = dice(seed);
  const pick = <T>(list: readonly T[]) => list[Math.floor(roll() * list.length)] as T;
  const log: string[] = [];
  const written: string[] = [];
  const drive = new FakeDrive();
  let time = Date.UTC(2026, 0, 1);
  let count = 0;

  const devices = await Promise.all(
    [-90_000, 0, 90_000].map(async (ahead, name) => {
      const storage = new MemoryStorage();
      const clock = { now: () => time + ahead };
      const store = await JournalStore.open(storage, clock);
      return { name, store, sync: new DriveSync(store, drive, clock, new Uploads(storage)), busy: false };
    }),
  );
  type Device = (typeof devices)[number];

  const act = async ({ name, store }: Device) => {
    time += Math.floor(roll() * 5000);
    const doc = store.journal;
    const chapter = pick(j.chapters(doc))?.id;
    const date = pick(['2026-01-01', '2026-01-02']);
    const id = `n${++count}`;
    const what = pick([
      'write',
      'write',
      'write',
      'chapter',
      'delete',
      'delete chapter',
      'restore',
      'move',
      'folder',
    ]);
    log.push(`${name} ${what} ${chapter ?? id}/${date} ${id}`);
    await store.change((d, now) => {
      if (what === 'restore') {
        const item = pick(j.binned(d));
        return item ? j.restore(d, item.id, now) : d;
      }
      if (what === 'chapter' || !chapter) return j.addChapter(d, { id, title: id, color: 'red' }, now);
      if (what === 'write') {
        written.push(`<${id}>`);
        return j.addToEntry(d, chapter, date, `<${id}>`, now);
      }
      if (what === 'folder') {
        const folder = pick(j.folders(d))?.id;
        if (!folder) return j.addFolder(d, { id, title: id }, now);
        if (roll() < 0.3) return j.removeFolder(d, folder, now);
        if (roll() < 0.3) return j.editFolder(d, folder, { color: pick(j.COLORS) as j.Color }, now);
        return j.editChapter(d, chapter, { folderId: folder }, now);
      }
      if (what === 'delete') return j.deleteEntry(d, chapter, date, id, now);
      if (what === 'move') return j.moveEntry(d, chapter, date, '2026-01-03', now);
      return j.deleteChapter(d, chapter, now);
    });
  };
  const sync = async (device: Device, disturb: boolean) => {
    if (device.busy) return;
    device.busy = true;
    log.push(`${device.name} sync {`);
    if (disturb) {
      // Between reading the data file and writing it, which is when it matters.
      drive.hook = async (call) => {
        if (!/^(update|create) /.test(call) || roll() < 0.3) return;
        drive.hook = () => {};
        if (roll() < 0.6) await sync(pick(devices), false);
        else await act(pick(devices));
      };
    }
    await device.sync.run();
    if (disturb) drive.hook = () => {};
    log.push(`${device.name} }`);
    device.busy = false;
  };

  for (let i = 0; i < 8 + (seed % 22); i++) {
    const device = pick(devices);
    if (roll() < 0.3) await sync(device, sameMoment && roll() < 0.6);
    else await act(device);
  }
  for (let i = 0; i < 6; i++) for (const device of devices) await sync(device, false);

  const [first, ...others] = devices.map((d) => d.store.journal) as [j.Journal, ...j.Journal[]];
  const kept = [...Object.values(first.entries), ...Object.values(first.bin)].map((e) => e.text).join();
  const lost = written.filter((word) => !kept.includes(word));
  return { written: written.length, lost, same: others.every((o) => sameJournal(o, first)), log };
}

test.each([
  ['one after the other', false],
  ['at the same moment', true],
])('syncing %s, no word is lost', async (_, sameMoment) => {
  let written = 0;
  for (let seed = 1; seed <= 400; seed++) {
    const result = await story(seed, sameMoment);
    written += result.written;
    expect({ seed, lost: result.lost, same: result.same }, result.log.join('\n')).toEqual({
      seed,
      lost: [],
      same: true,
    });
  }
  expect(written).toBeGreaterThan(1000); // or this would prove nothing
});
