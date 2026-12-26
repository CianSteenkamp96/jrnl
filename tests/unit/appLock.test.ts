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
    await (await open()).turnOn('geheim');
    const lock = await open();
    expect(lock.locked).toBe(true);
    expect(await lock.unlock('Geheim')).toEqual({ ok: false, waitMs: 0 });
    expect(lock.locked).toBe(true);
    expect(await lock.unlock('geheim')).toEqual({ ok: true });
    expect(lock.locked).toBe(false);
  });

  test('never stores the password itself', async () => {
    await (await open()).turnOn('geheim');
    expect([...storage.data.values()].join()).not.toContain('geheim');
  });

  test('a password needs at least four characters', async () => {
    await expect((await open()).turnOn('abc')).rejects.toThrow(/four/);
  });

  test('locks after a minute away, not before', async () => {
    const lock = await open();
    await lock.turnOn('geheim');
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
    await lock.turnOn('geheim');
    await lock.set({ afterMs: 0 });
    lock.left();
    expect(lock.locked).toBe(true);
  });

  test('a clock that was set back while away locks to be safe', async () => {
    const lock = await open();
    await lock.turnOn('geheim');
    lock.left();
    clock.tick(-5000);
    lock.returned();
    expect(lock.locked).toBe(true);
  });

  test('five wrong passwords mean waiting, also after a restart', async () => {
    await (await open()).turnOn('geheim');
    let lock = await open();
    for (let i = 0; i < 4; i++) expect(await lock.unlock('x')).toEqual({ ok: false, waitMs: 0 });
    expect(await lock.unlock('x')).toEqual({ ok: false, waitMs: 30_000 });
    lock = await open();
    clock.tick(10_000);
    expect(await lock.unlock('geheim')).toEqual({ ok: false, waitMs: 20_000 });
    clock.tick(20_000);
    expect(await lock.unlock('geheim')).toEqual({ ok: true });
  });

  test('turning it off needs the password and forgets it', async () => {
    const lock = await open();
    await lock.turnOn('geheim');
    await lock.set({ fingerprint: true });
    expect(await lock.turnOff('wrong')).toMatchObject({ ok: false });
    expect(lock.isOn).toBe(true);
    expect(await lock.turnOff('geheim')).toEqual({ ok: true });
    expect([lock.isOn, lock.fingerprint, (await open()).isOn]).toEqual([false, false, false]);
  });

  test('a fingerprint opens it only when that was switched on', async () => {
    await (await open()).turnOn('geheim');
    const lock = await open();
    lock.unlockedByFingerprint();
    expect(lock.locked).toBe(true);
    await lock.set({ fingerprint: true });
    lock.unlockedByFingerprint();
    expect(lock.locked).toBe(false);
  });
});
