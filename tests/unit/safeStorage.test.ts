import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { SafeStorage } from '../../src/app/safeStorage';
import { MemoryStorage } from './fakes';

let main: MemoryStorage;
let copy: MemoryStorage;
let storage: SafeStorage;
beforeEach(() => {
  vi.useFakeTimers();
  main = new MemoryStorage();
  copy = new MemoryStorage();
  storage = new SafeStorage(main, copy);
});
afterEach(() => vi.useRealTimers());

test('a value is in the first place at once, and in the second a little later', async () => {
  const writes = vi.spyOn(copy, 'set');
  await storage.set('journal', 'one');
  await storage.set('journal', 'two');
  expect(main.data.get('journal')).toBe('"two"');
  expect(writes).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(10_000);
  expect(copy.data.get('journal')).toBe('"two"');
  expect(writes).toHaveBeenCalledTimes(1);
});
test('small values, such as the password, go to the second place at once', async () => {
  main.data.set('settings', '"kept"');
  await storage.set('lock', 'password');
  await storage.get('settings');
  await vi.advanceTimersByTimeAsync(0);
  expect([...copy.data.keys()].sort()).toEqual(['lock', 'settings']);
});
test('all values are handed over in one go, since Android may stop the app any moment', async () => {
  await storage.set('journal', 'one');
  await storage.set('lock', 'two');
  const started: string[] = [];
  copy.set = async (key) => {
    started.push(key);
    await new Promise(() => {});
  };
  void storage.flush();
  await vi.advanceTimersByTimeAsync(0);
  expect(started).toEqual(['journal', 'lock']);
});
test('going to the background does not wait for that', async () => {
  await storage.set('journal', 'one');
  await storage.set('lock', null);
  await storage.flush();
  expect([...copy.data]).toEqual([
    ['journal', '"one"'],
    ['lock', 'null'],
  ]);
});
test('when Android cleared the first place, everything comes back from the second', async () => {
  await storage.set('journal', 'words');
  await storage.set('lock', 'password');
  await storage.flush();
  main.data.clear();
  const again = new SafeStorage(main, copy);
  expect(await again.get('journal')).toBe('words');
  expect(await again.get('lock')).toBe('password');
  expect(main.data.get('journal')).toBe('"words"');
});
test('the first place wins, also when it says that there is nothing', async () => {
  copy.data.set('lock', '"old"');
  main.data.set('lock', 'null');
  expect(await storage.get('lock')).toBeNull();
  expect(await storage.get('other')).toBeUndefined();
});
test('a second place that does not work is no reason to fail, and is tried again', async () => {
  copy.fail = true;
  copy.get = async () => {
    throw new Error('unreadable');
  };
  expect(await storage.get('journal')).toBeUndefined();
  await storage.set('journal', 'one');
  await storage.flush();
  copy.fail = false;
  await storage.flush();
  expect(copy.data.get('journal')).toBe('"one"');
});
test('going to the background while a value is still being written takes that value along', async () => {
  let written = () => {};
  main.set = () =>
    new Promise<void>((done) => {
      written = done;
    });
  const writing = storage.set('journal', 'one');
  await storage.flush();
  expect(copy.data.get('journal')).toBe('"one"');
  written();
  await writing;
});
test('what did not reach the second place before the app was killed gets there after the next start', async () => {
  copy.data.set('lock', 'null');
  main.data.set('lock', '"password"');
  await storage.get('lock');
  await storage.flush();
  expect(copy.data.get('lock')).toBe('"password"');
});
test('reading while a newer value is being saved does not bring the old one back', async () => {
  main.data.set('journal', '"old"');
  const reading = storage.get('journal');
  await storage.set('journal', 'new');
  await reading;
  await storage.flush();
  expect(copy.data.get('journal')).toBe('"new"');
});

test('when only the first place fails, the newer value in the second one counts after a restart', async () => {
  await storage.set('journal', 'old');
  await storage.flush();
  main.fail = true;
  await expect(storage.set('journal', 'new')).rejects.toThrow('disk is full');
  await vi.advanceTimersByTimeAsync(0); // at once: the person may well restart the app now
  main.fail = false;
  const again = new SafeStorage(main, copy);
  expect(await again.get('journal')).toBe('new');
  expect(main.data.get('journal')).toBe('"new"');

  await again.set('journal', 'newest');
  expect(await new SafeStorage(main, copy).get('journal')).toBe('newest');
});
test('once the first place works again, it counts again', async () => {
  main.fail = true;
  await storage.set('journal', 'one').catch(() => {});
  main.fail = false;
  await storage.set('journal', 'two');
  await storage.flush();
  main.data.set('journal', '"three"');
  expect(await new SafeStorage(main, copy).get('journal')).toBe('three');
});

test('saving again and again does not put off the second place for ever', async () => {
  for (let i = 0; i < 20; i++) {
    await storage.set('journal', i);
    await vi.advanceTimersByTimeAsync(1000);
  }
  expect(Number(copy.data.get('journal'))).toBeGreaterThan(5);
});
test('when the second place should be newer but lost it, the first one is better than nothing', async () => {
  main.data.set('journal', '"old"');
  main.fail = true;
  await storage.set('journal', 'new').catch(() => {});
  main.fail = false;
  copy.data.delete('journal');
  expect(await new SafeStorage(main, copy).get('journal')).toBe('old');
});
