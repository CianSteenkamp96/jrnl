import { hearPart, joinSpeech, type SpokenPart } from '../domain/speechText';

interface TextField {
  value: string;
  selectionStart: number;
  selectionEnd: number;
}

/** Puts spoken words into a text field at the cursor, replacing the first guess as the words become clearer. */
export class SpokenField {
  private phrase: { before: string; after: string; value: string; parts: SpokenPart[]; at: number } | null =
    null;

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
      };
    }
    if (!words.trim()) return;
    const { before, after, at } = this.phrase;
    const now = this.now();
    this.phrase.parts = hearPart(this.phrase.parts, words, { wait: now - at, final });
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
}
