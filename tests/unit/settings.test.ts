import { expect, test } from 'vitest';
import { Settings } from '../../src/app/settings';
import { MemoryStorage } from './fakes';

test('starts in English, with the accent of the phone where possible', async () => {
  expect((await Settings.open(new MemoryStorage(), 'en-ZA')).speech().language).toBe('en-ZA');
  expect((await Settings.open(new MemoryStorage(), 'nl-NL')).speech().language).toBe('en-GB');
});
test('remembers the last language', async () => {
  const storage = new MemoryStorage();
  await (await Settings.open(storage, 'en-GB')).set({ language: 'af' });
  expect((await Settings.open(storage, 'en-GB')).speech().language).toBe('af-ZA');
});
test('auto chooses between the three languages only', async () => {
  const s = await Settings.open(new MemoryStorage(), 'en-GB');
  await s.set({ language: 'auto' });
  expect(s.speech()).toEqual({ language: 'auto', choices: ['en-GB', 'af-ZA', 'nl-NL'] });
});
