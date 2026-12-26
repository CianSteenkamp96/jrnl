import type { Journal } from '../domain/journal';
import type { Storage } from './ports';

/** How many times each device has written the data file, as far as the writer of that file knew. */
export type Seen = Record<string, number>;

interface Saved {
  device: string;
  /** How many times this device has written the data file. */
  count: number;
  /** What the data file held just before each of the last few times. */
  before: { count: number; journal: Journal }[];
}

/**
 * Google Drive lets two devices write the data file at the same moment, and then only keeps the last one. This
 * notices afterwards that a file was made without our last upload, and knows what both sides had before that.
 */
export class Uploads {
  private saved: Saved | null = null;

  constructor(private readonly storage: Storage) {}

  private async load(): Promise<Saved> {
    this.saved ??= (await this.storage.get<Saved>('uploads')) ?? {
      device: crypto.randomUUID(),
      count: 0,
      before: [],
    };
    return this.saved;
  }

  /** What we had in common with a file that missed an upload of ours, or null when it missed nothing. */
  async missed(seen: Seen): Promise<Journal | null> {
    const { device, before } = await this.load();
    return before.find((b) => b.count > (seen[device] ?? 0))?.journal ?? null;
  }

  /** What to write in the next version of a file that had `seen`. */
  async next(seen: Seen): Promise<Seen> {
    const { device, count } = await this.load();
    return { ...seen, [device]: count + 1 };
  }

  /** The file was written. `journal` is what it held before. */
  async done(journal: Journal): Promise<void> {
    const { device, count, before } = await this.load();
    await this.save({
      device,
      count: count + 1,
      before: [...before, { count: count + 1, journal }].slice(-3),
    });
  }

  /** What was missed is dealt with, or belongs to another account. */
  async forget(): Promise<void> {
    const saved = await this.load();
    if (saved.before.length) await this.save({ ...saved, before: [] });
  }

  private save(saved: Saved): Promise<void> {
    this.saved = saved;
    return this.storage.set('uploads', saved);
  }
}
