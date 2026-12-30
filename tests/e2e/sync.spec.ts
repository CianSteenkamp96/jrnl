// What another device does while this one is in use. How two versions become one is in tests/unit.
import type { Page } from '@playwright/test';
import { expect, fakeDrive, type Phone, test } from './phone';

const LATER = Date.parse('2026-12-26T12:00:00Z');
type Rec = Record<string, unknown>;
type Doc = Record<'chapters' | 'entries' | 'folders', Record<string, Rec>>;

async function signIn(phone: Phone, page: Page) {
  const files = await fakeDrive(page);
  await phone.android(() => {
    window.android.answers['DriveAuth.authorize'] = () => ({ token: 't' });
  });
  await phone.newChapter('Garden');
  await phone.write('Dug.');
  await phone.tap('Back');
  await phone.tap('Settings');
  await phone.tap(/^Sign in with Google/);
  await expect(page.getByText(/Backed up/)).toBeVisible();
  const data = () => [...files.values()].find((f) => f.name === 'jrnl-data.json') as { body: string };
  return {
    files,
    journal: () => JSON.parse(data().body).journal as Doc,
    /** Another device changes something, and this one hears of it. */
    elsewhere: async (change: (doc: Doc) => void) => {
      const all = JSON.parse(data().body);
      change(all.journal);
      data().body = JSON.stringify(all);
      await phone.android(() => window.dispatchEvent(new Event('online')));
    },
  };
}

test('words from another device come in under what is being written, and the cursor stays', async ({
  phone,
  page,
}) => {
  const { elsewhere, journal } = await signIn(phone, page);
  await phone.tap('Back');
  await phone.tap('Write today');
  const entry = phone.field('Entry');
  await entry.fill('Dug a hole.');
  await entry.evaluate((el: HTMLTextAreaElement) => el.setSelectionRange(5, 5));
  await elsewhere((doc) => {
    for (const e of Object.values(doc.entries))
      Object.assign(e, { text: 'Dug.\n\nPlanted garlic.', updatedAt: LATER });
  });
  await expect(entry).toHaveValue(/Dug a hole\..*Planted garlic\./s);
  await page.keyboard.type(' in');
  await expect(entry).toHaveValue(/^Dug a in hole\./);
  await phone.tap('Done');
  await page.clock.runFor(15_000);
  await expect.poll(() => JSON.stringify(journal().entries)).toMatch(/Dug a in hole\..*Planted garlic\./);
});

test('a chapter or a folder that another device removed says so', async ({ phone, page }) => {
  const { elsewhere, journal } = await signIn(phone, page);
  await phone.tap('Back');
  await phone.tap(/^Garden/);
  await elsewhere((doc) => {
    for (const c of Object.values(doc.chapters)) Object.assign(c, { deletedAt: LATER, updatedAt: LATER });
  });
  await expect(page.getByText('This chapter is in the bin.')).toBeVisible();
  await phone.tap('Back');
  await phone.newChapter('House');
  await phone.tap('Back');
  await phone.tap('New folder');
  await phone.field('Name').fill('Hobbies');
  await phone.tap('Create');
  await expect(phone.heading('Hobbies')).toBeVisible();
  await page.clock.runFor(15_000);
  await expect.poll(() => JSON.stringify(journal().folders)).toContain('Hobbies');
  await elsewhere((doc) => {
    for (const f of Object.values(doc.folders)) Object.assign(f, { gone: true, updatedAt: LATER + 60_000 });
  });
  await expect(page.getByText('This folder is gone.')).toBeVisible();
});

test('signing out stops the backup, and another account gets everything', async ({ phone, page }) => {
  const { files } = await signIn(phone, page);
  await phone.tap('Sign out');
  await expect(phone.button(/^Sign in with Google/)).toBeVisible();
  await phone.tap('Back');
  await phone.write('Only here.');
  await phone.tap('Back');
  await page.clock.runFor(15_000);
  expect(JSON.stringify([...files.values()])).not.toContain('Only here.');
  await expect(phone.button(/^Not backed up/)).toHaveCount(0); // that was the choice

  const others = await fakeDrive(page); // an empty Drive
  await phone.tap('Settings');
  await phone.tap(/^Sign in with Google/);
  await expect(page.getByText(/Backed up/)).toBeVisible();
  const text = () => [...others.values()].find((f) => f.name === 'Garden.txt')?.body;
  await expect.poll(text).toMatch(/Dug\..*Only here\./s);
  await phone.tap('Back');
  await phone.tap(/^Garden/);
  await expect(page.locator('.entry')).toContainText('Only here.'); // an empty Drive deletes nothing
});
