import type { DateText } from '../domain/dates';
import type { Journal } from '../domain/journal';
import { type About, citedIn, gather, instructions, type Source, scopeOf, wordsOf } from '../domain/jurno';
import { type ChatModel, type Clock, ModelError, type ModelProblem } from './ports';

export interface Message {
  from: 'me' | 'jurno';
  text: string;
  /** The entries that the numbers in the text stand for. */
  sources: Source[];
}
/** What is kept of a chat on the disk. */
export interface SavedChat {
  id: string;
  /** The title that the person gave it. Chats from before 1.5.1 do not have this. */
  name?: string | null;
  about: About;
  messages: Message[];
  /** The last question, when it got no answer at all. */
  unanswered: string | null;
  /** The chapters of which Jurno got to read something. */
  read: string[];
  /** When the last question was asked. */
  askedAt: number;
}
/** What a chat needs from around it. */
export interface Surroundings {
  model: ChatModel;
  journal: () => Journal;
  today: () => DateText;
  clock: Clock;
}

/** How much of the conversation goes along with a new question. */
const REMEMBER = 20;

/** One conversation with Jurno about the journal. It only reads. */
export class JurnoChat {
  readonly id: string;
  name: string | null;
  about: About;
  messages: Message[];
  unanswered: string | null;
  read: string[];
  askedAt: number;
  /** What the person is typing. */
  draft = '';
  problem: { kind: ModelProblem | 'empty' | 'cut'; text: string } | null = null;
  /** How many entries went along with the last question, and how many were too much. */
  sent = 0;
  leftOut = 0;
  /** Called for every bit of an answer: often hundreds of times in a row. */
  grew: () => void = () => {};
  private running: AbortController | null = null;

  constructor(
    private readonly around: Surroundings,
    saved: SavedChat,
    /** Called when there is something to keep: a question was asked, or its answer ended. */
    private readonly keep: () => void,
  ) {
    this.id = saved.id;
    this.name = saved.name ?? null;
    this.about = saved.about;
    this.messages = saved.messages;
    this.unanswered = saved.unanswered;
    this.read = saved.read;
    this.askedAt = saved.askedAt;
    if (this.unanswered) this.problem = { kind: 'cut', text: 'JRNL was closed before the answer was there.' };
  }

  get busy() {
    return this.running !== null;
  }
  /** Its own title, or else the first question. Without a question there is nothing to keep yet. */
  get title(): string | null {
    const first = this.messages[0]?.text ?? this.unanswered;
    return first === null ? null : (this.name ?? first);
  }
  /** Without a title, it goes by its first question again. */
  rename(title: string) {
    this.name = title.trim().replace(/\s+/g, ' ') || null;
    this.keep();
  }

  /** An answer that is still coming in does not count: after a restart, its question can be asked again. */
  toSave(): SavedChat {
    const { id, name, about, read, askedAt } = this;
    const [messages, unanswered] = this.running
      ? [this.messages.slice(0, -2), this.messages.at(-2)?.text ?? null]
      : [this.messages, this.unanswered];
    return { id, name, about: { ...about }, messages, unanswered, read, askedAt };
  }

  /** Never rejects; see `problem` and `unanswered`. */
  async ask(text: string): Promise<void> {
    const question = text.trim();
    if (!question || this.running) return;
    const { model, journal, today, clock } = this.around;
    this.problem = this.unanswered = null;
    this.askedAt = clock.now();
    const reading = gather(journal(), scopeOf(this.about, today()));
    this.sent = reading.sources.length;
    this.leftOut = reading.leftOut;
    if (!reading.sources.length) {
      this.problem = { kind: 'empty', text: 'There is nothing written there yet.' };
      this.unanswered = question;
      return this.keep();
    }
    const running = new AbortController();
    const before = this.messages;
    const sources = reading.sources.map(({ n, chapterId, title, date }) => ({ n, chapterId, title, date }));
    const answer: Message = { from: 'jurno', text: '', sources };
    this.running = running;
    this.read = [...new Set([...this.read, ...sources.map((s) => s.chapterId)])];
    this.messages = [...before, { from: 'me', text: question, sources: [] }, answer];
    this.keep();
    try {
      await model.answer(
        {
          instructions: instructions(reading, today()),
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
          this.grew();
        },
      );
    } catch (e) {
      if (!running.signal.aborted) {
        const kind = e instanceof ModelError ? e.problem : 'failed';
        this.problem = { kind, text: e instanceof Error ? e.message : String(e) };
      }
    }
    this.running = null;
    answer.sources = citedIn(answer.text, sources);
    if (!answer.text) {
      this.messages = before;
      this.unanswered = question;
    }
    this.keep();
  }

  /** Enough of this answer; what was said stays. */
  stop() {
    this.running?.abort();
  }
}
