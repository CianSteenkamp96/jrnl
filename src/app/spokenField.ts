import { joinSpeech } from '../domain/speechText';

interface TextField {
  value: string;
  selectionStart: number;
  selectionEnd: number;
}

/** Puts spoken words into a text field at the cursor, replacing the first guess as the words become clearer. */
export class SpokenField {
  private phrase: { before: string; after: string; value: string } | null = null;

  constructor(private readonly field: TextField) {}

  /** What was heard so far of the phrase that is being spoken. */
  interim(words: string) {
    const { value, selectionStart, selectionEnd } = this.field;
    // Somebody typed in between: leave that alone and carry on at the cursor.
    if (this.phrase?.value !== value) {
      this.phrase = { before: value.slice(0, selectionStart), after: value.slice(selectionEnd), value };
    }
    if (!words.trim()) return;
    const { before, after } = this.phrase;
    const head = before + joinSpeech(before, words, after);
    this.field.value = head + after;
    this.field.selectionStart = this.field.selectionEnd = head.length;
    this.phrase.value = this.field.value;
  }

  /** The phrase is finished. Blank means: keep what was heard. */
  final(words: string) {
    this.interim(words);
    this.phrase = null;
  }
}
