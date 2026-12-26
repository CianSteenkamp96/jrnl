import { beforeEach, describe, expect, test } from 'vitest';
import { DriveSync } from '../../src/app/driveSync';
import { JournalStore } from '../../src/app/journalStore';
import { DriveError } from '../../src/app/ports';
import { Uploads } from '../../src/app/uploads';
import * as j from '../../src/domain/journal';
import { FakeClock, FakeDrive, MemoryStorage } from './fakes';

const D = '2026-12-26';
let drive: FakeDrive;
let clock: FakeClock;
beforeEach(() => {
  drive = new FakeDrive();
  clock = new FakeClock();
});

async function phone() {
  const storage = new MemoryStorage();
  const store = await JournalStore.open(storage, clock);
  const sync = new DriveSync(store, drive, clock, new Uploads(storage));
  const change = (fn: (doc: j.Journal, now: number) => j.Journal) => {
    clock.tick(1000);
    return store.change(fn);
  };
  return {
    store,
    sync,
    change,
    chapter: (id: string, title = id) =>
      change((d, now) => j.addChapter(d, { id, title, color: 'blue' }, now)),
    write: (id: string, text: string, date = D) => change((d, now) => j.addToEntry(d, id, date, text, now)),
    read: (id: string, date = D) => j.entryOn(store.journal, id, date)?.text,
  };
}

describe('the JRNL folder', () => {
  test('has a readable file for each chapter and one data file', async () => {
    const a = await phone();
    await a.chapter('g', 'Garden');
    await a.write('g', 'Dug.');
    await a.sync.run();
    expect(a.sync.state).toMatchObject({ status: 'idle', lastSync: clock.now() });
    expect(drive.files[0]).toMatchObject({ name: 'JRNL', parent: null, folder: true });
    expect(drive.files.slice(1).every((f) => f.parent === drive.files[0]?.id)).toBe(true);
    expect(Object.keys(drive.visible()).sort()).toEqual(['Garden.txt', 'jrnl-data.json']);
    expect(drive.visible()['Garden.txt']).toBe('Garden\n\n2026/12/26\nDug.\n');
  });

  test('only what changed is sent again', async () => {
    const a = await phone();
    await a.chapter('g', 'Garden');
    await a.chapter('r', 'Running');
    await a.sync.run();
    drive.calls = [];
    await a.sync.run();
    expect(drive.calls).toEqual(['list', 'read']);
    drive.calls = [];
    await a.write('r', 'Ran.');
    await a.sync.run();
    expect(drive.calls.filter((c) => c.startsWith('update')).sort()).toEqual([
      'update Running.txt',
      'update jrnl-data.json',
    ]);
  });

  test('a renamed chapter renames its file, and a deleted one takes its file along', async () => {
    const a = await phone();
    await a.chapter('g', 'Garden');
    await a.sync.run();
    await a.change((d, now) => j.editChapter(d, 'g', { title: 'Yard' }, now));
    await a.sync.run();
    expect(Object.keys(drive.visible()).sort()).toEqual(['Yard.txt', 'jrnl-data.json']);
    await a.change((d, now) => j.deleteChapter(d, 'g', now));
    await a.sync.run();
    expect(Object.keys(drive.visible())).toEqual(['jrnl-data.json']);
  });

  test('is made again when the person threw it away', async () => {
    const a = await phone();
    await a.chapter('g', 'Garden');
    await a.write('g', 'Dug.');
    await a.sync.run();
    for (const f of drive.files) f.trashed = true;
    await a.sync.run();
    expect(a.read('g')).toBe('Dug.');
    expect(drive.visible()['Garden.txt']).toContain('Dug.');
  });
});

describe('two devices', () => {
  test('a new phone gets everything back', async () => {
    const a = await phone();
    await a.chapter('g', 'Garden');
    await a.write('g', 'Dug.');
    await a.sync.run();
    const b = await phone();
    await b.sync.run();
    expect(b.read('g')).toBe('Dug.');
  });

  test('writing on the same day on both keeps both, and they agree in the end', async () => {
    const [a, b] = [await phone(), await phone()];
    await a.chapter('g');
    await a.write('g', 'Start.');
    await a.sync.run();
    await b.sync.run();
    await a.write('g', 'From A.');
    await b.write('g', 'From B.');
    for (const p of [a, b, a, b]) await p.sync.run();
    expect(a.read('g')).toBe('Start.\n\nFrom A.\n\nFrom B.');
    expect(b.store.journal).toEqual(a.store.journal);
    drive.calls = [];
    for (const p of [a, b]) await p.sync.run();
    expect(drive.calls.some((c) => /create|update|trash/.test(c))).toBe(false);
  });

  test('an upload that was overwritten by the other device is sent again', async () => {
    const [a, b] = [await phone(), await phone()];
    await a.chapter('g');
    await a.sync.run();
    await b.sync.run();
    const before = drive.files.find((f) => f.name === 'jrnl-data.json')?.body as string;
    await a.write('g', 'Mine.');
    await a.sync.run();
    (drive.files.find((f) => f.name === 'jrnl-data.json') as { body: string }).body = before; // b raced us
    await a.sync.run();
    await b.sync.run();
    expect([a.read('g'), b.read('g')]).toEqual(['Mine.', 'Mine.']);
  });

  test('two data files, made by two phones at the same moment, become one', async () => {
    const [a, b] = [await phone(), await phone()];
    await a.chapter('g');
    await b.chapter('r');
    drive.hook = async (call) => {
      if (call !== 'createFolder') return;
      drive.hook = () => {};
      await b.sync.run(); // b does its whole first sync while a is making the folder
    };
    await a.sync.run();
    await a.sync.run();
    await b.sync.run();
    expect(drive.files.filter((f) => !f.trashed && f.name === 'jrnl-data.json')).toHaveLength(1);
    expect(
      j
        .chapters(b.store.journal)
        .map((c) => c.id)
        .sort(),
    ).toEqual(['g', 'r']);
    expect(j.chapters(a.store.journal)).toHaveLength(2);
  });
});

describe('when things go wrong', () => {
  test('words written during a sync are kept, and go along next time', async () => {
    const a = await phone();
    await a.chapter('g');
    drive.hook = async (call) => {
      if (call === 'createFolder') await a.write('g', 'Meanwhile');
    };
    await a.sync.run();
    drive.hook = () => {};
    expect(a.read('g')).toBe('Meanwhile');
    await a.sync.run();
    expect(drive.visible()['g.txt']).toContain('Meanwhile');
  });

  test.each(['tap', 'offline', 'failed'] as const)(
    'problem %s is shown and nothing is lost',
    async (problem) => {
      const a = await phone();
      await a.chapter('g');
      drive.hook = () => {
        throw new DriveError(problem, 'Sorry');
      };
      await a.sync.run();
      expect(a.sync.state).toMatchObject({ status: 'problem', problem, message: 'Sorry' });
      expect(j.chapters(a.store.journal)).toHaveLength(1);
      drive.hook = () => {};
      await a.sync.run();
      expect(a.sync.state.status).toBe('idle');
    },
  );

  test('a data file that cannot be read is never written over', async () => {
    const a = await phone();
    await a.chapter('g');
    await a.sync.run();
    const data = drive.files.find((f) => f.name === 'jrnl-data.json') as { body: string };
    data.body = '{"app":"jrnl","version":99}';
    await a.write('g', 'New');
    await a.sync.run();
    expect(a.sync.state).toMatchObject({
      status: 'problem',
      message: expect.stringMatching(/newer version/),
    });
    expect(data.body).toBe('{"app":"jrnl","version":99}');
  });

  test('asking twice at the same time syncs once more afterwards, not twice at once', async () => {
    const a = await phone();
    await a.chapter('g');
    let busy = 0;
    let most = 0;
    drive.hook = async () => {
      most = Math.max(most, ++busy);
      await Promise.resolve();
      busy--;
    };
    await Promise.all([a.sync.run(), a.sync.run(), a.sync.run()]);
    expect(most).toBe(1);
    expect(drive.calls.filter((c) => c === 'list')).toHaveLength(2);
  });
});

test.each([
  ['the older', 'b', 'a'],
  ['the newer', 'a', 'b'],
])(
  'two phones that upload at the same moment both keep their words; %s words come last',
  async (_, first, second) => {
    const [a, b] = [await phone(), await phone()];
    await a.chapter('g', 'Garden');
    await a.write('g', 'Start.');
    await a.sync.run();
    await b.sync.run();
    for (const name of [first, second]) {
      if (name === 'a') await a.write('g', 'From A.');
      else await b.write('g', 'From B.');
    }
    let once = true;
    drive.hook = async (call) => {
      if (!once || !call.startsWith('update jrnl')) return;
      once = false;
      await a.sync.run(); // A is done while B is still uploading
    };
    await b.sync.run();
    drive.hook = () => {};
    for (let i = 0; i < 2; i++) {
      await a.sync.run();
      await b.sync.run();
    }
    expect(a.read('g')).toContain('From A.');
    expect(a.read('g')).toContain('From B.');
    expect(b.read('g')).toBe(a.read('g'));
    expect(a.read('g')?.match(/From A/g)).toHaveLength(1);
  },
);
