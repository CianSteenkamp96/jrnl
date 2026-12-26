import type { Clock, DriveFile, DriveFiles, Storage } from '../../src/app/ports';

export class FakeClock implements Clock {
  time = new Date(2026, 11, 26, 12).getTime();
  now = () => this.time;
  tick(ms: number) {
    this.time += ms;
  }
}

export class MemoryStorage implements Storage {
  readonly data = new Map<string, string>();
  fail = false;
  async get<T>(key: string) {
    const v = this.data.get(key);
    return v === undefined ? undefined : (JSON.parse(v) as T);
  }
  async set(key: string, value: unknown) {
    if (this.fail) throw new Error('The disk is full');
    this.data.set(key, JSON.stringify(value));
  }
}

type Stored = DriveFile & { parent: string | null; body: string; trashed: boolean; folder: boolean };
/** Google Drive in memory. `hook` runs before each call, to fail or to change something halfway. */
export class FakeDrive implements DriveFiles {
  files: Stored[] = [];
  calls: string[] = [];
  hook: (call: string) => void | Promise<void> = () => {};
  private count = 0;

  private async called(name: string) {
    await this.hook(name);
    this.calls.push(name);
  }
  private file(id: string) {
    const f = this.files.find((x) => x.id === id && !x.trashed);
    if (!f) throw new Error('404');
    return f;
  }
  private put(f: Omit<Stored, 'id' | 'createdTime' | 'trashed'>) {
    this.count++;
    const id = `f${this.count}`;
    this.files.push({ ...f, id, createdTime: new Date(this.count * 1000).toISOString(), trashed: false });
    return id;
  }
  async list() {
    await this.called('list');
    const hidden = (f: Stored): boolean =>
      f.trashed || this.files.some((p) => p.id === f.parent && hidden(p));
    return this.files
      .filter((f) => !hidden(f))
      .map(({ id, name, props, createdTime }) => ({ id, name, props, createdTime }));
  }
  async read(id: string) {
    await this.called('read');
    return this.file(id).body;
  }
  async createFolder(name: string, props: Record<string, string>) {
    await this.called('createFolder');
    return this.put({ name, props, parent: null, body: '', folder: true });
  }
  async create(f: { name: string; parent: string; props: Record<string, string>; body: string }) {
    await this.called(`create ${f.name}`);
    return this.put({ name: f.name, parent: f.parent, props: f.props, body: f.body, folder: false });
  }
  async update(id: string, f: { name: string; props: Record<string, string>; body: string }) {
    await this.called(`update ${f.name}`);
    Object.assign(this.file(id), { name: f.name, props: f.props, body: f.body });
  }
  async trash(id: string) {
    await this.called('trash');
    this.file(id).trashed = true;
  }
  /** What a person sees in the JRNL folder. */
  visible() {
    return Object.fromEntries(this.files.filter((f) => !f.trashed && !f.folder).map((f) => [f.name, f.body]));
  }
}
