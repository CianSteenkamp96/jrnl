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
}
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
 * The optional password on the app. It keeps people out of the app; it does not encrypt the journal
 * (see docs/decisions/0004-app-lock.md).
 */
export class AppLock {
  locked: boolean;
  private leftAt: number | null = null;

  private constructor(
    private readonly storage: Storage,
    private readonly clock: Clock,
    private readonly iterations: number,
    private saved: Saved | null,
  ) {
    this.locked = saved !== null;
  }

  static async open(storage: Storage, clock: Clock, { iterations = 310_000 } = {}): Promise<AppLock> {
    return new AppLock(storage, clock, iterations, (await storage.get<Saved | null>('lock')) ?? null);
  }

  get isOn() {
    return this.saved !== null;
  }
  get fingerprint() {
    return this.saved?.fingerprint ?? false;
  }
  get afterMs() {
    return this.saved?.afterMs ?? 60_000;
  }

  private save(saved: Saved | null) {
    this.saved = saved;
    return this.storage.set('lock', saved);
  }

  /** Set the password, or a new one. */
  async turnOn(password: string): Promise<void> {
    if ([...password].length < 4) throw new Error('Use at least four characters.');
    const salt = hex(crypto.getRandomValues(new Uint8Array(16)));
    const hash = await derive(password, salt, this.iterations);
    const { afterMs, fingerprint } = this;
    await this.save({
      salt,
      hash,
      iterations: this.iterations,
      afterMs,
      fingerprint,
      wrong: 0,
      waitUntil: 0,
    });
  }

  async set(change: { afterMs?: number; fingerprint?: boolean }): Promise<void> {
    if (this.saved) await this.save({ ...this.saved, ...change });
  }

  private async attempt(password: string): Promise<Attempt> {
    const s = this.saved;
    if (!s) return { ok: true };
    const waitMs = Math.min(WAIT, s.waitUntil - this.clock.now());
    if (waitMs > 0) return { ok: false, waitMs };
    if ((await derive(password, s.salt, s.iterations)) === s.hash) {
      if (s.wrong) await this.save({ ...s, wrong: 0, waitUntil: 0 });
      return { ok: true };
    }
    const wrong = s.wrong + 1;
    const wait = wrong % TRIES === 0 ? WAIT : 0;
    await this.save({ ...s, wrong, waitUntil: wait ? this.clock.now() + wait : 0 });
    return { ok: false, waitMs: wait };
  }

  async unlock(password: string): Promise<Attempt> {
    const result = await this.attempt(password);
    if (result.ok) this.locked = false;
    return result;
  }

  unlockedByFingerprint() {
    if (this.fingerprint) this.locked = false;
  }

  async turnOff(password: string): Promise<Attempt> {
    const result = await this.attempt(password);
    if (result.ok) {
      await this.save(null);
      this.locked = false;
    }
    return result;
  }

  lockNow() {
    this.locked = this.isOn;
  }

  /** The person went to another app or switched the screen off. */
  left() {
    this.leftAt ??= this.clock.now();
    if (this.afterMs === 0) this.lockNow();
  }
  returned() {
    const away = this.leftAt === null ? 0 : this.clock.now() - this.leftAt;
    this.leftAt = null;
    if (away < 0 || away >= this.afterMs) this.lockNow();
  }
}
