import { describe, expect, test } from 'vitest';
import { DriveApi } from '../../src/platform/driveApi';

type Call = { url: string; init: RequestInit };
function api(...answers: (Response | Error)[]) {
  const calls: Call[] = [];
  const cleared: string[] = [];
  let n = 0;
  const drive = new DriveApi(
    { token: async () => `t${++n}`, clear: async (t) => void cleared.push(t) },
    async (url, init) => {
      calls.push({ url: String(url), init: init ?? {} });
      const a = answers.shift();
      if (!a || a instanceof Error) throw a ?? new Error('no answer left');
      return a;
    },
  );
  return { drive, calls, cleared };
}
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const auth = (c?: Call) => new Headers(c?.init.headers).get('authorization');

describe('Google Drive', () => {
  test('lists all files, page by page, leaving out the bin', async () => {
    const f = (id: string) => ({ id, name: id, createdTime: '2026', appProperties: { jrnl: 'data' } });
    const { drive, calls } = api(
      json({ files: [f('a')], nextPageToken: 'next' }),
      json({ files: [{ id: 'b', name: 'b', createdTime: '2027' }] }),
    );
    expect(await drive.list()).toEqual([
      { id: 'a', name: 'a', createdTime: '2026', props: { jrnl: 'data' } },
      { id: 'b', name: 'b', createdTime: '2027', props: {} },
    ]);
    expect(new URL(calls[0]?.url ?? '').searchParams.get('q')).toBe('trashed = false');
    expect(new URL(calls[1]?.url ?? '').searchParams.get('pageToken')).toBe('next');
    expect(auth(calls[1])).toBe('Bearer t1');
  });

  test('sends a file with its details in one go, whatever is in the text', async () => {
    const { drive, calls } = api(json({ id: 'new' }));
    const id = await drive.create({
      name: 'Môre.txt',
      parent: 'dir',
      props: { jrnl: 'chapter' },
      type: 'text/plain',
      body: 'Ek’s hier\r\n--x--',
    });
    expect(id).toBe('new');
    const { url, init } = calls[0] as Call;
    expect(url).toContain('/upload/drive/v3/files?uploadType=multipart');
    const boundary = /boundary=(.+)$/.exec(new Headers(init.headers).get('content-type') ?? '')?.[1];
    const parts = String(init.body).split(`--${boundary}`);
    expect(parts).toHaveLength(4);
    expect(JSON.parse(parts[1]?.split('\r\n\r\n')[1] ?? '')).toEqual({
      name: 'Môre.txt',
      parents: ['dir'],
      appProperties: { jrnl: 'chapter' },
    });
    expect(parts[2]).toContain('text/plain; charset=UTF-8\r\n\r\nEk’s hier\r\n--x--');
  });

  test('gets new access once when the old one ran out', async () => {
    const { drive, calls, cleared } = api(json({}, 401), new Response('words'));
    expect(await drive.read('a')).toBe('words');
    expect(cleared).toEqual(['t1']);
    expect(calls.map(auth)).toEqual(['Bearer t1', 'Bearer t2']);
  });

  test.each([
    [new TypeError('Failed to fetch'), 'offline'],
    [json({}, 500), 'failed'],
    [json({ error: { errors: [{ reason: 'storageQuotaExceeded' }] } }, 403), 'failed'],
  ])('reports trouble as something the app understands', async (answer, problem) => {
    await expect(api(answer).drive.list()).rejects.toMatchObject({ problem });
  });

  test('says when the Drive is full', async () => {
    const full = json({ error: { errors: [{ reason: 'storageQuotaExceeded' }] } }, 403);
    await expect(api(full).drive.trash('a')).rejects.toThrow(/full/);
  });

  test('knows whose Drive it is', async () => {
    expect(await api(json({ user: { emailAddress: 'me@example.com' } })).drive.email()).toBe(
      'me@example.com',
    );
  });
});
