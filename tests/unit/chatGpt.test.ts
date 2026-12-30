import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { ChatGptAccount } from '../../src/platform/chatGptAccount';
import { ChatGptModel } from '../../src/platform/chatGptModel';
import type { HttpRequest } from '../../src/platform/native';
import { FakeClock, MemoryStorage } from './fakes';

interface Call {
  url: string;
  auth: string | null;
  form: Record<string, string>;
  json: Record<string, unknown> | null;
}
type Answer = { status?: number; json?: unknown; sse?: unknown[] };

let calls: Call[];
/** What OpenAI answers, by the end of the address. */
let openai: Record<string, (call: Call) => Answer>;
let clock: FakeClock;
let storage: MemoryStorage;
let page: URL;
/** What the browser comes back with. */
let comeBack: (page: URL) => Record<string, string>;

const jwt = (claims: object) =>
  `x.${btoa(String.fromCharCode(...new TextEncoder().encode(JSON.stringify(claims))))
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replace(/=+$/, '')}.x`;
const tokens = (n: number, change = {}) => ({
  access_token: `access${n}`,
  refresh_token: `refresh${n}`,
  id_token: jwt({
    iss: 'https://auth.openai.com',
    aud: 'oaiapp_1',
    nonce: page.searchParams.get('nonce'),
    email: 'zoë@example.com',
    ...change,
  }),
  expires_in: 3600,
  scope: 'openid profile email offline_access resource.invoke chatgpt.tokens.use.direct',
});
const loopback = {
  listen: vi.fn(async (_: { state: string }) => ({ port: 4321 })),
  open: vi.fn(async ({ url }: { url: string }) => {
    page = new URL(url);
    return { query: new URLSearchParams(comeBack(page)).toString() };
  }),
};
/** Lets the app come back on the screen. */
let comeOnScreen: () => void;
let onScreen: () => Promise<void>;
const open = () => ChatGptAccount.open(storage, loopback, clock, () => onScreen());

beforeEach(() => {
  calls = [];
  onScreen = async () => {};
  clock = new FakeClock();
  storage = new MemoryStorage();
  comeBack = (p) => ({ code: 'c0de', state: p.searchParams.get('state') ?? '', client_id: 'oaiapp_1' });
  let n = 0;
  openai = {
    '/oauth/token': () => ({ json: tokens(++n) }),
    '/oauth/revoke': () => ({}),
    '/v1/models': () => ({
      json: {
        models: [
          { slug: 'hidden', display_name: 'Hidden', visibility: 'hide' },
          { slug: 'big', display_name: 'Big', visibility: 'list' },
          { slug: 'small', display_name: 'Small', visibility: 'list' },
        ],
      },
    }),
    '/v1/responses': () => ({
      sse: [
        { type: 'response.created' },
        { type: 'response.output_text.delta', delta: 'Hé' },
        { type: 'response.output_text.delta', delta: 'llo' },
        { type: 'response.completed' },
      ],
    }),
  };
  vi.stubGlobal('fetch', async (url: string, init: RequestInit = {}) => {
    const body = init.body;
    const call: Call = {
      url,
      auth: new Headers(init.headers).get('authorization'),
      form: body instanceof URLSearchParams ? Object.fromEntries(body) : {},
      json: typeof body === 'string' ? JSON.parse(body) : null,
    };
    calls.push(call);
    const key = Object.keys(openai).find((k) => url.endsWith(k));
    if (!key) throw new Error(`Nothing at ${url}`);
    const { status = 200, json, sse } = openai[key]?.(call) ?? {};
    if (!sse) return new Response(json === undefined ? '' : JSON.stringify(json), { status });
    const bytes = new TextEncoder().encode(
      sse.map((e) => `event: ${(e as { type: string }).type}\r\ndata: ${JSON.stringify(e)}\r\n\r\n`).join(''),
    );
    // In odd pieces, as a network does: also in the middle of a letter.
    const stream = new ReadableStream({
      start(c) {
        for (let i = 0; i < bytes.length; i += 7) c.enqueue(bytes.slice(i, i + 7));
        c.close();
      },
    });
    return new Response(stream, { status });
  });
});
afterEach(() => vi.unstubAllGlobals());

const sent = (end: string) => calls.filter((c) => c.url.endsWith(end));

describe('connecting', () => {
  test('goes through the browser and keeps what it gets', async () => {
    const account = await open();
    expect(account.connected).toBe(false);
    await account.connect();
    expect(page.origin + page.pathname).toBe('https://auth.openai.com/api/accounts/authorize');
    expect(Object.fromEntries(page.searchParams)).toMatchObject({
      client_id: 'dynamic_agent_client',
      agent_name_hint: 'JRNL',
      response_type: 'code',
      redirect_uri: 'http://127.0.0.1:4321/auth/callback',
      scope: 'openid profile email offline_access resource.invoke chatgpt.tokens.use.direct',
      resource: 'https://api.openai.com/v1',
      code_challenge_method: 'S256',
    });
    expect(page.searchParams.get('ext_agent_host_id')).toMatch(/^urn:uuid:/);
    expect(loopback.listen).toHaveBeenLastCalledWith({ state: page.searchParams.get('state') });
    const { form } = sent('/oauth/token')[0] as Call;
    expect(form).toMatchObject({
      grant_type: 'authorization_code',
      client_id: 'oaiapp_1',
      code: 'c0de',
      redirect_uri: 'http://127.0.0.1:4321/auth/callback',
      resource: 'https://api.openai.com/v1',
    });
    const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(form.code_verifier));
    expect(page.searchParams.get('code_challenge')).toBe(Buffer.from(hash).toString('base64url'));

    const later = await open();
    expect([later.connected, later.email]).toEqual([true, 'zoë@example.com']);
    expect(await later.token()).toBe('access1');
  });

  test('talks to OpenAI only when the app is back on the screen', async () => {
    // Android refuses the network to an app that is behind another one, here the browser.
    const back = new Promise<void>((done) => {
      comeOnScreen = done;
    });
    onScreen = () => back;
    const account = await open();
    const connecting = account.connect();
    await vi.waitFor(() => expect(loopback.open).toHaveBeenCalled());
    await new Promise((done) => setTimeout(done, 20));
    expect(sent('/oauth/token')).toEqual([]);
    comeOnScreen();
    await connecting;
    expect(account.connected).toBe(true);
  });
  describe('when the network is not back yet', () => {
    beforeEach(() => vi.useFakeTimers());
    afterEach(() => vi.useRealTimers());
    /** Refuses the network this many times. */
    const refuse = (times: number) => {
      const works = fetch;
      const tries = vi.fn(async (...args: Parameters<typeof fetch>) => {
        if (tries.mock.calls.length <= times) throw new TypeError('Failed to fetch');
        return works(...args);
      });
      vi.stubGlobal('fetch', tries);
      return tries;
    };
    test('tries again for a while, with the same code', async () => {
      const tries = refuse(3);
      const account = await open();
      const connecting = account.connect();
      await vi.waitFor(() => expect(tries).toHaveBeenCalled());
      await vi.advanceTimersByTimeAsync(15_000);
      await connecting;
      expect(account.connected).toBe(true);
      expect(tries).toHaveBeenCalledTimes(4);
      expect(sent('/oauth/token')[0]?.form.code).toBe('c0de');
    });
    test('says so in the end', async () => {
      const tries = refuse(1000);
      const account = await open();
      const failed = expect(account.connect()).rejects.toMatchObject({ problem: 'offline' });
      await vi.waitFor(() => expect(tries).toHaveBeenCalled());
      await vi.advanceTimersByTimeAsync(20_000);
      await failed;
      expect(account.connected).toBe(false);
    });
    test('does not ask again when OpenAI said no', async () => {
      openai['/oauth/token'] = () => ({ status: 400, json: { error: 'invalid_grant' } });
      await expect((await open()).connect()).rejects.toMatchObject({ problem: 'signin' });
      expect(sent('/oauth/token')).toHaveLength(1);
    });
  });

  test.each([
    ['the person said no', { error: 'access_denied' }, /did not allow/i],
    ['the answer belongs to another attempt', { state: 'other', code: 'x' }, /try again/i],
  ])('fails when %s', async (_, query, message) => {
    comeBack = (p) => ({ state: p.searchParams.get('state') ?? '', ...query }) as Record<string, string>;
    const account = await open();
    await expect(account.connect()).rejects.toThrow(message);
    expect(account.connected).toBe(false);
    expect(sent('/oauth/token')).toEqual([]);
  });
  test('fails when the identity is not meant for JRNL', async () => {
    openai['/oauth/token'] = () => ({ json: tokens(1, { aud: 'somebody else' }) });
    const account = await open();
    await expect(account.connect()).rejects.toThrow();
    expect(account.connected).toBe(false);
  });
  test('fails when using the plan was not allowed', async () => {
    openai['/oauth/token'] = () => ({ json: { ...tokens(1), scope: 'openid email' } });
    await expect((await open()).connect()).rejects.toThrow(/plan/);
  });
});

describe('the connection', () => {
  test('is renewed when it runs out, once for everybody who asks', async () => {
    const account = await open();
    await account.connect();
    clock.tick(3_590_000);
    expect(await Promise.all([account.token(), account.token()])).toEqual(['access2', 'access2']);
    expect(sent('/oauth/token')).toHaveLength(2);
    expect(sent('/oauth/token')[1]?.form).toEqual({
      grant_type: 'refresh_token',
      client_id: 'oaiapp_1',
      refresh_token: 'refresh1',
      resource: 'https://api.openai.com/v1',
    });
    clock.tick(3_600_000);
    await (await open()).token();
    expect(sent('/oauth/token')[2]?.form.refresh_token).toBe('refresh2');
  });
  test('asks to connect again when it was withdrawn, and then knows who it is', async () => {
    const account = await open();
    await account.connect();
    clock.tick(3_600_000);
    const works = openai['/oauth/token'];
    openai['/oauth/token'] = () => ({ status: 400, json: { error: 'invalid_grant' } });
    await expect(account.token()).rejects.toMatchObject({ problem: 'signin' });
    expect(account.connected).toBe(false);
    if (works) openai['/oauth/token'] = works;
    comeBack = (p) => ({ code: 'c', state: p.searchParams.get('state') ?? '' });
    await account.connect();
    expect(Object.fromEntries(page.searchParams)).toMatchObject({
      client_id: 'oaiapp_1',
      login_hint: 'zoë@example.com',
    });
    expect(page.searchParams.get('id_token_hint')).toMatch(/^x\./);
    expect(page.searchParams.has('agent_name_hint')).toBe(false);
    expect(account.connected).toBe(true);
  });
  test.each([403, 404, 408, 500])('survives an answer %s that says nothing about it', async (status) => {
    const account = await open();
    await account.connect();
    clock.tick(3_600_000);
    openai['/oauth/token'] = () => ({ status, json: {} });
    await expect(account.token()).rejects.toMatchObject({ problem: 'failed' });
    expect(account.connected).toBe(true);
  });
  test('stays away when it was disconnected during a renewal', async () => {
    const account = await open();
    await account.connect();
    clock.tick(3_600_000);
    const renewing = account.token();
    await account.disconnect();
    await expect(renewing).rejects.toMatchObject({ problem: 'signin' });
    expect(account.connected).toBe(false);
    expect(sent('/oauth/revoke').map((c) => c.form.token)).toContain('refresh2');
  });
  test('survives being offline', async () => {
    const account = await open();
    await account.connect();
    clock.tick(3_600_000);
    vi.stubGlobal('fetch', async () => {
      throw new TypeError('Failed to fetch');
    });
    await expect(account.token()).rejects.toMatchObject({ problem: 'offline' });
    expect(account.connected).toBe(true);
  });
  test('disconnecting tells OpenAI and forgets who it was', async () => {
    const account = await open();
    await account.connect();
    await account.disconnect();
    expect(sent('/oauth/revoke')[0]?.form).toMatchObject({ token: 'refresh1', client_id: 'oaiapp_1' });
    expect([account.connected, account.email]).toEqual([false, null]);
    expect(storage.data.get('chatgpt')).not.toMatch(/access|refresh|example/);
  });
});

describe('asking', () => {
  const request = () => ({
    instructions: 'Be Jurno',
    messages: [{ role: 'user' as const, content: 'Hi' }],
    signal: new AbortController().signal,
  });
  const ready = async () => {
    const account = await open();
    await account.connect();
    return new ChatGptModel(account, storage);
  };
  const ask = async (model: ChatGptModel) => {
    let text = '';
    await model.answer(request(), (t) => {
      text += t;
    });
    return text;
  };

  test('streams the answer, with the first model in the list and without keeping it at OpenAI', async () => {
    expect(await ask(await ready())).toBe('Héllo');
    expect(sent('/v1/responses')[0]).toMatchObject({
      auth: 'Bearer access1',
      json: {
        model: 'big',
        instructions: 'Be Jurno',
        input: [{ role: 'user', content: 'Hi' }],
        store: false,
        stream: true,
        reasoning: { effort: 'low' }, // or it thinks for a long time first
      },
    });
  });
  test('a model that does not take that thinks at its own pace, and is not asked for it again', async () => {
    const model = await ready();
    const works = openai['/v1/responses'];
    openai['/v1/responses'] = (call) =>
      call.json?.reasoning
        ? { status: 400, json: { error: { message: 'Unsupported', param: 'reasoning.effort' } } }
        : (works?.(call) ?? {});
    expect(await ask(model)).toBe('Héllo');
    expect(await ask(model)).toBe('Héllo');
    expect(sent('/v1/responses').map((c) => 'reasoning' in (c.json ?? {}))).toEqual([true, false, false]);
  });
  test('another mistake in the request is not tried again', async () => {
    openai['/v1/responses'] = () => ({ status: 400, json: { error: { message: 'Bad', param: 'input' } } });
    await expect(ask(await ready())).rejects.toThrow(/Bad/);
    expect(sent('/v1/responses')).toHaveLength(1);
  });
  test('uses the model that was chosen', async () => {
    const model = await ready();
    expect(await model.list()).toEqual([
      { id: 'big', name: 'Big' },
      { id: 'small', name: 'Small' },
    ]);
    await model.choose('small');
    await ask(model);
    expect(sent('/v1/responses')[0]?.json?.model).toBe('small');
    expect(await model.chosen()).toBe('small');
  });
  test('tries once more with a new token when the old one is refused', async () => {
    const model = await ready();
    const works = openai['/v1/responses'];
    openai['/v1/responses'] = (call) =>
      call.auth === 'Bearer access1' ? { status: 401, json: { detail: 'no' } } : (works?.(call) ?? {});
    expect(await ask(model)).toBe('Héllo');
  });

  const error = (code: string) => ({ error: { code, message: 'Technical words' } });
  test.each([
    [429, 'subscription_sharing_usage_limit_exceeded', 'limit', /plan/],
    [403, 'subscription_sharing_user_not_eligible', 'failed', /Plus or Pro/],
    [500, 'odd', 'failed', /Technical words/],
  ])('explains error %s %s', async (status, code, problem, message) => {
    openai['/v1/responses'] = () => ({ status, json: error(code) });
    const model = await ready();
    await expect(ask(model)).rejects.toMatchObject({ problem, message: expect.stringMatching(message) });
  });
  test('a refusal is an answer too', async () => {
    openai['/v1/responses'] = () => ({
      sse: [{ type: 'response.refusal.delta', delta: 'I cannot help' }, { type: 'response.completed' }],
    });
    expect(await ask(await ready())).toBe('I cannot help');
  });
  describe('when the page may not read what OpenAI answers', () => {
    const viaPage = () => calls.length;
    /** Android's own way out: gives the body as text, or as an object when it is JSON. */
    let android: ReturnType<typeof vi.fn<(o: HttpRequest) => Promise<{ status: number; data: unknown }>>>;
    let blocked: string[];
    const readyWithAndroid = async () => {
      const account = await open();
      await account.connect();
      calls = [];
      const page = globalThis.fetch;
      vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
        const res = await page(url, init);
        if (blocked.some((end) => url.endsWith(end))) throw new TypeError('Failed to fetch');
        return res;
      });
      return new ChatGptModel(account, storage, { request: android });
    };
    beforeEach(() => {
      blocked = ['/v1/models', '/v1/responses'];
      android = vi.fn(async ({ url, headers, data }: HttpRequest) => {
        const key = Object.keys(openai).find((k) => url.endsWith(k)) ?? '';
        const call = {
          url,
          auth: headers.Authorization ?? null,
          form: {},
          json: data ? JSON.parse(data) : null,
        };
        const { status = 200, json, sse } = openai[key]?.(call) ?? {};
        return { status, data: sse ? sse.map((e) => `data: ${JSON.stringify(e)}`).join('\n\n') : json };
      });
    });

    test('Android asks instead, and from then on right away', async () => {
      const model = await readyWithAndroid();
      expect(await ask(model)).toBe('Héllo');
      expect(viaPage()).toBe(1); // only the list: a question that is asked twice counts twice
      expect(android.mock.calls.map(([o]) => [o.method, o.url, o.headers.Authorization])).toEqual([
        ['GET', 'https://api.openai.com/v1/models', 'Bearer access1'],
        ['POST', 'https://api.openai.com/v1/responses', 'Bearer access1'],
      ]);
      expect(android.mock.lastCall?.[0].headers['Content-Type']).toBe('application/json');
      expect(JSON.parse(android.mock.lastCall?.[0].data ?? '')).toMatchObject({ model: 'big', stream: true });
    });
    test('Android is left alone when the page gets its answer', async () => {
      blocked = [];
      expect(await ask(await readyWithAndroid())).toBe('Héllo');
      expect(android).not.toHaveBeenCalled();
    });
    test('an error is explained as always, and a refused token is renewed', async () => {
      const model = await readyWithAndroid();
      const works = openai['/v1/models'];
      openai['/v1/models'] = (call) =>
        call.auth === 'Bearer access1' ? { status: 401, json: { detail: 'no' } } : (works?.(call) ?? {});
      openai['/v1/responses'] = () => ({
        status: 403,
        json: error('subscription_sharing_user_not_eligible'),
      });
      await expect(ask(model)).rejects.toThrow(/Plus or Pro/);
    });
    test('says what Android ran into when that does not work either', async () => {
      const model = await readyWithAndroid();
      android.mockRejectedValueOnce(Object.assign(new Error('x'), { code: 'UnknownHostException' }));
      await expect(model.list()).rejects.toMatchObject({
        problem: 'offline',
        message: 'There is no connection. (UnknownHostException)',
      });
    });
    test('an answer can be stopped while Android waits for it', async () => {
      const model = await readyWithAndroid();
      await model.list();
      android.mockReturnValueOnce(new Promise(() => {}));
      const stop = new AbortController();
      const answer = model.answer({ ...request(), signal: stop.signal }, () => {});
      await vi.waitFor(() => expect(android).toHaveBeenCalledTimes(2));
      stop.abort();
      await expect(answer).rejects.toMatchObject({ name: 'AbortError' });
    });
  });
  test.each([{ models: [] }, { data: [] }])(
    'without models it says so, and looks again the next time',
    async (json) => {
      const model = await ready();
      const works = openai['/v1/models'];
      openai['/v1/models'] = () => ({ json });
      await expect(model.chosen()).rejects.toThrow(/no model for this plan/);
      if (works) openai['/v1/models'] = works;
      expect(await model.chosen()).toBe('big');
    },
  );
  test('another account has its own models', async () => {
    const account = await open();
    await account.connect();
    const model = new ChatGptModel(account, storage);
    await model.list();
    await account.disconnect();
    openai['/v1/models'] = () => ({
      json: { models: [{ slug: 'other', display_name: 'Other', visibility: 'list' }] },
    });
    await account.connect();
    expect(await model.chosen()).toBe('other');
  });
  test('an error halfway is one too', async () => {
    openai['/v1/responses'] = () => ({
      sse: [{ type: 'response.failed', response: error('subscription_sharing_usage_limit_exceeded') }],
    });
    await expect(ask(await ready())).rejects.toMatchObject({ problem: 'limit' });
  });
  test('an answer that just stops is not complete', async () => {
    openai['/v1/responses'] = () => ({ sse: [{ type: 'response.output_text.delta', delta: 'You' }] });
    await expect(ask(await ready())).rejects.toThrow(/broke off/);
  });
});
