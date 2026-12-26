import type { DateText } from '../domain/dates';
import * as journal from '../domain/journal';
import { mergeText } from '../domain/merge';
import type { JournalStore } from './journalStore';

/** One entry while it is open for writing. Set `text` as the person types, and save() often. */
export class EntryDraft {
  readonly chapterId: string;
  date: DateText;
  text = '';
  /** The entry when it was opened; null when there was none. This is what goes to the bin if it is wiped. */
  private original: string | null = null;
  /** The entry as the store has it, as far as we know. */
  private saved: string | null = null;
  private readonly chapter: journal.Chapter | null;

  constructor(
    private readonly store: JournalStore,
    { chapterId, date, add }: { chapterId: string; date: DateText; add: boolean },
    private readonly newId: () => string,
  ) {
    this.chapterId = chapterId;
    this.chapter = journal.chapterById(store.journal, chapterId);
    this.date = date;
    this.open(add);
  }

  private stored(): string | null {
    return journal.entryOn(this.store.journal, this.chapterId, this.date)?.text ?? null;
  }
  private open(add: boolean) {
    this.original = this.saved = this.stored();
    this.text = this.saved && add ? `${this.saved}\n\n` : (this.saved ?? '');
  }

  /** Take in what a sync changed in this entry. True when `text` is different now. */
  refresh(): boolean {
    const stored = this.stored();
    if (stored === this.saved || stored === null) return false;
    const saved = this.saved ?? '';
    const mine = this.text.trimEnd();
    const blank = this.text.slice(mine.length);
    if (mine === saved) this.text = stored + blank;
    // Keep what is being written in one piece, and put what came in behind it.
    else if (stored.startsWith(saved)) this.text = `${this.text}\n\n${stored.slice(saved.length).trim()}`;
    else this.text = mergeText(saved, stored, mine) + blank;
    this.saved = stored;
    return true;
  }

  /** The text in the journal. New words bring the chapter back when another device deleted it. */
  private written(doc: journal.Journal, text: string, now: number): journal.Journal {
    const live = journal.chapterById(doc, this.chapterId);
    if (!live && (!text.trim() || text.trimEnd() === this.saved)) return doc;
    const open = this.chapter ? journal.reopenChapter(doc, this.chapter, now) : doc;
    return journal.writeEntry(open, this.chapterId, this.date, text, now);
  }
  private write(text: string): Promise<void> {
    return this.store.change((doc, now) => {
      const next = this.written(doc, text, now);
      if (text.trim()) this.saved = text.trimEnd(); // before anybody hears of the change, see refresh()
      return next;
    });
  }
  save(): Promise<void> {
    return this.write(this.text);
  }

  /** Call when leaving. An entry without words is not kept. */
  async finish(): Promise<'kept' | 'binned' | 'empty'> {
    if (this.text.trim()) {
      await this.save();
      return 'kept';
    }
    if (this.stored() === null) return 'empty';
    const { original } = this;
    if (original !== null) await this.write(original);
    const binId = this.newId();
    await this.store.change((doc, now) => {
      const without = journal.deleteEntry(doc, this.chapterId, this.date, binId, now);
      if (original !== null) return without;
      const { [binId]: _, ...bin } = without.bin;
      return { ...without, bin };
    });
    this.saved = null;
    return original === null ? 'empty' : 'binned';
  }

  /** Resolves to the id in the bin, for undo. */
  async delete(): Promise<string> {
    await this.save();
    const binId = this.newId();
    await this.store.change((doc, now) => journal.deleteEntry(doc, this.chapterId, this.date, binId, now));
    this.text = '';
    this.saved = this.original = null;
    return binId;
  }

  /** Give the entry another date, at once; it joins the entry of that day if there is one. Resolves when it is saved. */
  async moveTo(date: DateText): Promise<'moved' | 'joined'> {
    const joins = journal.entryOn(this.store.journal, this.chapterId, date) !== null;
    const had = this.stored() !== null || this.text.trim() !== '';
    const done = this.store.change((doc, now) =>
      journal.moveEntry(this.written(doc, this.text, now), this.chapterId, this.date, date, now),
    );
    this.date = date;
    this.open(!had);
    await done;
    return joins ? 'joined' : 'moved';
  }
}
