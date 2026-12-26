import type { Storage } from './ports';

/** The journal is big and changes with every pause in typing, so it waits a little. The rest goes at once. */
const LATER: Record<string, number> = { journal: 5000 };
/** Where the second place lists the values that the first one could not write. */
const AHEAD = 'ahead';

/**
 * Keeps every value in two places. Android may clear the web view's database when the phone runs out of
 * space, and it does not grant a request to spare it (navigator.storage.persist). It never clears an app's own files.
 */
export class SafeStorage implements Storage {
  /** Values that are not in the second place yet. */
  private readonly waiting = new Map<string, unknown>();
  /** Values that the second place has, or that are waiting for it. */
  private readonly known = new Set<string>();
  /** Values that are newer in the second place, because the first one failed. */
  private ahead: Promise<Set<string>> | null = null;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private due = Number.POSITIVE_INFINITY;
  private flushing: Promise<void> = Promise.resolve();

  constructor(
    private readonly main: Storage,
    private readonly copy: Storage,
  ) {}

  private isAhead(): Promise<Set<string>> {
    this.ahead ??= this.copy.get<string[]>(AHEAD).then(
      (keys) => new Set(keys),
      () => new Set(),
    );
    return this.ahead;
  }
  private async setAhead(key: string, on: boolean) {
    const ahead = await this.isAhead();
    if (ahead.has(key) === on) return;
    if (on) ahead.add(key);
    else ahead.delete(key);
    this.waiting.set(AHEAD, [...ahead]);
    await this.flush(); // at once, or the wrong place would count after a restart
  }

  async get<T>(key: string): Promise<T | undefined> {
    const newer = (await this.isAhead()).has(key);
    const value = newer ? undefined : await this.main.get<T>(key);
    if (value !== undefined) {
      // The app may have been killed last time before the second place had this.
      if (!this.known.has(key)) this.copyLater(key, value);
      return value;
    }
    const saved = await this.copy.get<T>(key).catch(() => undefined);
    if (saved === undefined) return newer ? this.main.get<T>(key) : undefined;
    // When the first place still does not work, the value is at least here.
    await this.set(key, saved).catch(() => {});
    return saved;
  }

  async set(key: string, value: unknown): Promise<void> {
    this.copyLater(key, value);
    try {
      await this.main.set(key, value);
    } catch (e) {
      await this.setAhead(key, true);
      throw e;
    }
    await this.setAhead(key, false);
  }
  private copyLater(key: string, value: unknown) {
    this.known.add(key);
    this.waiting.set(key, value);
    const wait = LATER[key] ?? 0;
    if (wait >= this.due) return;
    clearTimeout(this.timer);
    this.due = wait;
    this.timer = setTimeout(() => void this.flush(), wait);
  }

  /** Bring the second place up to date now. Never rejects; what did not work is tried again next time. */
  flush(): Promise<void> {
    clearTimeout(this.timer);
    this.due = Number.POSITIVE_INFINITY;
    const write = async ([key, value]: [string, unknown]) => {
      try {
        await this.copy.set(key, value);
        if (this.waiting.get(key) === value) this.waiting.delete(key);
      } catch (e) {
        console.error('The second copy could not be written', e);
      }
    };
    this.flushing = this.flushing.then(async () => {
      const values = [...this.waiting];
      // All in one go: in the background, Android may stop the app before a second round.
      await Promise.all(values.filter(([key]) => key !== AHEAD).map(write));
      await Promise.all(values.filter(([key]) => key === AHEAD).map(write));
    });
    return this.flushing;
  }
}
