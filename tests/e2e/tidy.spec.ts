import { fakeOpenAi } from './openAi';
import { expect, type Phone, test } from './phone';

const TIDY = 'We went to the beach. It was cold.';
const SPOKEN = 'We went to the beach it was cold';

const turnOn = async (phone: Phone) => {
  await phone.tap('Settings');
  await phone.page.getByRole('switch', { name: /Tidy up/ }).click();
  await expect(phone.page.getByRole('switch', { name: /Tidy up/ })).toBeChecked();
  await phone.tap('Back');
};
const listen = async (phone: Phone, words: string) => {
  await phone.tap('Dictate');
  await phone.emit('Dictation', 'state', { listening: true, online: false, ready: true });
  await phone.emit('Dictation', 'words', { text: words, final: true });
};
const stop = async (phone: Phone) => {
  await phone.tap('Stop dictating');
  await phone.emit('Dictation', 'state', { listening: false, online: false, ready: false });
};

test('what was dictated is tidied up, and that can be undone', async ({ phone, page }) => {
  const { asked } = await fakeOpenAi(phone, () => TIDY);
  await turnOn(phone); // connects ChatGPT too
  await phone.newChapter('Garden');
  await phone.tap('Write today');
  await phone.field('Entry').pressSequentially('Typed by hand.');
  await listen(phone, SPOKEN);
  await stop(phone);
  await expect(phone.field('Entry')).toHaveValue(`Typed by hand. ${TIDY}`);
  expect(asked[0]?.input).toEqual([{ role: 'user', content: SPOKEN }]);
  expect(JSON.stringify(asked)).not.toContain('Typed by hand');
  await expect(page.locator('.listening')).toContainText('Tidied up by ChatGPT.');
  await phone.tap('Undo');
  await expect(phone.field('Entry')).toHaveValue(`Typed by hand. ${SPOKEN}`);
  await phone.tap('Done');
  await expect(page.locator('.entry')).toContainText(SPOKEN);
});

test('without the switch nothing goes to OpenAI', async ({ phone, page }) => {
  const { asked } = await fakeOpenAi(phone, () => TIDY);
  await turnOn(phone);
  await phone.tap('Settings');
  await page.getByRole('switch', { name: /Tidy up/ }).click();
  await expect(page.getByRole('switch', { name: /Tidy up/ })).not.toBeChecked();
  await phone.tap('Back');
  await phone.newChapter('Garden');
  await phone.tap('Write today');
  await listen(phone, SPOKEN);
  await stop(phone);
  await phone.tap('Done');
  await expect(page.locator('.entry')).toContainText(SPOKEN);
  expect(asked).toEqual([]);
});

test('Done right after dictating still tidies up the entry', async ({ phone, page }) => {
  await fakeOpenAi(phone, () => TIDY);
  await turnOn(phone);
  await phone.newChapter('Garden');
  await phone.tap('Write today');
  await listen(phone, SPOKEN);
  await phone.tap('Done');
  await expect(page.locator('.entry')).toContainText(TIDY);
  await phone.tap('Undo');
  await expect(page.locator('.entry')).toContainText(SPOKEN);
});

test('the words stay when ChatGPT has no room, and it can be tried again', async ({ phone, page }) => {
  const { state } = await fakeOpenAi(phone, () => TIDY);
  await turnOn(phone);
  await phone.newChapter('Garden');
  await phone.tap('Write today');
  state.status = 429;
  await listen(phone, SPOKEN);
  await stop(phone);
  await expect(page.locator('.listening')).toContainText('no room left');
  await expect(phone.field('Entry')).toHaveValue(SPOKEN);
  state.status = 200;
  await phone.tap('Try again');
  await expect(phone.field('Entry')).toHaveValue(TIDY);
});

test('an answer that is something else does not touch the words', async ({ phone, page }) => {
  await fakeOpenAi(phone, () => 'How nice! What did you do there?');
  await turnOn(phone);
  await phone.newChapter('Garden');
  await phone.tap('Write today');
  await listen(phone, SPOKEN);
  await stop(phone);
  await expect(page.locator('.listening')).toContainText('ChatGPT changed too much.');
  await expect(phone.field('Entry')).toHaveValue(SPOKEN);
});

test('what is typed behind it while ChatGPT is busy stays', async ({ phone, page }) => {
  await fakeOpenAi(phone, () => TIDY);
  await turnOn(phone);
  await phone.newChapter('Garden');
  await phone.tap('Write today');
  let go = () => {};
  const wait = new Promise<void>((done) => {
    go = done;
  });
  await page.route('https://api.openai.com/v1/responses', async (route) => {
    await wait;
    await route.fallback();
  });
  await listen(phone, SPOKEN);
  await stop(phone);
  await expect(page.locator('.listening')).toContainText('Tidying up…');
  await phone.field('Entry').focus();
  await phone.field('Entry').pressSequentially(' More.');
  go();
  await expect(phone.field('Entry')).toHaveValue(`${TIDY} More.`);
});

test('what is dictated in a locked chapter, or deleted, does not go to OpenAI', async ({ phone, page }) => {
  const { asked } = await fakeOpenAi(phone, () => TIDY);
  await turnOn(phone);
  await phone.newChapter('Garden');
  await phone.tap('Write today');
  await listen(phone, SPOKEN);
  await phone.tap('Delete entry');
  await phone.tap('Back'); // to the first screen
  await phone.newChapter('Private');
  await phone.tap('Chapter options');
  await page.getByRole('switch', { name: /Lock this chapter/ }).click();
  await phone.tap('Save');
  await phone.field('New password').fill('geheim');
  await phone.field('Same password again').fill('geheim');
  await phone.tap('Turn on');
  await phone.tap('Write today');
  await listen(phone, SPOKEN);
  await stop(phone);
  await expect(page.locator('.listening')).toHaveText('');
  await phone.tap('Done');
  await expect(page.locator('.entry')).toContainText(SPOKEN);
  expect(asked).toEqual([]);
});
