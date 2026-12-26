import type { DateText } from './dates';
import { type Chapter, chapters, entriesOf, type Journal } from './journal';

export interface Hit {
  chapterId: string;
  title: string;
  date: DateText;
  before: string;
  match: string;
  after: string;
}
const AROUND = 70;

/** Lower case without accents, plus where each character came from in the original. */
function fold(text: string): { folded: string; at: number[] } {
  let folded = '';
  const at: number[] = [];
  let i = 0;
  for (const char of text) {
    const plain = char.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
    for (let k = 0; k < plain.length; k++) at.push(i);
    folded += plain;
    i += char.length;
  }
  at.push(i);
  return { folded, at };
}

/** Case and accents don't matter. One hit per entry, newest first. */
export function search(doc: Journal, query: string): { chapters: Chapter[]; entries: Hit[] } {
  const q = fold(query.trim()).folded;
  if (!q) return { chapters: [], entries: [] };
  const all = chapters(doc);
  const entries = all.flatMap((c) =>
    entriesOf(doc, c.id).flatMap((e): Hit[] => {
      const { folded, at } = fold(e.text);
      const found = folded.indexOf(q);
      if (found < 0) return [];
      const from = at[found] as number;
      const to = at[found + q.length] as number;
      const start = Math.max(0, from - AROUND);
      const end = Math.min(e.text.length, to + AROUND);
      return [
        {
          chapterId: c.id,
          title: c.title,
          date: e.date,
          before: (start ? '…' : '') + e.text.slice(start, from),
          match: e.text.slice(from, to),
          after: e.text.slice(to, end) + (end < e.text.length ? '…' : ''),
        },
      ];
    }),
  );
  entries.sort((a, b) => b.date.localeCompare(a.date));
  return { chapters: all.filter((c) => fold(c.title).folded.includes(q)), entries };
}
