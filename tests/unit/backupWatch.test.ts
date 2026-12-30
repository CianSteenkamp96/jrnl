import { beforeEach, describe, expect, test } from 'vitest';
import { BackupWatch } from '../../src/app/backupWatch';
import { DriveSync } from '../../src/app/driveSync';
import { JournalStore } from '../../src/app/journalStore';
import { DriveError, type SyncProblem } from '../../src/app/ports';
import { Settings } from '../../src/app/settings';
import { Uploads } from '../../src/app/uploads';
import * as j from '../../src/domain/journal';
import { FakeClock, FakeDrive, MemoryStorage } from './fakes';

const HOUR = 3_600_000;
let drive: FakeDrive;
let clock: FakeClock;
let storage: MemoryStorage;
let phone: Awaited<ReturnType<typeof start>>;

/** Starts the app; again for a restart. */
async function start() {
  const store = await JournalStore.open(storage, clock);
  const settings = await Settings.open(storage, 'en-GB');
  const sync = new DriveSync(store, drive, clock, new Uploads(storage), settings.get('lastSync'), (s) => {
    if (s.status === 'idle') void settings.set({ lastSync: s.lastSync });
    watch.synced(s);
  });
  const watch = new BackupWatch(settings, store, sync, clock);
  store.subscribe(watch.changed);
  const write = (text: string) => store.change((d, now) => j.addToEntry(d, 'g', '2026-12-26', text, now));
  return { store, settings, sync, watch, write };
}
const refuse = (problem: SyncProblem) => {
  drive.hook = () => {
    throw new DriveError(problem, 'No.');
  };
};
const works = () => {
  drive.hook = () => {};
};

beforeEach(async () => {
  drive = new FakeDrive();
  clock = new FakeClock();
  storage = new MemoryStorage();
  phone = await start();
  await phone.store.change((d, now) => j.addChapter(d, { id: 'g', title: 'Garden', color: 'blue' }, now));
  await phone.settings.set({ account: 'me@example.com' });
  await phone.sync.run();
});

describe('a warning about the backup', () => {
  test('is not there when all is well, however long ago the last one was', () => {
    expect(phone.watch.warning).toBeNull();
    clock.tick(100 * HOUR);
    expect(phone.watch.warning).toBeNull();
  });
  test.each(['tap', 'failed'] as const)('is there at once when it says "%s"', async (problem) => {
    const since = clock.now();
    refuse(problem);
    clock.tick(HOUR);
    await phone.sync.run();
    expect(phone.watch.warning).toEqual({ since });
    const again = phone.sync.run();
    expect(phone.sync.state.status).toBe('syncing');
    expect(phone.watch.warning).toEqual({ since }); // it does not blink during the next try
    works();
    await again;
    await phone.sync.run();
    expect(phone.watch.warning).toBeNull();
  });
  test('waits for a day without a connection, also over a restart', async () => {
    const since = clock.now();
    clock.tick(50 * HOUR); // nothing was written in this time, so nothing was waiting
    refuse('offline');
    await phone.write('Dug.');
    await phone.sync.run();
    clock.tick(20 * HOUR);
    await phone.write('Planted.');
    expect(phone.watch.warning).toBeNull();
    phone = await start();
    clock.tick(5 * HOUR);
    expect(phone.watch.warning).toEqual({ since });
    works();
    await phone.sync.run();
    expect(phone.watch.warning).toBeNull();
  });
  test('does not start counting again with every try that fails', async () => {
    refuse('offline');
    await phone.write('Dug.');
    for (let hours = 0; hours < 25; hours += 5) {
      await phone.sync.run();
      clock.tick(5 * HOUR);
    }
    expect(phone.watch.warning).not.toBeNull();
  });
  test('starts counting again for what was written during a backup', async () => {
    clock.tick(HOUR);
    await phone.write('Dug.');
    clock.tick(20 * HOUR);
    let written = false;
    drive.hook = async (call) => {
      if (written || !call.startsWith('update')) return;
      written = true;
      await phone.write('Planted.');
    };
    await phone.sync.run();
    expect(written).toBe(true);
    clock.tick(20 * HOUR);
    expect(phone.watch.warning).toBeNull();
    clock.tick(5 * HOUR);
    expect(phone.watch.warning).not.toBeNull();
  });
  test('says when there never was one', async () => {
    await phone.settings.set({ lastSync: null });
    refuse('offline');
    await phone.sync.run();
    expect(phone.watch.warning).toEqual({ since: null });
  });
  test('is not for people without Google Drive', async () => {
    refuse('failed');
    await phone.sync.run();
    await phone.settings.set({ account: null, lastSync: null });
    await phone.write('Dug.');
    clock.tick(100 * HOUR);
    expect(phone.watch.warning).toBeNull();
    // What was written before signing in is not late the moment that somebody signs in.
    await phone.settings.set({ account: 'me@example.com' });
    works();
    await phone.sync.run();
    expect(phone.watch.warning).toBeNull();
  });
});
