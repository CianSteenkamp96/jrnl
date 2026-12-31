import { expect, test } from './phone';

test.beforeEach(async ({ phone }) => {
  await phone.newChapter('Garden');
  await phone.tap('Write today');
});

test('spoken words appear at the cursor and are saved', async ({ phone, page }) => {
  await phone.tap('Dictate');
  expect(await phone.calls('Dictation.start')).toEqual([{ language: 'en-GB', choices: ['en-GB', 'nl-NL'] }]);
  await phone.emit('Dictation', 'state', { listening: true, online: false, ready: true });
  await phone.emit('Dictation', 'words', { text: 'this morning', final: false });
  await expect(phone.field('Entry')).toHaveValue('This morning');
  await phone.emit('Dictation', 'words', { text: 'this morning was cold.', final: true });
  await phone.emit('Dictation', 'words', { text: 'the sun came through', final: true });
  await expect(phone.field('Entry')).toHaveValue('This morning was cold. The sun came through');
  await phone.tap('Stop dictating');
  expect(await phone.calls('Dictation.stop')).toHaveLength(1);
  await phone.emit('Dictation', 'state', { listening: false, online: false, ready: false });
  await phone.tap('Done');
  await expect(page.locator('.entry')).toContainText('The sun came through');
});

test('when the phone starts over after a pause, the sentences before it stay', async ({ phone, page }) => {
  await phone.tap('Dictate');
  await phone.emit('Dictation', 'state', { listening: true, online: false, ready: true });
  await phone.emit('Dictation', 'words', { text: 'We walked to the beach. It was cold.', final: false });
  await page.clock.fastForward(3000);
  await phone.emit('Dictation', 'words', { text: 'then', final: false });
  await phone.emit('Dictation', 'words', { text: 'then we had coffee', final: false });
  await phone.emit('Dictation', 'words', { text: 'Then we had coffee.', final: true });
  await expect(phone.field('Entry')).toHaveValue('We walked to the beach. It was cold. Then we had coffee.');
  await phone.tap('Done');
  await expect(page.locator('.entry')).toContainText('It was cold. Then we had coffee.');
});

test('the language can be switched and is remembered', async ({ phone, page }) => {
  await page.getByRole('radio', { name: 'Afrikaans' }).click();
  await phone.tap('Done');
  await phone.tap('Write today');
  await expect(page.getByRole('radio', { name: 'Afrikaans' })).toBeChecked();
  await phone.tap('Dictate');
  expect((await phone.calls('Dictation.start'))[0]).toMatchObject({ language: 'af-ZA' });
});

test('switching the language while speaking goes on in the new one', async ({ phone, page }) => {
  await phone.tap('Dictate');
  await phone.emit('Dictation', 'state', { listening: true, online: false, ready: true });
  await page.getByRole('radio', { name: 'Nederlands' }).click();
  await expect
    .poll(async () => (await phone.calls('Dictation.start')).at(-1))
    .toMatchObject({ language: 'nl-NL' });
});

test('says that it listens only when the phone really does', async ({ phone, page }) => {
  await phone.tap('Dictate');
  await phone.emit('Dictation', 'state', { listening: true, online: false, ready: false });
  await expect(page.locator('.listening')).toHaveText('One moment…');
  await expect(page.locator('.mic')).not.toHaveClass(/on/);
  await phone.emit('Dictation', 'state', { listening: true, online: false, ready: true });
  await expect(page.locator('.listening')).toHaveText('Listening');
  await expect(page.locator('.mic')).toHaveClass(/on/);
});

test('can be stopped before it listens', async ({ phone, page }) => {
  await phone.tap('Dictate');
  await phone.emit('Dictation', 'state', { listening: true, online: false, ready: false });
  await phone.tap('Stop dictating');
  expect(await phone.calls('Dictation.stop')).toHaveLength(1);
  await phone.emit('Dictation', 'state', { listening: false, online: false, ready: false });
  await expect(page.locator('.listening')).toHaveText('');
  await expect(phone.button('Dictate')).toBeVisible();
});

test('shows when the sound goes to Google', async ({ phone, page }) => {
  await phone.tap('Dictate');
  await phone.emit('Dictation', 'state', { listening: true, online: true, ready: true });
  await expect(page.getByText('Listening, through Google')).toBeVisible();
});

test('explains what is wrong when it cannot listen', async ({ phone, page }) => {
  await phone.tap('Dictate');
  await phone.emit('Dictation', 'state', { listening: true, online: false, ready: true });
  await phone.emit('Dictation', 'problem', { code: 'PERMISSION' });
  await phone.emit('Dictation', 'state', { listening: false, online: false, ready: false });
  await expect(page.getByRole('status')).toContainText('microphone');
  await expect(phone.button('Dictate')).toBeVisible();
});

test('leaving the entry stops listening', async ({ phone }) => {
  await phone.tap('Dictate');
  await phone.emit('Dictation', 'state', { listening: true, online: false, ready: true });
  await phone.emit('Dictation', 'words', { text: 'half a sentence', final: false });
  await phone.tap('Done');
  expect(await phone.calls('Dictation.stop')).toHaveLength(1);
  await expect(phone.button(/Half a sentence/)).toBeVisible();
});

test('the question whether JRNL may use the microphone does not end dictation', async ({ phone }) => {
  await phone.tap('Dictate');
  await phone.emit('App', 'pause'); // Android's question is on top of the app
  await phone.emit('App', 'resume');
  await phone.emit('Dictation', 'state', { listening: true, online: false, ready: true });
  await phone.emit('Dictation', 'words', { text: 'hello', final: true });
  await expect(phone.field('Entry')).toHaveValue('Hello');
});

test('going to another app stops listening and keeps the words', async ({ phone }) => {
  await phone.tap('Dictate');
  await phone.emit('Dictation', 'state', { listening: true, online: false, ready: true });
  await phone.emit('Dictation', 'words', { text: 'half a sentence', final: false });
  await phone.away(1000);
  expect(await phone.calls('Dictation.stop')).toHaveLength(1);
  await expect(phone.field('Entry')).toHaveValue('Half a sentence');
  await expect(phone.button('Dictate')).toBeVisible();
});

test('another language in the middle of a sentence keeps that sentence', async ({ phone, page }) => {
  await phone.tap('Dictate');
  await phone.emit('Dictation', 'state', { listening: true, online: false, ready: true });
  await phone.emit('Dictation', 'words', { text: 'today I walked to the beach', final: false });
  await page.getByRole('radio', { name: 'Nederlands' }).click();
  await phone.emit('Dictation', 'words', { text: 'en toen', final: false });
  await expect(phone.field('Entry')).toHaveValue('Today I walked to the beach en toen');
});

test('why it stopped stays on the screen until dictation starts again', async ({ phone, page }) => {
  await phone.tap('Dictate');
  await phone.emit('Dictation', 'state', { listening: true, online: true, ready: true });
  await phone.emit('Dictation', 'problem', { code: 'FAILED', detail: 11 });
  await phone.emit('Dictation', 'state', { listening: false, online: false, ready: false });
  await page.clock.fastForward(60_000);
  await expect(page.locator('.listening')).toHaveText('Dictation stopped working. Please try again. (11)');
  await phone.tap('Dictate');
  await phone.emit('Dictation', 'state', { listening: true, online: true, ready: true });
  await expect(page.locator('.listening')).toHaveText('Listening, through Google');
});

test('Auto says that it does not know Afrikaans', async ({ page }) => {
  await page.getByRole('radio', { name: 'Auto' }).click();
  await expect(page.locator('.listening')).toContainText('For Afrikaans, choose Afrikaans');
  await page.getByRole('radio', { name: 'Afrikaans' }).click();
  await expect(page.locator('.listening')).toHaveText('');
});

test('spoken words in the middle of a long entry stay in sight', async ({ phone, page }) => {
  await phone.field('Entry').fill(`Begin.${'\nline'.repeat(150)}`);
  await phone.field('Entry').evaluate((el: HTMLTextAreaElement) => {
    el.setSelectionRange(6, 6);
    el.scrollTop = 0;
  });
  await phone.tap('Dictate');
  await phone.emit('Dictation', 'state', { listening: true, online: false, ready: true });
  await phone.emit('Dictation', 'words', { text: 'again', final: true });
  expect(await page.locator('textarea').evaluate((el) => el.scrollTop)).toBe(0);
});

test('pressing the microphone does not move it away by closing the keyboard first', async ({
  phone,
  page,
}) => {
  await expect(phone.field('Entry')).toBeFocused();
  await phone.button('Dictate').hover();
  await page.mouse.down();
  await expect(phone.field('Entry')).toBeFocused();
  await page.mouse.up();
  await expect(phone.field('Entry')).not.toBeFocused();
  expect(await phone.calls('Dictation.start')).toHaveLength(1);
});
