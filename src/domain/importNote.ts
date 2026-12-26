// Turns a note from ColorNote into entries. Such a note has a date at the start of a line,
// as 2025/01/12 or 20250112, and the words of that day below or behind it.

import { type DateText, isDate } from './dates';
import { addToEntry, entryOn, type Journal, joinTexts } from './journal';

export interface NoteBlock {
  /** null when the person has to choose the date. */
  date: DateText | null;
  text: string;
  problem: null | 'no-date' | 'bad-date' | 'future';
}

const HEADING = /^[\s\-*•[(]*((?:19|20)\d\d)(?:([/.-])(\d{1,2})\2(\d{1,2})|(\d\d)(\d\d))(?!\d)[\])]*(.*)$/;

function heading(line: string): { date: DateText; rest: string } | null {
  const m = HEADING.exec(line);
  if (!m) return null;
  const date = [m[1], m[3] ?? m[5], m[4] ?? m[6]].map((n) => n?.padStart(2, '0')).join('-');
  return { date, rest: (m[7] ?? '').replace(/^\s*[:\-–—,.]?\s*/, '').trimEnd() };
}

export function parseNote(note: string, today: DateText): NoteBlock[] {
  const blocks: { date: DateText | null; bad: boolean; lines: string[] }[] = [
    { date: null, bad: false, lines: [] },
  ];
  for (const line of note.replace(/\r\n?/g, '\n').split('\n')) {
    const h = heading(line);
    if (!h) blocks.at(-1)?.lines.push(line);
    else if (isDate(h.date)) blocks.push({ date: h.date, bad: false, lines: [h.rest] });
    else blocks.push({ date: null, bad: true, lines: [line] });
  }

  const result: NoteBlock[] = [];
  for (const { date, bad, lines } of blocks) {
    const text = lines.join('\n').trim();
    if (!text) continue;
    const earlier = date && result.find((b) => b.date === date);
    if (earlier) earlier.text = joinTexts(earlier.text, text);
    else
      result.push({
        date,
        text,
        problem: bad ? 'bad-date' : !date ? 'no-date' : date > today ? 'future' : null,
      });
  }
  return result;
}

/** Some apps put the title of a shared note on its first line. */
export function splitTitle(note: string): { title: string; text: string } {
  const lines = note.replace(/\r\n?/g, '\n').trim().split('\n');
  const next = lines.slice(1).find((l) => l.trim());
  if (!heading(lines[0] ?? '') && next && heading(next)) {
    return { title: (lines[0] ?? '').trim(), text: lines.slice(1).join('\n').trim() };
  }
  return { title: '', text: lines.join('\n') };
}

/** Is this text there already, as paragraphs of its own? */
const holds = (entry: string, text: string) => `\n\n${entry}\n\n`.includes(`\n\n${text.trim()}\n\n`);

/** Add imported text to a chapter. Text that is already there is not added a second time. */
export function addNote(
  doc: Journal,
  chapterId: string,
  blocks: { date: DateText; text: string }[],
  now: number,
): Journal {
  return blocks.reduce(
    (d, { date, text }) =>
      holds(entryOn(d, chapterId, date)?.text ?? '', text) ? d : addToEntry(d, chapterId, date, text, now),
    doc,
  );
}
