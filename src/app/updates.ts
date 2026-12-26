import type { Clock, Storage } from './ports';

const DAY = 86_400_000;
const numbers = (version: string) => /^v?(\d+)\.(\d+)\.(\d+)$/.exec(version)?.slice(1).map(Number);

export function isNewer(candidate: string, current: string): boolean {
  const [a, b] = [numbers(candidate), numbers(current)];
  if (!a || !b) return false;
  const i = a.findIndex((n, k) => n !== b[k]);
  return i >= 0 && (a[i] as number) > (b[i] as number);
}

/** Knows whether there is a newer version. Asks GitHub at most once a day by itself. */
export class Updates {
  constructor(
    private readonly current: string,
    private readonly latestTag: () => Promise<string>,
    private readonly storage: Storage,
    private readonly clock: Clock,
  ) {}

  /** The newer version, or null. Only rejects when the person asked. */
  async check(asked = false): Promise<string | null> {
    let seen = await this.storage.get<{ tag: string; at: number }>('update');
    if (asked || !seen || Math.abs(this.clock.now() - seen.at) > DAY) {
      try {
        seen = { tag: await this.latestTag(), at: this.clock.now() };
        await this.storage.set('update', seen);
      } catch (e) {
        if (asked) throw e;
      }
    }
    return seen && isNewer(seen.tag, this.current) ? seen.tag.replace(/^v/, '') : null;
  }
}
