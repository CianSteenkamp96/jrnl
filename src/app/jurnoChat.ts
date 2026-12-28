import type { DateText } from '../domain/dates';
import type { Journal } from '../domain/journal';
import { EVERYTHING, gather, instructions, type Scope, type Source, wordsOf } from '../domain/jurno';
import { type ChatModel, ModelError, type ModelProblem } from './ports';

export interface Message {
  from: 'me' | 'jurno';
  text: string;
  /** The entries that the numbers in the text stand for. */
  sources: Source[];
}

/** How much of the conversation goes along with a new question. */
const REMEMBER = 20;

/** A conversation with Jurno about the journal. It only reads, and is forgotten when the app closes. */
export class JurnoChat {
  scope: Scope = EVERYTHING;
  messages: Message[] = [];
  /** Entries that were too much to send with the last question. */
  leftOut = 0;
  problem: { kind: ModelProblem | 'empty'; text: string } | null = null;
  /** The last question, when it got no answer at all. */
  unanswered: string | null = null;
  /** Called when there is something new to show. */
  changed: () => void = () => {};
  private running: AbortController | null = null;

  constructor(
    private readonly model: ChatModel,
    private readonly journal: () => Journal,
    private readonly today: () => DateText,
  ) {}

  get busy() {
    return this.running !== null;
  }

  /** Never rejects; see `problem` and `unanswered`. */
  async ask(text: string): Promise<void> {
    const question = text.trim();
    if (!question || this.running) return;
    this.problem = this.unanswered = null;
    const reading = gather(this.journal(), this.scope);
    if (!reading.sources.length) {
      this.problem = { kind: 'empty', text: 'There is nothing written there yet.' };
      this.unanswered = question;
      return this.changed();
    }
    const running = new AbortController();
    const before = this.messages;
    const answer: Message = { from: 'jurno', text: '', sources: reading.sources };
    this.running = running;
    this.leftOut = reading.leftOut;
    this.messages = [...before, { from: 'me', text: question, sources: [] }, answer];
    this.changed();
    try {
      await this.model.answer(
        {
          instructions: instructions(reading, this.today()),
          messages: this.messages
            .slice(0, -1)
            .slice(-REMEMBER)
            .map((m) =>
              m.from === 'me'
                ? { role: 'user', content: m.text }
                : { role: 'assistant', content: wordsOf(m.text, m.sources) },
            ),
          signal: running.signal,
        },
        (more) => {
          if (running.signal.aborted) return;
          answer.text += more;
          this.changed();
        },
      );
    } catch (e) {
      if (!running.signal.aborted) {
        const kind = e instanceof ModelError ? e.problem : 'failed';
        this.problem = { kind, text: e instanceof Error ? e.message : String(e) };
      }
    }
    if (this.running !== running) return; // started over in the meantime
    this.running = null;
    if (!answer.text) {
      this.messages = before;
      this.unanswered = question;
    }
    this.changed();
  }

  /** Enough of this answer; what was said stays. */
  stop() {
    this.running?.abort();
  }

  /** These chapters closed. A conversation in which they were read must go with them. */
  forget(chapterIds: string[]) {
    const read = this.messages.some((m) => m.sources.some((s) => chapterIds.includes(s.chapterId)));
    const asked = this.unanswered !== null && chapterIds.includes(this.scope.chapterId ?? '');
    if (read || asked) this.clear();
  }

  clear() {
    this.stop();
    this.running = null;
    this.messages = [];
    this.problem = this.unanswered = null;
    this.leftOut = 0;
    this.changed();
  }
}
