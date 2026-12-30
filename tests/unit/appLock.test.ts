import { beforeEach, describe, expect, test } from 'vitest';
import { AppLock } from '../../src/app/appLock';
import { FakeClock, MemoryStorage } from './fakes';

let storage: MemoryStorage;
let clock: FakeClock;
const open = () => AppLock.open(storage, clock, { iterations: 10 });
beforeEach(() => {
  storage = new MemoryStorage();
  clock = new FakeClock();
});

describe('the app lock', () => {
  test('is off until a password is set', async () => {
    const lock = await open();
    expect([lock.isOn, lock.locked]).toEqual([false, false]);
    lock.left();
    clock.tick(1e9);
    lock.returned();
    expect(lock.locked).toBe(false);
  });

  test('is locked after a restart, and opens with the right password only', async () => {
    await (await open()).turnOn('app', 'geheim');
    const lock = await open();
    expect(lock.locked).toBe(true);
    expect(await lock.prove('Geheim')).toEqual({ ok: false, waitMs: 0 });
    expect(await lock.prove('geheim')).toEqual({ ok: true });
    expect(lock.locked).toBe(true);
    lock.unlock();
    expect(lock.locked).toBe(false);
  });

  test('never stores the password itself', async () => {
    await (await open()).turnOn('app', 'geheim');
    expect([...storage.data.values()].join()).not.toContain('geheim');
  });

  test('a password needs at least four characters', async () => {
    await expect((await open()).turnOn('app', 'abc')).rejects.toThrow(/four/);
  });

  test('locks after a minute away, not before', async () => {
    const lock = await open();
    await lock.turnOn('app', 'geheim');
    lock.left();
    clock.tick(59_000);
    lock.returned();
    expect(lock.locked).toBe(false);
    lock.left();
    clock.tick(60_000);
    lock.returned();
    expect(lock.locked).toBe(true);
  });

  test('can lock at once when leaving', async () => {
    const lock = await open();
    await lock.turnOn('app', 'geheim');
    await lock.set({ afterMs: 0 });
    lock.left();
    expect(lock.locked).toBe(true);
  });

  test('coming to the front without having been away, as after a start, does not lock again', async () => {
    const lock = await open();
    await lock.turnOn('app', 'geheim');
    lock.unlock();
    expect(lock.returned()).toBe(false);
    expect(lock.locked).toBe(false);
  });

  test('a clock that was set back while away locks to be safe', async () => {
    const lock = await open();
    await lock.turnOn('app', 'geheim');
    lock.left();
    clock.tick(-5000);
    lock.returned();
    expect(lock.locked).toBe(true);
  });

  test('five wrong passwords mean waiting, also after a restart', async () => {
    await (await open()).turnOn('app', 'geheim');
    let lock = await open();
    for (let i = 0; i < 4; i++) expect(await lock.prove('x')).toEqual({ ok: false, waitMs: 0 });
    expect(await lock.prove('x')).toEqual({ ok: false, waitMs: 30_000 });
    lock = await open();
    clock.tick(10_000);
    expect(await lock.prove('geheim')).toEqual({ ok: false, waitMs: 20_000 });
    clock.tick(20_000);
    expect(await lock.prove('geheim')).toEqual({ ok: true });
  });

  test('turning it off forgets the password when nothing else needs it', async () => {
    const lock = await open();
    await lock.turnOn('app', 'geheim');
    await lock.set({ fingerprint: true });
    await lock.turnOff('app');
    expect([lock.isOn, lock.hasPassword, lock.fingerprint]).toEqual([false, false, false]);
    expect((await open()).hasPassword).toBe(false);
  });

  test('a password from before chapters could be locked still locks the app', async () => {
    await (await open()).turnOn('app', 'geheim');
    const { app: _, chapters: __, ...before } = JSON.parse(storage.data.get('lock') ?? '');
    await storage.set('lock', before);
    const lock = await open();
    expect([lock.isOn, lock.locked, lock.isLocked('a')]).toEqual([true, true, false]);
    expect(await lock.prove('geheim')).toEqual({ ok: true });
  });
});

describe('a lock on a chapter', () => {
  const a = { chapter: 'a' };
  /** Chapter a is locked, and the app was started again. */
  const start = async () => {
    await (await open()).turnOn(a, 'geheim');
    return open();
  };

  test('closes that chapter, not the app and not the others', async () => {
    const lock = await start();
    expect([lock.isOn, lock.locked]).toEqual([false, false]);
    expect([lock.isClosed('a'), lock.isClosed('b')]).toEqual([true, false]);
    lock.openChapter('a');
    expect([lock.isLocked('a'), lock.isClosed('a')]).toEqual([true, false]);
  });

  test('needs a password the first time only, and it is the same one everywhere', async () => {
    const lock = await open();
    await expect(lock.turnOn(a)).rejects.toThrow(/password/);
    await lock.turnOn(a, 'geheim');
    await lock.turnOn({ chapter: 'b' });
    await lock.turnOn('app');
    const again = await open();
    expect([again.locked, again.isClosed('a'), again.isClosed('b')]).toEqual([true, true, true]);
    expect(await again.prove('geheim')).toEqual({ ok: true });
  });

  test('stays when the lock on the app goes, and the other way round', async () => {
    const lock = await start();
    await lock.turnOn('app');
    await lock.turnOff('app');
    expect([lock.isOn, lock.isLocked('a'), lock.hasPassword]).toEqual([false, true, true]);
    await lock.turnOn('app');
    await lock.turnOff(a);
    expect([lock.isOn, lock.isLocked('a'), lock.hasPassword]).toEqual([true, false, true]);
  });

  test('the password goes with the last lock', async () => {
    const lock = await start();
    await lock.turnOff(a);
    expect([lock.hasPassword, (await open()).hasPassword]).toEqual([false, false]);
  });

  test('a chapter that was just locked is still open for who did it, until they leave it', async () => {
    const lock = await open();
    await lock.turnOn(a, 'geheim');
    expect(lock.isClosed('a')).toBe(false);
    lock.keepOpen(['a']);
    expect(lock.isClosed('a')).toBe(false);
    lock.keepOpen([]);
    expect(lock.isClosed('a')).toBe(true);
  });

  test('closes after a minute away, not before', async () => {
    const lock = await start();
    lock.openChapter('a');
    lock.left();
    clock.tick(59_000);
    lock.returned();
    expect(lock.isClosed('a')).toBe(false);
    lock.left();
    clock.tick(60_000);
    lock.returned();
    expect([lock.isClosed('a'), lock.locked]).toEqual([true, false]);
  });

  test('with both, one password is enough to go on in the chapter that was open', async () => {
    const lock = await start();
    await lock.turnOn('app');
    lock.openChapter('a');
    lock.lockNow();
    expect(lock.locked).toBe(true);
    lock.unlock();
    expect(lock.isClosed('a')).toBe(false);
  });

  test('hides the app from pictures while it is open', async () => {
    const lock = await start();
    expect(lock.hides).toBe(false);
    lock.openChapter('a');
    expect(lock.hides).toBe(true);
    lock.keepOpen([]);
    expect(lock.hides).toBe(false);
    await lock.turnOn('app');
    expect(lock.hides).toBe(true);
  });

  test('is forgotten when the chapter is gone for good', async () => {
    const lock = await start();
    await lock.forget(() => false);
    expect(lock.isLocked('a')).toBe(true);
    await lock.forget((id) => id === 'a');
    expect([lock.isLocked('a'), lock.hasPassword]).toEqual([false, false]);
  });

  test('locking a chapter while a password is being checked loses neither', async () => {
    const lock = await start();
    const wrong = lock.prove('x');
    await lock.turnOn({ chapter: 'b' });
    await wrong;
    expect((await open()).isLocked('b')).toBe(true);
  });

  test('tells when the time is up', async () => {
    const lock = await start();
    expect(lock.left()).toBe(false);
    clock.tick(60_000);
    expect(lock.returned()).toBe(true);
    await lock.set({ afterMs: 0 });
    expect(lock.left()).toBe(true);
    await lock.turnOff(a);
    expect([lock.left(), lock.returned()]).toEqual([false, false]);
  });
});

test('two checks at the same time do not take away the wait after five wrong passwords', async () => {
  const lock = await open();
  await lock.turnOn('app', 'geheim');
  for (let i = 0; i < 4; i++) await lock.prove('x');
  const both = await Promise.all([lock.prove('x'), lock.prove('x')]);
  expect(both.map((r) => r.ok || r.waitMs)).toEqual([30_000, 30_000]);
  expect(await lock.prove('geheim')).toEqual({ ok: false, waitMs: 30_000 });
});

test('a password that could not be saved does not count', async () => {
  const lock = await open();
  storage.fail = true;
  await expect(lock.turnOn({ chapter: 'a' }, 'first')).rejects.toThrow();
  expect([lock.hasPassword, lock.isLocked('a')]).toEqual([false, false]);
  storage.fail = false;
  await lock.turnOn({ chapter: 'a' }, 'second');
  expect(await (await open()).prove('second')).toEqual({ ok: true });
});

test('a password from an earlier version still opens it', async () => {
  // Made with PBKDF2, SHA-256, 1000 rounds, by something else than JRNL.
  const [salt, hash] = [
    '00112233445566778899aabbccddeeff',
    '31617294d94a4e6727a5f7234d028be826494544665db1a5726e938115bead1e',
  ];
  const saved = { salt, hash, iterations: 1000, afterMs: 60_000, fingerprint: false, wrong: 0, waitUntil: 0 };
  await storage.set('lock', saved);
  const lock = await open();
  expect(await lock.prove('geheim')).toEqual({ ok: true });
  expect((await lock.prove('geheum')).ok).toBe(false);
});
test('the right password wipes out the wrong ones before it', async () => {
  const lock = await open();
  await lock.turnOn('app', 'geheim');
  for (let round = 0; round < 3; round++) {
    for (let i = 0; i < 4; i++) expect(await lock.prove('wrong')).toEqual({ ok: false, waitMs: 0 });
    expect(await lock.prove('geheim')).toEqual({ ok: true });
  }
});
test('turning off the lock on the app also opens it', async () => {
  await (await open()).turnOn('app', 'geheim');
  const lock = await open();
  await lock.turnOff('app');
  expect(lock.locked).toBe(false);
});
