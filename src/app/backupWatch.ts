import type { DriveSync, SyncState } from './driveSync';
import type { JournalStore } from './journalStore';
import type { Clock } from './ports';
import type { Settings } from './settings';

/** Being without a connection for a while is normal. Longer than this is worth a warning. */
const LATE = 24 * 3_600_000;

/** Notices that the backup is not working, for people who never look in Settings. */
export class BackupWatch {
  constructor(
    private readonly settings: Settings,
    private readonly store: JournalStore,
    private readonly sync: DriveSync,
    private readonly clock: Clock,
  ) {}

  /** The journal changed, here or because of a sync. */
  changed = () => {
    const { store, settings } = this;
    const waiting = settings.get('account') !== null && store.journal !== store.base;
    if (!waiting) this.waitSince(null);
    else if (settings.get('waitingSince') === null) this.waitSince(this.clock.now());
  };
  /** After a sync that worked, only what was written during it is still waiting. */
  synced(state: SyncState) {
    if (state.status !== 'idle') return;
    this.waitSince(null);
    this.changed();
  }
  private waitSince(waitingSince: number | null) {
    if (this.settings.get('waitingSince') !== waitingSince) void this.settings.set({ waitingSince });
  }

  /** What to warn about: the time of the last backup that worked, or null when there never was one. */
  get warning(): { since: number | null } | null {
    if (this.settings.get('account') === null) return null;
    const { trouble } = this.sync;
    const since = this.settings.get('lastSync');
    const waiting = this.settings.get('waitingSince');
    // Without a connection it will come right by itself. Anything else may need the person.
    const stuck = trouble !== null && (trouble !== 'offline' || since === null);
    const late = waiting !== null && this.clock.now() - waiting > LATE;
    return stuck || late ? { since } : null;
  }
}
