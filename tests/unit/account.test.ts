import { beforeEach, expect, test } from 'vitest';
import { JournalStore } from '../../src/app/journalStore';
import { Settings } from '../../src/app/settings';
import { addChapter } from '../../src/domain/journal';
import { Account } from '../../src/platform/account';
import { FakeClock, MemoryStorage } from './fakes';

type Ask = { email: string | null; interactive: boolean };
let asked: Ask[];
let cleared: string[];
let refuse: Error | null;
let store: JournalStore;
let settings: Settings;
let account: Account;

beforeEach(async () => {
  [asked, cleared, refuse] = [[], [], null];
  const storage = new MemoryStorage();
  store = await JournalStore.open(storage, new FakeClock());
  settings = await Settings.open(storage, 'en-GB');
  const auth = {
    authorize: async (ask: Ask) => {
      asked.push(ask);
      if (refuse) throw refuse;
      return { token: 't' };
    },
    clear: async ({ token }: { token: string }) => void cleared.push(token),
  };
  account = new Account(auth, settings, store);
});
const refused = (message: string, code = 'FAILED') => Object.assign(new Error(message), { code });

test('Google opens its own screen only for somebody who tapped', async () => {
  await settings.set({ account: 'me@example.com' });
  await account.token();
  await account.fromTap(() => account.token());
  await expect(account.fromTap(() => Promise.reject(new Error('x')))).rejects.toThrow('x');
  await account.token(); // also when the tap ended badly
  expect(asked.map((a) => a.interactive)).toEqual([false, true, false]);
  expect(asked[0]?.email).toBe('me@example.com');
});

test.each([
  [refused('x', 'TAP'), 'tap', /Back up now/],
  [refused('Google cannot be reached. Is there a connection?'), 'offline', /cannot be reached/],
  [refused('Google sign-in failed (17).'), 'failed', /17/],
])('%s is a problem that the backup understands', async (error, problem, message) => {
  refuse = error;
  await expect(account.token()).rejects.toMatchObject({ problem, message: expect.stringMatching(message) });
});

test('without Android there is no Google', async () => {
  const none = new Account(null, settings, store);
  expect([none.available, account.available]).toEqual([false, true]);
  await expect(none.token()).rejects.toMatchObject({ problem: 'failed' });
});

test('access that Google does not take any more is given back', async () => {
  await account.clear('old');
  expect(cleared).toEqual(['old']);
});

test('signing out forgets the account and what was shared with it, not the journal', async () => {
  await store.change((doc, now) => addChapter(doc, { id: 'a', title: 'Garden', color: 'green' }, now));
  await store.adopt(store.journal, store.journal);
  await settings.set({ account: 'me@example.com', lastSync: 5 });
  const { journal } = store;
  await account.signOut();
  expect([account.email, settings.get('lastSync'), store.base]).toEqual([null, null, null]);
  expect(store.journal).toEqual(journal);
});
