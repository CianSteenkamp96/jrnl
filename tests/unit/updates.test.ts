import { expect, test } from 'vitest';
import { isNewer, Updates } from '../../src/app/updates';
import { FakeClock, MemoryStorage } from './fakes';

test.each([
  ['v1.0.1', '1.0.0', true],
  ['1.10.0', '1.9.9', true],
  ['v2.0.0', '10.0.0', false],
  ['v1.0.0', '1.0.0', false],
  ['nonsense', '1.0.0', false],
])('%s newer than %s: %s', (a, b, expected) => expect(isNewer(a, b)).toBe(expected));

test('looks once a day, remembers the answer, and looks at once when asked', async () => {
  const [storage, clock] = [new MemoryStorage(), new FakeClock()];
  let asked = 0;
  let tag = 'v1.1.0';
  const latest = async () => {
    asked++;
    return { tag, assets: ['jrnl.apk', 'web-abc.zip', 'web-abc.zip.sig'] };
  };
  const updates = () => new Updates('1.0.0', latest, storage, clock);
  expect((await updates().check())?.version).toBe('1.1.0');
  expect((await updates().check())?.version).toBe('1.1.0');
  expect(asked).toBe(1);
  tag = 'v1.2.0';
  expect((await updates().check(true))?.version).toBe('1.2.0');
  clock.tick(86_400_001);
  await updates().check();
  expect(asked).toBe(3);
});

test('no connection is not a problem, unless the person asked', async () => {
  const updates = new Updates(
    '1.0.0',
    () => Promise.reject(new Error('offline')),
    new MemoryStorage(),
    new FakeClock(),
  );
  expect(await updates.check()).toBeNull();
  await expect(updates.check(true)).rejects.toThrow('offline');
});

test('says which files the newer version has, also when that was remembered by an older JRNL', async () => {
  const [storage, clock] = [new MemoryStorage(), new FakeClock()];
  const release = { tag: 'v1.1.0', assets: ['jrnl.apk', 'web-abc.zip'] };
  expect(await new Updates('1.0.0', async () => release, storage, clock).check()).toEqual({
    version: '1.1.0',
    assets: ['jrnl.apk', 'web-abc.zip'],
  });
  await storage.set('update', { tag: 'v1.1.0', at: clock.now() });
  expect((await new Updates('1.0.0', async () => release, storage, clock).check())?.assets).toEqual([]);
});
