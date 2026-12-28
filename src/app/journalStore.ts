import { complete, emptyJournal, type Journal, purgeBin } from '../domain/journal';
import { merge } from '../domain/merge';
import type { Clock, Storage } from './ports';

/** The journal in memory and on this device. Every change is written at once. */
export class JournalStore {
  /** What Drive and this device had in common after the last sync; null before the first one. */
  base: Journal | null;
  journal: Journal;
  private saving: Promise<void> = Promise.resolve();
  private readonly listeners = new Set<() => void>();

  private constructor(
    private readonly storage: Storage,
    private readonly clock: Clock,
    saved: { journal: Journal; base: Journal | null },
  ) {
    this.journal = saved.journal;
    this.base = saved.base;
  }

  static async open(storage: Storage, clock: Clock): Promise<JournalStore> {
    const saved = await storage.get<{ journal: Journal; base: Journal | null }>('journal');
    const store = new JournalStore(storage, clock, {
      journal: complete(saved?.journal ?? emptyJournal()),
      base: saved?.base ?? null,
    });
    await store.change((doc, now) => purgeBin(doc, now));
    return store;
  }

  /** The change itself happens at once; this resolves when it is on the disk. When that fails, the change stays in memory and goes along with the next save. */
  async change(fn: (doc: Journal, now: number) => Journal): Promise<void> {
    const next = fn(this.journal, this.clock.now());
    return next === this.journal ? this.saving : this.put(next, this.base);
  }

  /** Take over the outcome of a sync that started from `sent`. Anything written since then is kept. */
  adopt(sent: Journal, merged: Journal): Promise<void> {
    return this.put(this.journal === sent ? merged : merge(sent, this.journal, merged), merged);
  }

  /** The next sync will be with another account: nothing is shared yet. */
  forgetBase(): Promise<void> {
    return this.put(this.journal, null);
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private put(journal: Journal, base: Journal | null): Promise<void> {
    this.journal = journal;
    this.base = base;
    this.saving = this.saving
      .catch(() => {})
      .then(() => this.storage.set('journal', { journal: this.journal, base: this.base }));
    for (const listener of this.listeners) listener();
    return this.saving;
  }
}
