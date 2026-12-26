import { readBackup, writeBackup } from '../domain/backupFile';
import { chapterText, fileName } from '../domain/chapterText';
import { chapters, type Journal } from '../domain/journal';
import { merge, sameJournal } from '../domain/merge';
import type { JournalStore } from './journalStore';
import { type Clock, DriveError, type DriveFile, type DriveFiles, type SyncProblem } from './ports';

export type SyncState = { lastSync: number | null } & (
  | { status: 'idle' | 'syncing' }
  | { status: 'problem'; problem: SyncProblem; message: string }
);

const DATA = { name: 'jrnl-data.json', props: { jrnl: 'data' }, type: 'application/json' };

/** A short fingerprint, to see whether a readable file is still up to date without downloading it. */
function fingerprint(text: string): string {
  let h = 0xcbf29ce484222325n;
  for (const byte of new TextEncoder().encode(text))
    h = BigInt.asUintN(64, (h ^ BigInt(byte)) * 0x100000001b3n);
  return h.toString(36);
}

/**
 * Keeps a JRNL folder in the person's Google Drive: one data file, which devices use to stay the same,
 * and a readable text file per chapter, which is only ever written.
 */
export class DriveSync {
  state: SyncState;
  private running: Promise<void> | null = null;
  private again: Promise<void> | null = null;

  constructor(
    private readonly store: JournalStore,
    private readonly files: DriveFiles,
    private readonly clock: Clock,
    lastSync: number | null = null,
    private readonly onState: (state: SyncState) => void = () => {},
  ) {
    this.state = { status: 'idle', lastSync };
  }

  /** Never rejects; see `state`. A call during a sync leads to one more sync after it. */
  run(): Promise<void> {
    if (!this.running) {
      this.running = this.sync().finally(() => {
        this.running = null;
      });
      return this.running;
    }
    this.again ??= this.running.then(() => {
      this.again = null;
      return this.run();
    });
    return this.again;
  }

  private set(state: SyncState) {
    this.state = state;
    this.onState(state);
  }

  private async sync() {
    const { lastSync } = this.state;
    this.set({ status: 'syncing', lastSync });
    try {
      await this.exchange();
      this.set({ status: 'idle', lastSync: this.clock.now() });
    } catch (e) {
      const problem = e instanceof DriveError ? e.problem : 'failed';
      this.set({ status: 'problem', problem, message: e instanceof Error ? e.message : String(e), lastSync });
    }
  }

  private async exchange() {
    const files = (await this.files.list()).sort((a, b) => a.createdTime.localeCompare(b.createdTime));
    const kind = (k: string) => files.filter((f) => f.props.jrnl === k);
    const [data, ...extra] = kind('data');

    // Two phones can each have made a data file at the same moment; read them all, keep the oldest.
    const copies: Journal[] = [];
    for (const f of data ? [data, ...extra] : []) copies.push(readBackup(await this.files.read(f.id)));

    const sent = this.store.journal;
    const merged = copies.reduce((doc, copy) => merge(this.store.base, doc, copy), sent);
    const folder = kind('folder')[0]?.id ?? (await this.files.createFolder('JRNL', { jrnl: 'folder' }));
    const body = writeBackup(merged);
    if (!data) await this.files.create({ ...DATA, parent: folder, body });
    else if (!sameJournal(merged, copies[0] as Journal)) await this.files.update(data.id, { ...DATA, body });
    await this.store.adopt(sent, merged);

    for (const f of extra) await this.files.trash(f.id);
    await this.writeReadable(merged, folder, kind('chapter'));
  }

  private async writeReadable(doc: Journal, parent: string, existing: DriveFile[]) {
    const left = new Set(existing);
    for (const { id, title } of chapters(doc)) {
      const name = fileName(title);
      const body = chapterText(doc, id);
      const file = {
        name,
        body,
        type: 'text/plain',
        props: { jrnl: 'chapter', chapter: id, print: fingerprint(body) },
      };
      const old = existing.find((f) => f.props.chapter === id);
      if (old) left.delete(old);
      if (!old) await this.files.create({ ...file, parent });
      else if (old.props.print !== file.props.print || old.name !== name)
        await this.files.update(old.id, file);
    }
    for (const f of left) await this.files.trash(f.id);
  }
}
