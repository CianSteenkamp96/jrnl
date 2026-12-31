import { expect, type Phone, test } from './phone';

const encode = (claims: object) => Buffer.from(JSON.stringify(claims)).toString('base64url');

/** OpenAI, and the browser in which the person says yes. */
async function fakeOpenAi(
  phone: Phone,
  answer = () => 'You planted garlic [#1]. The next day it rained [#2].',
) {
  const { page } = phone;
  const asked: { model: string; instructions: string; input: { role: string; content: string }[] }[] = [];
  const state = { status: 200 };
  let nonce = '';
  await phone.android(() => {
    window.android.answers['Loopback.listen'] = () => ({ port: 5000 });
    window.android.answers['Loopback.open'] = ({ url }: { url: string }) => {
      const back = { code: 'c', client_id: 'oaiapp_1', state: new URL(url).searchParams.get('state') ?? '' };
      return { query: new URLSearchParams(back).toString() };
    };
  });
  await page.route('https://auth.openai.com/**', async (route) => {
    const url = (await phone.calls('Loopback.open')).at(-1)?.url as string;
    nonce = new URL(url).searchParams.get('nonce') ?? '';
    const claims = { iss: 'https://auth.openai.com', aud: 'oaiapp_1', nonce, email: 'me@example.com' };
    await route.fulfill({
      json: {
        access_token: 'a',
        refresh_token: 'r',
        id_token: `x.${encode(claims)}.x`,
        expires_in: 3600,
        scope: 'openid chatgpt.tokens.use.direct',
      },
    });
  });
  await page.route('https://api.openai.com/v1/models', (route) =>
    route.fulfill({
      json: {
        models: [
          { slug: 'big', display_name: 'Big', visibility: 'list' },
          { slug: 'small', display_name: 'Small', visibility: 'list' },
        ],
      },
    }),
  );
  await page.route('https://api.openai.com/v1/responses', async (route) => {
    asked.push(route.request().postDataJSON());
    if (state.status !== 200)
      return route.fulfill({
        status: state.status,
        json: { error: { code: 'subscription_sharing_usage_limit_exceeded' } },
      });
    const events = [
      ...answer()
        .split(/(?<=\s)/)
        .map((delta) => ({ type: 'response.output_text.delta', delta })),
      { type: 'response.completed' },
    ];
    await route.fulfill({
      contentType: 'text/event-stream',
      body: events.map((e) => `data: ${JSON.stringify(e)}\n\n`).join(''),
    });
  });
  return { asked, state };
}

test.beforeEach(async ({ phone, page }) => {
  await phone.emit('SharedText', 'shared'); // nothing shared; only makes sure that the app listens
  await phone.android(() => {
    let first = true;
    window.android.answers['SharedText.take'] = () => {
      if (!first) return {};
      first = false;
      return { title: 'Garden', text: '2026/12/10 Planted garlic.\n2026/12/11 It rained.' };
    };
  });
  await phone.emit('SharedText', 'shared');
  await phone.tap('Import 2 entries');
  await expect(phone.heading('Garden')).toBeVisible();
  await page.clock.runFor(10_000); // until the message about the import is gone
});

const ask = async (phone: Phone, question: string) => {
  await phone.field('Question').fill(question);
  await phone.tap('Ask');
};

test('connects ChatGPT, answers, and leads to the entries', async ({ phone, page }) => {
  const { asked } = await fakeOpenAi(phone);
  await phone.tap('Ask Jurno');
  await expect(page.getByText(/sent to OpenAI/)).toBeVisible();
  await phone.tap('Connect ChatGPT');
  await ask(phone, 'What did I do?');
  await expect(page.getByText('You planted garlic')).toBeVisible();
  await expect(page.locator('main')).not.toContainText('[#');
  expect(asked[0]).toMatchObject({ model: 'big', input: [{ role: 'user', content: 'What did I do?' }] });
  expect(asked[0]?.instructions).toContain('Planted garlic.');
  await expect(phone.field('Question')).toHaveValue('');

  await phone.tap(/11 Dec/);
  await expect(phone.field('Entry')).toHaveValue('It rained.');
  await phone.tap('Back');
  await expect(page.getByText('You planted garlic')).toBeVisible();

  await phone.tap('New chat');
  await expect(page.getByText('You planted garlic')).toHaveCount(0);
  await expect(phone.button('New chat')).toBeHidden(); // it is one already
});

test('reads only the chapter and the days that were chosen', async ({ phone, page }) => {
  const { asked } = await fakeOpenAi(phone, () => 'Fine.');
  await phone.tap('Back');
  await phone.newChapter('Work');
  await phone.write('Long day.');
  await phone.tap('Ask Jurno');
  await phone.tap('Connect ChatGPT');
  await expect(phone.field('About')).toHaveValue(/.+/); // it starts with the chapter you came from
  await ask(phone, 'One');
  await expect(page.getByText('Fine.')).toHaveCount(1);
  expect(asked[0]?.instructions).toContain('Long day.');
  expect(asked[0]?.instructions).not.toContain('garlic');

  await phone.field('About').selectOption('Everything');
  await phone.field('When').selectOption('Dates…');
  await phone.field('From').fill('2026-12-11');
  await phone.field('To').fill('2026-12-12');
  await ask(phone, 'Two');
  await expect(page.getByText('Fine.')).toHaveCount(2);
  expect(asked[1]?.instructions).toContain('It rained.');
  expect(asked[1]?.instructions).not.toMatch(/garlic|Long day/);
  expect(asked[1]?.input).toHaveLength(3);
});

test('reads only the chapters in the folder that was chosen', async ({ phone, page }) => {
  const { asked } = await fakeOpenAi(phone, () => 'Fine.');
  await phone.tap('Back');
  for (const [title, text] of [
    ['Running', 'Ran far.'],
    ['Work', 'Long day.'],
  ] as const) {
    await phone.newChapter(title);
    await phone.write(text);
    await phone.tap('Back');
  }
  await phone.tap('Ask Jurno');
  await phone.tap('Connect ChatGPT');
  await expect(phone.field('About').locator('optgroup')).toHaveCount(0); // nothing about folders without folders
  await phone.tap('Back');
  await phone.tap('New folder');
  await phone.field('Name').fill('Free time');
  for (const name of ['Garden', 'Running']) await page.getByRole('checkbox', { name }).check();
  await phone.tap('Create');

  await phone.tap('Ask Jurno'); // it starts with the folder you came from
  await expect(phone.field('About').locator('option:checked')).toHaveText('All of Free time');
  await ask(phone, 'One');
  await expect(page.getByText('Fine.')).toHaveCount(1);
  expect(asked[0]?.instructions).toMatch(/garlic[\s\S]*Ran far/);
  expect(asked[0]?.instructions).not.toContain('Long day');

  const groups = phone.field('About').locator('optgroup');
  expect(await groups.evaluateAll((all) => all.map((g) => (g as HTMLOptGroupElement).label))).toEqual([
    'Free time',
    'No folder',
  ]);
  await phone.field('About').selectOption('Work');
  await ask(phone, 'Two');
  await expect(page.getByText('Fine.')).toHaveCount(2);
  expect(asked[1]?.instructions).not.toMatch(/garlic|Ran far/);

  await phone.tap('Back');
  await phone.tap('Back');
  await phone.tap('Ask Jurno');
  await phone.tap('New chat');
  await phone.field('About').selectOption('All of Free time');
  await ask(phone, 'Three');
  await expect(page.getByText('Fine.')).toHaveCount(1);
  expect(asked[2]?.instructions).not.toContain('Long day');
});

test('a locked chapter in a folder is not read along', async ({ phone, page }) => {
  const { asked } = await fakeOpenAi(phone, () => 'Fine.');
  await phone.tap('Back');
  await phone.newChapter('Secret');
  await phone.write('Nobody knows.');
  await phone.tap('Chapter options');
  await page.getByRole('switch', { name: /Lock this chapter/ }).click();
  await phone.tap('Save');
  await phone.field('New password').fill('geheim');
  await phone.field('Same password again').fill('geheim');
  await phone.tap('Turn on');
  await expect(phone.field('New password')).toHaveCount(0);
  await phone.tap('Back');
  await phone.tap('New folder');
  await phone.field('Name').fill('Mine');
  for (const name of ['Garden', 'Secret']) await page.getByRole('checkbox', { name }).check();
  await phone.tap('Create');
  await phone.tap('Ask Jurno');
  await phone.tap('Connect ChatGPT');
  await expect(phone.field('About').locator('option:checked')).toHaveText('All of Mine, except locked');
  await ask(phone, 'One');
  await expect(page.getByText('Fine.')).toBeVisible();
  expect(asked[0]?.instructions).toContain('garlic');
  expect(asked[0]?.instructions).not.toContain('Nobody knows');
});

test('one entry, asked about by voice', async ({ phone, page }) => {
  const { asked } = await fakeOpenAi(phone, () => 'Fine.');
  await phone.tap(/It rained/);
  await phone.tap('Ask Jurno');
  await phone.tap('Connect ChatGPT');
  await phone.tap('Dictate');
  await phone.emit('Dictation', 'state', { listening: true, online: false, ready: true });
  await phone.emit('Dictation', 'words', { text: 'how did I feel', final: true });
  await expect(phone.field('Question')).toHaveValue('How did I feel');
  await phone.tap('Ask');
  await expect(page.getByText('Fine.')).toBeVisible();
  expect(await phone.calls('Dictation.stop')).toHaveLength(1);
  expect(asked[0]?.instructions).toContain('It rained.');
  expect(asked[0]?.instructions).not.toContain('garlic');
});

test('a question that was not answered can be asked again, also after going elsewhere', async ({
  phone,
  page,
}) => {
  const { state } = await fakeOpenAi(phone);
  state.status = 429;
  await phone.tap('Ask Jurno');
  await phone.tap('Connect ChatGPT');
  await ask(phone, 'A long question');
  await expect(page.getByText(/no room left/)).toBeVisible();
  await expect(page.getByText('A long question')).toBeVisible();
  await phone.field('Question').fill('The next one');
  await phone.tap('Back');
  await phone.tap('Back');
  await phone.tap('Ask Jurno');
  await phone.tap(/^A long question/);
  await expect(phone.field('Question')).toHaveValue('The next one');
  state.status = 200;
  await phone.tap('Try again');
  await expect(page.getByText('You planted garlic')).toBeVisible();
  await expect(page.getByText('A long question')).toHaveCount(1);
  await expect(page.getByText(/no room left/)).toHaveCount(0);
});

test('offers to connect again when OpenAI does not accept the connection any more', async ({
  phone,
  page,
}) => {
  const { state } = await fakeOpenAi(phone);
  await phone.tap('Ask Jurno');
  await phone.tap('Connect ChatGPT');
  state.status = 401;
  await ask(phone, 'Hello');
  await phone.tap('Connect ChatGPT');
  state.status = 200;
  await phone.tap('Try again');
  await expect(page.getByText('You planted garlic')).toBeVisible();
});

test('Settings shows the connection, the model, and can disconnect', async ({ phone, page }) => {
  const { asked } = await fakeOpenAi(phone, () => 'Fine.');
  await phone.tap('Back');
  await phone.tap('Settings');
  await phone.tap(/^Connect ChatGPT/);
  await expect(page.getByText('me@example.com')).toBeVisible();
  await phone.field('Model').selectOption('Small');
  await phone.tap('Back');
  await phone.tap('Ask Jurno');
  await ask(phone, 'Hi');
  await expect(page.getByText('Fine.')).toBeVisible();
  expect(asked[0]?.model).toBe('small');
  await phone.tap('Back');
  await phone.tap('Settings');
  await phone.tap('Disconnect');
  await expect(phone.button(/^Connect ChatGPT/)).toBeVisible();
});

test('Settings says why there are no models, and tries again', async ({ phone }) => {
  await fakeOpenAi(phone);
  await phone.tap('Back');
  await phone.tap('Settings');
  await phone.android(() => {
    const { answers } = window.android;
    const works = answers['Stream.start'] as never;
    answers['Stream.start'] = () => {
      throw { code: 'SSLHandshakeException' };
    };
    Object.assign(window, {
      repair: () => {
        answers['Stream.start'] = works;
      },
    });
  });
  await phone.tap(/^Connect ChatGPT/);
  const problem = phone.button(/^Model There is no connection. \(SSLHandshakeException\)/);
  await expect(problem).toBeVisible(); // all of it, also why
  await phone.android(() => (window as unknown as { repair(): void }).repair());
  await problem.click();
  await expect(phone.field('Model')).toHaveValue('big');
});

test('an answer shows word by word, while it comes in', async ({ phone, page }) => {
  await fakeOpenAi(phone);
  await phone.tap('Ask Jurno');
  await phone.tap('Connect ChatGPT');
  await expect(phone.field('Question')).toBeVisible();
  await phone.android(() => {
    const works = window.android.answers['Stream.start'] as (o: never) => unknown;
    window.android.answers['Stream.start'] = (o: { id: string; url: string }) => {
      if (o.url.endsWith('/models')) return works(o as never);
      Object.assign(window, { asked: o.id });
      return { status: 200 };
    };
  });
  const say = (delta: string | null) =>
    phone.android((delta) => {
      const { asked: id } = window as unknown as { asked: string };
      const type = delta === null ? 'response.completed' : 'response.output_text.delta';
      const data = btoa(`data: ${JSON.stringify({ type, delta })}\n\n`);
      window.android.emit('Stream', 'part', { id, data });
      if (delta === null) window.android.emit('Stream', 'end', { id });
    }, delta);
  await ask(phone, 'What did I do?');
  await expect.poll(async () => (await phone.calls('Stream.start')).length).toBeGreaterThan(1);
  await say('You planted ');
  await expect(page.locator('.answer')).toHaveText('You planted ');
  await expect(phone.button('Stop the answer')).toBeVisible();
  await say('garlic [#1].');
  await expect(page.locator('.answer')).toHaveText(/You planted garlic .*10 Dec/);
  await say(null);
  await expect(phone.button('Ask')).toBeVisible();

  await ask(phone, 'And then?');
  await expect.poll(async () => (await phone.calls('Stream.start')).length).toBeGreaterThan(2);
  await say('It rai');
  await expect(page.getByText('It rai')).toBeVisible();
  await phone.tap('Stop the answer');
  await expect(phone.button('Ask')).toBeVisible();
  await expect(page.getByText('It rai')).toBeVisible();
  expect(await phone.calls('Stream.stop')).toHaveLength(1);
});

test('a long answer that comes in one piece does not hold up the app', async ({ phone, page }) => {
  await fakeOpenAi(phone);
  await page.route('https://api.openai.com/v1/responses', (route) => {
    const deltas = Array.from({ length: 5000 }, (_, i) => (i % 20 ? 'word ' : '\n• point [#1] '));
    const events = [...deltas, 'The end.'].map((delta) => ({ type: 'response.output_text.delta', delta }));
    const all = [...events, { type: 'response.completed' }];
    return route.fulfill({ body: all.map((e) => `data: ${JSON.stringify(e)}`).join('\n\n') });
  });
  await phone.tap('Ask Jurno');
  await phone.tap('Connect ChatGPT');
  await expect(phone.field('Question')).toBeVisible();
  await page.evaluate(() => {
    const talk = document.querySelector('.talk') as HTMLElement;
    new MutationObserver((changes) => {
      const drawn = changes.filter((c) => c.target === talk).length;
      talk.dataset.drawn = String(Number(talk.dataset.drawn ?? 0) + drawn);
    }).observe(talk, { childList: true });
  });
  await ask(phone, 'Summarise everything');
  await expect(page.getByText('The end.')).toBeVisible();
  // Once for every word, as before 1.5.0, froze a phone for minutes.
  expect(Number(await page.locator('.talk').getAttribute('data-drawn'))).toBeLessThan(10);
});

test('shows that it is still busy, and can be stopped', async ({ phone, page }) => {
  await fakeOpenAi(phone);
  await page.route('https://api.openai.com/v1/responses', () => {}); // no answer
  await phone.tap('Ask Jurno');
  await phone.tap('Connect ChatGPT');
  await ask(phone, 'Hello?');
  await expect(page.getByText('Reading 2 entries…')).toBeVisible();
  await page.clock.runFor(12_000);
  await expect(page.getByText(/Reading 2 entries… 1\d s/)).toBeVisible();
  await phone.tap('Stop the answer');
  await expect(phone.button('Try again')).toBeVisible();
});

test('chats are kept when the app closes, also a question that waits for its answer', async ({
  phone,
  page,
}) => {
  await fakeOpenAi(phone);
  await phone.tap('Ask Jurno');
  await phone.tap('Connect ChatGPT');
  await ask(phone, 'What did I plant?');
  await expect(page.getByText('You planted garlic')).toBeVisible();
  await phone.tap('New chat');
  await page.route('https://api.openai.com/v1/responses', () => {}); // no answer
  await ask(phone, 'And what else?');
  await expect(page.getByText(/^Reading/)).toBeVisible();
  await phone.restart();
  await fakeOpenAi(phone, () => 'Nothing else.');

  await phone.tap('Ask Jurno');
  await expect(page.locator('.chat')).toHaveText([/^And what else/, /^What did I plant/]);
  await phone.tap(/^What did I plant/);
  await expect(page.getByText('You planted garlic')).toBeVisible();
  await phone.tap(/11 Dec/);
  await expect(phone.field('Entry')).toHaveValue('It rained.');
  await phone.tap('Back');
  await phone.tap('Back');
  await phone.tap(/^And what else/);
  await phone.tap('Try again');
  await expect(page.getByText('Nothing else.')).toBeVisible();
});

test('a chat can be deleted, from the list or when it is open, and put back', async ({ phone, page }) => {
  await fakeOpenAi(phone, () => 'Fine.');
  await phone.tap('Back');
  await phone.tap('Ask Jurno');
  await phone.tap('Connect ChatGPT');
  await ask(phone, 'One');
  await expect(page.getByText('Fine.')).toBeVisible();
  await phone.tap('Delete chat');
  await phone.tap('Delete');
  await expect(phone.heading('JRNL')).toBeVisible();
  await phone.tap('Undo');
  await phone.tap('Ask Jurno');
  await phone.hold(/^One/);
  await phone.tap('Delete chat');
  await expect(page.getByText('There are no chats.')).toBeVisible();
  await phone.restart();
  await phone.tap('Ask Jurno');
  await expect(phone.field('About')).toBeVisible(); // nothing to choose from, so a new one
});

test('the title of a chat can be changed, when it is open or from the list', async ({ phone, page }) => {
  await fakeOpenAi(phone, () => 'Fine.');
  await phone.tap('Ask Jurno');
  await phone.tap('Connect ChatGPT');
  await expect(phone.button('Chat options')).toBeHidden(); // there is nothing to name yet
  await ask(phone, 'What did I do in the garden this year?');
  await expect(page.getByText('Fine.')).toBeVisible();
  await expect(phone.heading('Jurno')).toBeVisible();
  await phone.tap('Chat options');
  await expect(phone.field('Title')).toHaveValue('What did I do in the garden this year?');
  await phone.field('Title').fill('My garden');
  await phone.tap('Save');
  await expect(phone.heading('My garden')).toBeVisible();
  await expect(page.locator('.mine')).toHaveText('What did I do in the garden this year?');
  await phone.restart();

  await phone.tap('Ask Jurno');
  await phone.hold(/^My garden/);
  await phone.field('Title').fill('Garden 2026');
  await phone.tap('Save');
  await expect(page.locator('.chat')).toHaveText(/^Garden 2026/);
  await phone.hold(/^Garden 2026/);
  await phone.field('Title').fill('');
  await phone.tap('Save');
  await expect(page.locator('.chat')).toHaveText(/^What did I do in the garden/);
});

test('a chat about a locked chapter needs the password', async ({ phone, page }) => {
  await fakeOpenAi(phone, () => 'You planted garlic [#1].');
  await phone.tap('Ask Jurno');
  await phone.tap('Connect ChatGPT');
  await ask(phone, 'What is my secret?');
  await expect(page.getByText('You planted garlic')).toBeVisible();
  await phone.tap('Chat options');
  await phone.field('Title').fill('My secret garlic');
  await phone.tap('Save');
  await phone.tap('Back');
  await phone.tap('Chapter options');
  await page.getByRole('switch', { name: /Lock this chapter/ }).click();
  await phone.tap('Save');
  await phone.field('New password').fill('geheim');
  await phone.field('Same password again').fill('geheim');
  await phone.tap('Turn on');
  await expect(phone.field('New password')).toHaveCount(0);
  await phone.tap('Back');
  await phone.tap('Ask Jurno');
  await expect(phone.button(/^Locked chat/)).toBeVisible();
  expect(await page.content()).not.toMatch(/secret|garlic/);
  await phone.tap(/^Locked chat/);
  expect(await page.content()).not.toMatch(/secret|garlic/);
  await phone.field('Password').fill('geheim');
  await phone.tap('Unlock');
  await expect(page.getByText('You planted garlic')).toBeVisible();
  await phone.away(61_000);
  await expect(phone.field('Password')).toBeVisible();
  expect(await page.content()).not.toMatch(/secret|garlic/);
  await phone.tap('Back');
  await phone.hold(/^Locked chat/);
  await expect(phone.field('Password')).toBeVisible();
  expect(await page.content()).not.toMatch(/secret|garlic/);
  await phone.field('Password').fill('geheim');
  await phone.tap('Continue');
  await expect(phone.field('Title')).toHaveValue('My secret garlic');
});

for (const colorScheme of ['light', 'dark'] as const) {
  test(`pictures in ${colorScheme}, to look at`, async ({ phone, page }) => {
    test.skip(!process.env.SHOTS, 'only when asked');
    await page.emulateMedia({ colorScheme });
    await fakeOpenAi(
      phone,
      () =>
        'You mostly wrote about the garden, and it did you good.\n\nYou planted garlic [#1], and the rain that followed came just in time [#2].',
    );
    await phone.tap('Ask Jurno');
    await page.screenshot({ path: `shots/${colorScheme}-7-connect.png` });
    await phone.tap('Connect ChatGPT');
    await ask(phone, 'How did I feel this month?');
    await phone.tap(/11 Dec/);
    await page.screenshot({ path: `shots/${colorScheme}-8-entry.png` });
    await phone.tap('Back');
    await phone.field('When').selectOption('Dates…');
    await phone.field('Question').fill('And in November?');
    await page.screenshot({ path: `shots/${colorScheme}-8-jurno.png` });
    await phone.tap('New chat');
    await ask(phone, 'What are the plans for the garden that I keep on putting off?');
    await phone.tap('Chat options');
    await phone.field('Title').fill('Garden plans');
    await page.screenshot({ path: `shots/${colorScheme}-9-chat-options.png` });
    await phone.tap('Save');
    await page.screenshot({ path: `shots/${colorScheme}-9-chat.png` });
    await phone.tap('Back');
    await phone.tap('Back');
    await page.screenshot({ path: `shots/${colorScheme}-9-home.png` });
    await phone.tap('Ask Jurno');
    await page.screenshot({ path: `shots/${colorScheme}-9-chats.png` });
  });
}

test('connecting goes on when the app is back from behind the browser', async ({ phone, page }) => {
  await fakeOpenAi(phone);
  await phone.android(() => {
    window.android.answers['App.getState'] = () => ({ isActive: false });
  });
  let asked = 0;
  page.on('request', (r) => {
    if (r.url().includes('/oauth/token')) asked++;
  });
  await phone.tap('Ask Jurno');
  await phone.tap(/^Connect ChatGPT/);
  await expect.poll(async () => (await phone.calls('App.getState')).length).toBe(1);
  await page.clock.runFor(5000);
  expect(asked).toBe(0);
  await phone.emit('App', 'appStateChange', { isActive: true });
  await expect(phone.button(/^Connect ChatGPT/)).toHaveCount(0);
  expect(asked).toBe(1);
});

test('says no in the browser, and it says so', async ({ phone, page }) => {
  await fakeOpenAi(phone);
  await phone.android(() => {
    window.android.answers['Loopback.open'] = () => ({ query: 'error=access_denied' });
  });
  await phone.tap('Ask Jurno');
  await phone.tap('Connect ChatGPT');
  await expect(page.getByRole('status')).toContainText('You did not allow JRNL to use ChatGPT.');
  await expect(phone.button('Connect ChatGPT')).toBeVisible();
});

test('an entry that an answer names may be gone by now', async ({ phone, page }) => {
  await fakeOpenAi(phone);
  await phone.tap('Ask Jurno');
  await phone.tap('Connect ChatGPT');
  await ask(phone, 'What did I do?');
  await phone.tap(/11 Dec/);
  await phone.tap('Delete entry');
  await phone.tap(/11 Dec/);
  await expect(page.getByRole('status')).toContainText('That entry is no longer there.');
});
