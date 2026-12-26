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

  constructor(
    private readonly store: JournalStore,
    { chapterId, date, add }: { chapterId: string; date: DateText; add: boolean },
    private readonly newId: () => string,
  ) {
    this.chapterId = chapterId;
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
    const mine = this.text.trimEnd();
    this.text = mine === (this.saved ?? '') ? stored : mergeText(this.saved ?? '', stored, mine);
    this.saved = stored;
    return true;
  }

  private write(text: string): Promise<void> {
    if (text.trim()) this.saved = text.trimEnd();
    return this.store.change((doc, now) => journal.writeEntry(doc, this.chapterId, this.date, text, now));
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

  /** Give the entry another date; it joins the entry of that day if there is one. */
  async moveTo(date: DateText): Promise<'moved' | 'joined'> {
    await this.save();
    const joins = journal.entryOn(this.store.journal, this.chapterId, date) !== null;
    const had = this.stored() !== null;
    await this.store.change((doc, now) => journal.moveEntry(doc, this.chapterId, this.date, date, now));
    this.date = date;
    this.open(!had);
    return joins ? 'joined' : 'moved';
  }
}
