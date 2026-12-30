import { beforeEach, expect, test, vi } from 'vitest';
import { androidFetch, type Fetch } from '../../src/platform/androidFetch';
import type { StreamPlugin } from '../../src/platform/native';

type Start = Parameters<StreamPlugin['start']>[0];
class FakeStream {
  listeners: Record<string, (event: never) => void> = {};
  asked: Start[] = [];
  stopped: string[] = [];
  begin: (answer: { status: number }) => void = () => {};
  refuse: (e: unknown) => void = () => {};
  addListener = async (name: string, fn: (event: never) => void) => {
    this.listeners[name] = fn;
    return { remove: async () => {} };
  };
  start = (options: Start) => {
    this.asked.push(options);
    return new Promise<{ status: number }>((resolve, reject) => {
      this.begin = resolve;
      this.refuse = reject;
    });
  };
  stop = async ({ id }: { id: string }) => void this.stopped.push(id);
  private emit(name: string, event: object) {
    this.listeners[name]?.(event as never);
  }
  part(bytes: Uint8Array, id = this.asked.at(-1)?.id) {
    this.emit('part', { id, data: Buffer.from(bytes).toString('base64') });
  }
  end(problem?: string, id = this.asked.at(-1)?.id) {
    this.emit('end', { id, problem });
  }
}
let stream: FakeStream;
let get: Fetch;
beforeEach(() => {
  stream = new FakeStream();
  get = androidFetch(stream as unknown as StreamPlugin);
});
const GET = { method: 'GET', headers: { Authorization: 'x' } } as const;
const asked = (n = 1) => vi.waitFor(() => expect(stream.asked).toHaveLength(n));
const utf8 = (text: string) => new TextEncoder().encode(text);

test('gives each part when it comes, also when one ends in the middle of a letter', async () => {
  const answer = get('https://x/', { ...GET, method: 'POST', body: '{}' });
  await asked();
  expect(stream.asked[0]).toMatchObject({
    url: 'https://x/',
    method: 'POST',
    headers: GET.headers,
    body: '{}',
  });
  stream.begin({ status: 200 });
  const res = await answer;
  const reader = res.body?.getReader() as ReadableStreamDefaultReader<Uint8Array>;
  const whole = utf8('Zoë');
  stream.part(whole.slice(0, 3));
  expect((await reader.read()).value).toEqual(whole.slice(0, 3));
  stream.part(whole.slice(3));
  expect((await reader.read()).value).toEqual(whole.slice(3));
  stream.end();
  expect((await reader.read()).done).toBe(true);
});
test('parts that come before Android said how the answer begins are not lost', async () => {
  const answer = get('https://x/', GET);
  await asked();
  stream.part(utf8('{"error":'));
  stream.part(utf8('"full"}'));
  stream.end();
  stream.begin({ status: 429 });
  const res = await answer;
  expect([res.status, await res.json()]).toEqual([429, { error: 'full' }]);
});
test('two at the same time do not mix', async () => {
  const first = get('https://x/1', GET);
  await asked(1);
  stream.begin({ status: 200 });
  const second = get('https://x/2', GET);
  await asked(2);
  stream.begin({ status: 200 });
  const [a, b] = stream.asked.map((s) => s.id);
  stream.part(utf8('two'), b);
  stream.part(utf8('one'), a);
  stream.end(undefined, b);
  stream.end(undefined, a);
  expect(await (await first).text()).toBe('one');
  expect(await (await second).text()).toBe('two');
});
test('says what Android ran into', async () => {
  const answer = get('https://x/', GET);
  await asked();
  stream.refuse({ code: 'UnknownHostException' });
  await expect(answer).rejects.toMatchObject({
    problem: 'offline',
    message: 'There is no connection. (UnknownHostException)',
  });
});
test('an answer that breaks off is not complete', async () => {
  const answer = get('https://x/', GET);
  await asked();
  stream.begin({ status: 200 });
  stream.part(utf8('half'));
  const text = (await answer).text();
  stream.end('SocketException');
  await expect(text).rejects.toThrow(TypeError);
});
test('can be stopped before and while the answer comes in, and Android then stops too', async () => {
  for (const begun of [false, true]) {
    const stop = new AbortController();
    const answer = get('https://x/', { ...GET, signal: stop.signal });
    await asked(begun ? 2 : 1);
    let text: Promise<string> | null = null;
    if (begun) {
      stream.begin({ status: 200 });
      text = (await answer).text();
      stream.part(utf8('half'));
    }
    stop.abort();
    await expect(text ?? answer).rejects.toMatchObject({ name: 'AbortError' });
    expect(stream.stopped.at(-1)).toBe(stream.asked.at(-1)?.id);
    stream.part(utf8('too late'));
    stream.end('SocketException');
  }
  const stop = new AbortController();
  stop.abort();
  await expect(get('https://x/', { ...GET, signal: stop.signal })).rejects.toMatchObject({
    name: 'AbortError',
  });
  expect(stream.asked).toHaveLength(2);
});
test('stopping an answer that is complete does nothing', async () => {
  const stop = new AbortController();
  const answer = get('https://x/', { ...GET, signal: stop.signal });
  await asked();
  stream.begin({ status: 200 });
  stream.end();
  await (await answer).text();
  stop.abort();
  expect(stream.stopped).toEqual([]);
});
