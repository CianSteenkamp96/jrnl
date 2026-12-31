const DAYS_AND_MONTHS =
  /^(Mon|Tues|Wednes|Thurs|Fri|Satur|Sun)day|^(January|February|March|April|May|June|July|August|September|October|November|December)\b/;

/** The phone begins with a capital after every pause. In the middle of a sentence that is wrong, except for some words. */
function withoutCapital(words: string, before: string): string {
  const [first = ''] = words.split(/[^\p{L}\p{N}]/u);
  const keeps =
    first === 'I' || /\p{Lu}/u.test(first.slice(1)) || DAYS_AND_MONTHS.test(words) || isName(first, before);
  return keeps ? words : words.charAt(0).toLowerCase() + words.slice(1);
}
/** It has a capital in the middle of an earlier sentence too. */
const isName = (word: string, text: string) =>
  text
    .split(/\s+/)
    .some(
      (w, i, all) =>
        i > 0 && /[\p{L}\p{N},]$/u.test(all[i - 1] ?? '') && w.split(/[^\p{L}\p{N}]/u)[0] === word,
    );

/** What to insert between `before` and `after` for words that were just spoken: spaces and a capital where needed. */
export function joinSpeech(before: string, said: string, after: string): string {
  let words = said.trim();
  if (!words) return '';
  const startsSentence = /(^|[.!?…]["')\]]?\s*|\n\s*)$/.test(before);
  // Afrikaans "’n" stays small; the word after it gets the capital.
  if (startsSentence)
    words = words.replace(/^((?:['’]n\s+)?)(\p{L})/u, (_, n: string, c: string) => n + c.toUpperCase());
  else words = withoutCapital(words, before);
  const spaceBefore = before && !/[\s([{“‘]$/.test(before) && !/^[,.;:!?)]/.test(words) ? ' ' : '';
  const spaceAfter = after && !/^[\s,.;:!?)\]}”]/.test(after) ? ' ' : '';
  return spaceBefore + words + spaceAfter;
}

/** A guess this soon after the one before may be quite different, and still be about the same words. */
const QUICK_MS = 1000;
/** Up to this many letters, a better guess can look nothing like the first: "eight" becomes "I ate". */
const FEW_LETTERS = 20;

/** `paused`: it began after a pause, so it is not the part before it once more. */
export interface SpokenPart {
  words: string;
  paused: boolean;
}

/**
 * Adds what the phone heard to the parts of what is being said, of which the last one can still change.
 *
 * Usually each text holds the whole phrase and replaces the one before. But after a pause some phones begin again with
 * only the new words, without saying so. Then the part before it has to stay. In doubt, words stay.
 */
export function hearPart(
  parts: SpokenPart[],
  words: string,
  { wait, final }: { wait: number; final: boolean },
): SpokenPart[] {
  const last = parts.at(-1);
  if (!last) return [{ words, paused: false }];
  const said = letters(words);
  const from = (i: number) => [...parts.slice(0, i), { words, paused: parts[i]?.paused ?? false }];
  const text = (start: number, end?: number) =>
    parts
      .slice(start, end)
      .map((p) => p.words)
      .join(' ');

  // Only the end of what is there already. The same words with better points and capitals do replace it.
  if (final && !startsWith(words, last.words) && letters(last.words).endsWith(said)) return parts;
  // Everything from an earlier part on: the last result can be about all of it, also when the guesses began again.
  for (let i = 0; i < parts.length - 1; i++) {
    const all = letters(text(i));
    const changed = difference(all, said);
    const full =
      final && all.length > FEW_LETTERS && changed <= 0.3 && changed < difference(letters(last.words), said);
    if (full || startsWith(words, text(i))) return from(i);
  }
  if (!isBetterGuess(last.words, words, wait, final)) return [...parts, { words, paused: wait >= QUICK_MS }];
  // The guess only became shorter for a moment, and that looked like beginning again.
  const back = last.paused
    ? -1
    : parts.findIndex((_, i) => i < parts.length - 1 && startsWith(words, text(i, -1)));
  return from(back < 0 ? parts.length - 1 : back);
}

function isBetterGuess(before: string, words: string, wait: number, final: boolean): boolean {
  if (startsWith(words, before)) return true;
  const old = letters(before);
  const said = letters(words);
  const changed = difference(old, said);
  if (final || wait < QUICK_MS) {
    return changed <= 0.5 || (old.length <= FEW_LETTERS && said.length >= old.length * 0.6);
  }
  // After a pause, "I went to the" is not a better "I went to the shop", but the start of a new sentence.
  if (lastWord(before) === lastWord(words)) return changed <= 0.5;
  return changed <= 0.1 && said.length >= old.length && /\s/.test(before.trim());
}

/** Nobody speaks this fast. */
const LETTER_MS = 25;
/** Fewer letters than this can easily be said twice. */
const REPEAT_LETTERS = 10;

/**
 * Some phones give a finished phrase once more, alone or with the next words behind it. Returns which of the `finished`
 * phrases these words begin with, or null when somebody may really have said it again.
 *
 * `first`: these are the first words since the last phrase was finished. `took`: how long it took to hear them.
 */
export function repeated(
  finished: string[],
  words: string,
  { first, took }: { first: boolean; took: number },
): string | null {
  for (let i = 0; i < finished.length; i++) {
    const text = finished.slice(i).join(' ');
    const length = letters(text).length;
    const rest = restAfter(words, text);
    if (rest === null || length < REPEAT_LETTERS || !/\s/.test(text.trim())) continue;
    const several = i < finished.length - 1;
    if (several || (first && rest) || took < length * LETTER_MS) return text;
  }
  return null;
}

/** What comes after those words, or null when these do not begin with them. Spaces, capitals and points do not count. */
export function restAfter(words: string, those: string): string | null {
  const wanted = letters(those);
  const all = words.trim().split(/\s+/);
  let start = '';
  let i = 0;
  for (; i < all.length && start.length < wanted.length; i++) start += letters(all[i] as string);
  return start === wanted ? all.slice(i).join(' ') : null;
}
const startsWith = (words: string, those: string) => restAfter(words, those) !== null;

const letters = (text: string) => text.toLowerCase().replace(/[^\p{L}\p{M}\p{N}]/gu, '');
const lastWord = (text: string) => letters(text.trim().split(/\s+/).at(-1) ?? '');

/** How much of `old` is different at the start of `next`: 0 is nothing, 1 is everything. */
function difference(old: string, next: string): number {
  let same = 0;
  while (same < old.length && old[same] === next[same]) same++;
  if (same >= old.length) return 0;
  // Too short to hold it: no need to compare.
  if (next.length < old.length / 2) return 1;
  const a = old.slice(same);
  const b = next.slice(same, same + a.length * 2);
  // The number of letters to change (Levenshtein), where `next` may go on after it.
  let row = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const now = [i];
    for (let j = 1; j <= b.length; j++) {
      const swap = (row[j - 1] as number) + (a[i - 1] === b[j - 1] ? 0 : 1);
      now.push(Math.min(swap, (row[j] as number) + 1, (now[j - 1] as number) + 1));
    }
    row = now;
  }
  return Math.min(...row) / old.length;
}
