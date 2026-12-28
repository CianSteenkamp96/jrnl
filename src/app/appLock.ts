import type { Clock, Storage } from './ports';

interface Saved {
  salt: string;
  hash: string;
  iterations: number;
  afterMs: number;
  fingerprint: boolean;
  wrong: number;
  /** No tries before this moment. */
  waitUntil: number;
  /** Does it lock the app? Older versions did not say so: then it does. */
  app?: boolean;
  /** The chapters that it locks. */
  chapters?: string[];
}
/** What the password can lock. */
export type Lockable = 'app' | { chapter: string };
export type Attempt = { ok: true } | { ok: false; waitMs: number };

const TRIES = 5;
const WAIT = 30_000;
const hex = (bytes: Uint8Array) => [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');
const unhex = (text: string) => Uint8Array.from(text.match(/../g) ?? [], (b) => Number.parseInt(b, 16));

async function derive(password: string, salt: string, iterations: number): Promise<string> {
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(password.normalize()),
    'PBKDF2',
    false,
    ['deriveBits'],
  );
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', hash: 'SHA-256', salt: unhex(salt), iterations },
    key,
    256,
  );
  return hex(new Uint8Array(bits));
}

/**
 * The optional password: one for the app and for single chapters, each of which can be locked or not. There is a
 * password as long as something is locked with it. It keeps people out; it does not encrypt the journal
 * (see docs/decisions/0004-app-lock.md). Whoever turns a lock off or opens something must have proved who they are.
 */
export class AppLock {
  /** The whole app is locked now. */
  locked: boolean;
  /** Called with chapters that were open and are not any more. */
  onClosed: (chapterIds: string[]) => void = () => {};
  /** Locked chapters that may be read now. */
  private readonly open = new Set<string>();
  private leftAt: number | null = null;

  private constructor(
    private readonly storage: Storage,
    private readonly clock: Clock,
    private readonly iterations: number,
    private saved: Saved | null,
  ) {
    this.locked = this.isOn;
  }

  static async open(storage: Storage, clock: Clock, { iterations = 310_000 } = {}): Promise<AppLock> {
    return new AppLock(storage, clock, iterations, (await storage.get<Saved | null>('lock')) ?? null);
  }

  get hasPassword() {
    return this.saved !== null;
  }
  /** Is there a lock on the app itself? */
  get isOn() {
    return this.saved !== null && this.saved.app !== false;
  }
  get fingerprint() {
    return this.saved?.fingerprint ?? false;
  }
  get afterMs() {
    return this.saved?.afterMs ?? 60_000;
  }
  private get chapters() {
    return this.saved?.chapters ?? [];
  }
  get locksChapters() {
    return this.chapters.length > 0;
  }
  /** Is there a lock on this chapter, open or not? */
  isLocked(chapterId: string) {
    return this.chapters.includes(chapterId);
  }
  /** Does this chapter need the password now? */
  isClosed(chapterId: string) {
    return this.isLocked(chapterId) && !this.open.has(chapterId);
  }
  /** Is there something that must not be seen in the list of recent apps? */
  get hides() {
    return this.isOn || this.open.size > 0;
  }

  private save(saved: Saved | null) {
    const inUse = saved && (saved.app !== false || saved.chapters?.length);
    this.saved = inUse ? saved : null;
    return this.storage.set('lock', this.saved);
  }

  /** The first lock also sets the password; after that there is only that one. */
  async turnOn(what: Lockable, password?: string): Promise<void> {
    if (this.saved) return this.add(what, this.saved);
    if (password === undefined) throw new Error('A password is needed.');
    if ([...password].length < 4) throw new Error('Use at least four characters.');
    const salt = hex(crypto.getRandomValues(new Uint8Array(16)));
    const hash = await derive(password, salt, this.iterations);
    const { iterations, afterMs, fingerprint } = this;
    const first = { salt, hash, iterations, afterMs, fingerprint, wrong: 0, waitUntil: 0 };
    try {
      await this.add(what, { ...first, app: false, chapters: [] });
    } catch (e) {
      this.saved = null; // or it would lock with a password that somebody thinks was refused
      this.open.clear();
      throw e;
    }
  }
  private add(what: Lockable, saved: Saved) {
    const { app = true, chapters = [] } = saved;
    if (what === 'app') return this.save({ ...saved, app: true });
    this.open.add(what.chapter);
    return this.save({ ...saved, app, chapters: [...new Set([...chapters, what.chapter])] });
  }

  async turnOff(what: Lockable): Promise<void> {
    if (!this.saved) return;
    if (what === 'app') {
      this.locked = false;
      return this.save({ ...this.saved, app: false });
    }
    this.open.delete(what.chapter);
    const chapters = this.chapters.filter((id) => id !== what.chapter);
    return this.save({ ...this.saved, app: this.isOn, chapters });
  }

  /** Chapters that no longer exist need no lock. */
  async forget(isGone: (chapterId: string) => boolean): Promise<void> {
    for (const chapter of this.chapters.filter(isGone)) await this.turnOff({ chapter });
  }

  async set(change: { afterMs?: number; fingerprint?: boolean }): Promise<void> {
    if (this.saved) await this.save({ ...this.saved, ...change });
  }

  /** Is this the password? */
  async prove(password: string): Promise<Attempt> {
    const s = this.saved;
    if (!s) return { ok: true };
    const waitMs = Math.min(WAIT, s.waitUntil - this.clock.now());
    if (waitMs > 0) return { ok: false, waitMs };
    const ok = (await derive(password, s.salt, s.iterations)) === s.hash;
    const now = this.saved; // something else may have changed in the meantime
    if (!now) return { ok: true };
    if (ok) {
      if (now.wrong) await this.save({ ...now, wrong: 0, waitUntil: 0 });
      return { ok: true };
    }
    const wrong = now.wrong + 1;
    const time = this.clock.now();
    // Another try at the same moment may have started the wait already.
    const waitUntil = wrong % TRIES === 0 ? time + WAIT : now.waitUntil;
    await this.save({ ...now, wrong, waitUntil });
    return { ok: false, waitMs: Math.max(0, waitUntil - time) };
  }

  // ---------- opening, for who proved who they are

  unlock() {
    this.locked = false;
  }
  openChapter(chapterId: string) {
    if (this.isLocked(chapterId)) this.open.add(chapterId);
  }

  // ---------- closing

  /** Only these chapters are still in use; the others close. */
  keepOpen(chapterIds: Iterable<string>) {
    const used = new Set(chapterIds);
    const closed = [...this.open].filter((id) => !used.has(id));
    for (const id of closed) this.open.delete(id);
    if (closed.length) this.onClosed(closed);
  }

  /** With a lock on the app, a chapter behind it stays open: the same password would only be asked twice. */
  lockNow() {
    if (this.isOn) this.locked = true;
    else this.keepOpen([]);
  }

  /** The person went to another app or switched the screen off. Is it time to lock? */
  left(): boolean {
    this.leftAt ??= this.clock.now();
    return this.timeUp(this.afterMs === 0);
  }
  returned(): boolean {
    const away = this.leftAt === null ? 0 : this.clock.now() - this.leftAt;
    this.leftAt = null;
    return this.timeUp(away < 0 || away >= this.afterMs);
  }
  private timeUp(isUp: boolean) {
    if (!isUp || !this.saved) return false;
    this.lockNow();
    return true;
  }
}
