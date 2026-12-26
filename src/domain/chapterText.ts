import { chapterById, entriesOf, type Journal } from './journal';

/** A chapter as plain text, for reading without the app. JRNL can import it again. */
export function chapterText(doc: Journal, chapterId: string): string {
  const title = chapterById(doc, chapterId)?.title ?? '';
  const entries = entriesOf(doc, chapterId).map((e) => `${e.date.replaceAll('-', '/')}\n${e.text}`);
  return `${[title, ...entries].join('\n\n')}\n`;
}

/** A file name that Android, Windows and macOS all accept. */
export const fileName = (title: string): string => {
  // biome-ignore lint/suspicious/noControlCharactersInRegex: control characters are what has to go
  const clean = title.replace(/[\\/:*?"<>|\u0000-\u001f]+/g, '-').replace(/^[\s.]+|[\s.]+$/g, '');
  return `${[...clean].slice(0, 80).join('') || 'Chapter'}.txt`;
};
