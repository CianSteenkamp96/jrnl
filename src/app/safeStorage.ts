import type { Storage } from './ports';

const LATER = 5000;

/**
 * Keeps every value in two places. Android may clear the web view's database when the phone runs out of
 * space, and it does not grant a request to spare it (navigator.storage.persist). It never clears an app's own files.
 */
export class SafeStorage implements Storage {
  /** Values that are not in the second place yet. */
  private readonly waiting = new Map<string, unknown>();
  private timer: ReturnType<typeof setTimeout> | undefined;
  private flushing: Promise<void> = Promise.resolve();

  constructor(
    private readonly main: Storage,
    private readonly copy: Storage,
  ) {}

  async get<T>(key: string): Promise<T | undefined> {
    const value = await this.main.get<T>(key);
    if (value !== undefined) return value;
    const saved = await this.copy.get<T>(key).catch(() => undefined);
    if (saved !== undefined) await this.main.set(key, saved);
    return saved;
  }

  async set(key: string, value: unknown): Promise<void> {
    await this.main.set(key, value);
    this.waiting.set(key, value);
    this.timer ??= setTimeout(() => void this.flush(), LATER);
  }

  /** Bring the second place up to date now. Never rejects; what did not work is tried again next time. */
  flush(): Promise<void> {
    clearTimeout(this.timer);
    this.timer = undefined;
    this.flushing = this.flushing.then(async () => {
      for (const [key, value] of [...this.waiting]) {
        try {
          await this.copy.set(key, value);
          if (this.waiting.get(key) === value) this.waiting.delete(key);
        } catch (e) {
          console.error('The second copy could not be written', e);
        }
      }
    });
    return this.flushing;
  }
}
