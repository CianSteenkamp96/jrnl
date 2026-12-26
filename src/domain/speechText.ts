/** What to insert between `before` and `after` for words that were just spoken: spaces and a capital where needed. */
export function joinSpeech(before: string, said: string, after: string): string {
  let words = said.trim();
  if (!words) return '';
  const startsSentence = /(^|[.!?…]["')\]]?\s*|\n\s*)$/.test(before);
  // Afrikaans "’n" stays small; the word after it gets the capital.
  if (startsSentence)
    words = words.replace(/^((?:['’]n\s+)?)(\p{L})/u, (_, n: string, c: string) => n + c.toUpperCase());
  const spaceBefore = before && !/[\s([{“‘]$/.test(before) && !/^[,.;:!?)]/.test(words) ? ' ' : '';
  const spaceAfter = after && !/^[\s,.;:!?)\]}”]/.test(after) ? ' ' : '';
  return spaceBefore + words + spaceAfter;
}
