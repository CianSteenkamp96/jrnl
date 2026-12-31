import { hearPart, joinSpeech, repeated, restAfter, type SpokenPart } from '../domain/speechText';

/** A phone that says everything again hardly goes back further than this many phrases. */
const MOST_FINISHED = 20;

interface TextField {
  value: string;
  selectionStart: number;
  selectionEnd: number;
}

/** Puts spoken words into a text field at the cursor, replacing the first guess as the words become clearer. */
export class SpokenField {
  private phrase: {
    before: string;
    after: string;
    value: string;
    parts: SpokenPart[];
    at: number;
    /** When its first words came in. */
    began: number | null;
    /** The phone began with this again, although it was finished and is in the text already. */
    repeats: string | null;
  } | null = null;
  /** The phrases before this one, as long as nothing else changed the text, and when the last one ended. */
  private finished: string[] = [];
  private finishedAt = 0;
  private finishedValue = '';

  constructor(
    private readonly field: TextField,
    private readonly now: () => number = Date.now,
  ) {}

  /** What was heard so far of the phrase that is being spoken. */
  interim(words: string) {
    this.hear(words, false);
  }

  /** The phrase is finished. Blank means: keep what was heard. */
  final(words: string) {
    this.hear(words, true);
    const said = this.phrase?.parts.map((p) => p.words).join(' ');
    if (said) {
      this.finished = [...this.finished, said].slice(-MOST_FINISHED);
      this.finishedAt = this.now();
      this.finishedValue = this.field.value;
    }
    this.phrase = null;
  }

  private hear(words: string, final: boolean) {
    const { value, selectionStart, selectionEnd } = this.field;
    // A sync added something at the end: the phrase goes on where it was.
    if (this.phrase && value.startsWith(`${this.phrase.value}\n\n`)) {
      this.phrase.after += value.slice(this.phrase.value.length);
      this.phrase.value = value;
    }
    // Somebody typed in between: leave that alone and carry on at the cursor.
    if (this.phrase?.value !== value) {
      this.phrase = {
        before: value.slice(0, selectionStart),
        after: value.slice(selectionEnd),
        value,
        parts: [],
        at: 0,
        began: null,
        repeats: null,
      };
      if (value !== this.finishedValue || selectionStart !== selectionEnd) this.finished = [];
    }
    if (!words.trim()) return;
    const now = this.now();
    const fresh = this.withoutRepeat(this.phrase, words, now);
    const { before, after, at } = this.phrase;
    if (fresh) this.phrase.parts = hearPart(this.phrase.parts, fresh, { wait: now - at, final });
    this.phrase.at = now;
    const { parts } = this.phrase;
    const head = parts.reduce(
      (text, part, i) => text + joinSpeech(text, part.words, i < parts.length - 1 ? '' : after),
      before,
    );
    this.field.value = head + after;
    this.field.selectionStart = this.field.selectionEnd = head.length;
    this.phrase.value = this.field.value;
  }

  /** The words without a finished phrase that the phone gives once more. */
  private withoutRepeat(phrase: NonNullable<SpokenField['phrase']>, words: string, now: number): string {
    const first = phrase.began === null;
    phrase.began ??= now;
    if (!phrase.repeats) {
      const took = now - (first ? this.finishedAt : phrase.began);
      phrase.repeats = repeated(this.finished, words, { first, took });
      if (phrase.repeats) phrase.parts = []; // what came in so far was the beginning of it
    }
    return (phrase.repeats && restAfter(words, phrase.repeats)) ?? words;
  }
}
