// The app in a browser, with a stand-in for the Android side: the same bridge that Capacitor uses,
// answered by the test instead of by Java.
import { test as base, expect, type Page } from '@playwright/test';

export interface FakeAndroid {
  /** Calls the app made, as 'Plugin.method' with the options. */
  calls: { name: string; options: Record<string, unknown> }[];
  /** What to answer; a function may throw { code }. Everything else answers {}. */
  answers: Record<string, (options: never) => unknown>;
  /** How many values are on their way to the disk. */
  writing: number;
  /** Send an event to the app. */
  emit(plugin: string, event: string, data?: unknown): void;
}
declare global {
  interface Window {
    android: FakeAndroid;
  }
}

const METHODS: Record<string, string[]> = {
  App: ['minimizeApp', 'getState'],
  Dictation: ['info', 'start', 'stop', 'offline', 'download'],
  DriveAuth: ['authorize', 'clear'],
  Guard: ['available', 'trust', 'check', 'hide'],
  Loopback: ['listen', 'open'],
  SharedText: ['take'],
  Stream: ['start', 'stop'],
  Updater: ['install'],
  WebUpdate: ['info', 'install', 'restart', 'ready'],
  Filesystem: ['writeFile', 'readFile'],
  Share: ['share'],
};

function install(methods: Record<string, string[]>) {
  const listeners: { plugin: string; event: string; fn: (data: unknown) => void }[] = [];
  const android: FakeAndroid = {
    calls: [],
    writing: 0,
    answers: {
      'App.getState': () => ({ isActive: true }),
      'Dictation.info': () => ({ available: true, auto: true }),
      'Dictation.offline': () => ({ state: 'ready' }),
      'Guard.available': () => ({ fingerprint: true }),
      'WebUpdate.info': () => ({ native: 'n1' }),
      // Through the page, so that a test can answer with page.route().
      'Stream.start': async ({ id, url, method, headers, body }: Record<string, string>) => {
        const res = await fetch(url as string, { method, headers: headers as never, body }).catch(() => {
          throw { code: 'UnknownHostException' };
        });
        const bytes = new Uint8Array(await res.arrayBuffer());
        const data = btoa(Array.from(bytes, (b) => String.fromCharCode(b)).join(''));
        setTimeout(() => {
          android.emit('Stream', 'part', { id, data });
          android.emit('Stream', 'end', { id });
        });
        return { status: res.status };
      },
      'Filesystem.writeFile': () => ({ uri: 'file:///cache/x' }),
    },
    emit: (plugin, event, data = {}) => {
      for (const l of listeners) if (l.plugin === plugin && l.event === event) l.fn(data);
    },
  };
  window.android = android;
  const put = IDBObjectStore.prototype.put;
  IDBObjectStore.prototype.put = function (...args) {
    android.writing++;
    for (const end of ['complete', 'abort']) this.transaction.addEventListener(end, () => android.writing--);
    return put.apply(this, args);
  };
  const rtype = 'promise';
  Object.assign(window, {
    CapacitorCustomPlatform: { name: 'android' },
    Capacitor: {
      PluginHeaders: Object.entries(methods).map(([name, list]) => ({
        name,
        methods: [
          ...list.map((m) => ({ name: m, rtype })),
          { name: 'addListener', rtype: 'callback' },
          { name: 'removeListener', rtype },
        ],
      })),
      nativePromise: async (plugin: string, method: string, options = {}) => {
        const name = `${plugin}.${method}`;
        if (method !== 'removeListener') android.calls.push({ name, options });
        return (await android.answers[name]?.(options as never)) ?? {};
      },
      nativeCallback: (
        plugin: string,
        _: string,
        { eventName }: { eventName: string },
        fn: (d: unknown) => void,
      ) => {
        listeners.push({ plugin, event: eventName, fn });
        return Promise.resolve(String(listeners.length));
      },
    },
  });
}

export class Phone {
  constructor(readonly page: Page) {}

  button = (name: string | RegExp) =>
    this.page.getByRole('button', { name, exact: typeof name === 'string' });
  tap = (name: string | RegExp) => this.button(name).click();
  /** Press and hold: Android's long press reaches the page as `contextmenu`, and here a right click does. */
  hold = (name: string | RegExp) => this.button(name).click({ button: 'right' });
  field = (name: string) => this.page.getByLabel(name, { exact: true });
  heading = (name: string) => this.page.getByRole('heading', { name, exact: true });

  async newChapter(title: string, color = 'Blue') {
    await this.tap('New chapter');
    await this.field('Title').fill(title);
    await this.page.getByRole('radio', { name: color }).click();
    await this.tap('Create');
    await expect(this.heading(title)).toBeVisible();
  }
  async write(text: string) {
    await this.tap('Write today');
    await this.field('Entry').pressSequentially(text);
    await this.tap('Done');
  }
  /** Run something on the Android side. */
  android<T, A>(fn: (arg: A) => T, arg?: A): Promise<Awaited<T>> {
    return this.page.evaluate(fn as never, arg as never) as Promise<Awaited<T>>;
  }
  emit(plugin: string, event: string, data: unknown = {}) {
    return this.page.evaluate(
      ([p, e, d]) => window.android.emit(p as string, e as string, d),
      [plugin, event, data],
    );
  }
  calls(name: string) {
    return this.page.evaluate(
      (n) => window.android.calls.filter((c) => c.name === n).map((c) => c.options),
      name,
    );
  }
  /** Start the app again. A test is quicker than the disk, so let it finish what the app began to write. */
  async restart() {
    const writing = () => this.page.evaluate(() => window.android.writing);
    await expect.poll(writing, { intervals: [5, 20, 50, 100] }).toBe(0);
    await this.page.reload();
  }
  /** Leave the app for a while and come back. */
  async away(ms: number) {
    await this.emit('App', 'pause');
    await this.emit('App', 'appStateChange', { isActive: false });
    await this.page.clock.fastForward(ms);
    await this.emit('App', 'appStateChange', { isActive: true });
  }
}

export const test = base.extend<{ phone: Phone }>({
  phone: async ({ page }, use) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    await page.clock.install({ time: new Date('2026-12-26T10:00:00+01:00') });
    await page.route(/^https:/, (route) => route.abort()); // tests never reach the real internet
    await page.addInitScript(install, METHODS);
    await page.goto('/');
    await expect(page.locator('main')).toBeVisible();
    await use(new Phone(page));
    expect(errors).toEqual([]);
  },
});
/** A small Google Drive behind the real web addresses. */
export async function fakeDrive(page: Page) {
  const files = new Map<string, { name: string; appProperties: Record<string, string>; body: string }>();
  await page.route('https://www.googleapis.com/**', async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const id = /\/files\/([^/]+)$/.exec(url.pathname)?.[1];
    if (url.pathname.endsWith('/about'))
      return route.fulfill({ json: { user: { emailAddress: 'me@example.com' } } });
    if (request.method() === 'GET' && id) return route.fulfill({ body: files.get(id)?.body ?? '' });
    if (request.method() === 'GET') {
      return route.fulfill({
        json: { files: [...files].map(([k, f]) => ({ id: k, createdTime: k, ...f, body: undefined })) },
      });
    }
    const data = request.postData() ?? '';
    const parts = data.startsWith('--')
      ? data.split(/\r\n--jrnl-[^\r]+/).map((p) => p.slice(p.indexOf('\r\n\r\n') + 4))
      : [data, ''];
    const key = id ?? `f${files.size + 1}`;
    files.set(key, { ...files.get(key), ...JSON.parse(parts[0] ?? '{}'), body: parts[1] ?? '' });
    return route.fulfill({ json: { id: key } });
  });
  return files;
}

export { expect };
