// The JSON file in Google Drive and in an export. What is read here comes from outside the app,
// so it is checked in full before it gets near the journal.

import { isDate } from './dates';
import { COLORS, entryKey, type Journal } from './journal';

const VERSION = 1;

/** `seen` is only in the file in Drive, see app/uploads.ts. */
export const writeBackup = (journal: Journal, seen?: Record<string, number>): string =>
  JSON.stringify({ app: 'jrnl', version: VERSION, seen, journal });

type Obj = Record<string, unknown>;
const isObj = (x: unknown): x is Obj => typeof x === 'object' && x !== null && !Array.isArray(x);
const isStr = (x: unknown): x is string => typeof x === 'string';
const isNum = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x);
const stamped = (r: Obj) => isNum(r.updatedAt) && (r.gone === undefined || r.gone === true);

const colorOk = (x: unknown) => (COLORS as readonly unknown[]).includes(x);

const chapterOk = (key: string, r: Obj) =>
  r.id === key &&
  isStr(r.title) &&
  colorOk(r.color) &&
  isNum(r.createdAt) &&
  (r.deletedAt === null || isNum(r.deletedAt)) &&
  (r.folderId === undefined || r.folderId === null || isStr(r.folderId));
const folderOk = (key: string, r: Obj) =>
  r.id === key && isStr(r.title) && isNum(r.createdAt) && (r.color === undefined || colorOk(r.color));
const dayOk = (r: Obj, chapters: Obj) =>
  isStr(r.chapterId) &&
  Object.hasOwn(chapters, r.chapterId) &&
  isStr(r.date) &&
  isDate(r.date) &&
  isStr(r.text);

const all = (map: Obj, ok: (key: string, record: Obj) => boolean) =>
  Object.entries(map).every(([key, r]) => isObj(r) && stamped(r) && ok(key, r));

/** Throws an Error whose message can be shown as it is. */
export const readBackup = (text: string): Journal => readDataFile(text).journal;

export function readDataFile(text: string): { journal: Journal; seen: Record<string, number> } {
  let file: unknown;
  try {
    file = JSON.parse(text);
  } catch {
    file = null;
  }
  if (!isObj(file) || file.app !== 'jrnl' || !isNum(file.version))
    throw new Error('This is not a JRNL backup.');
  if (file.version > VERSION) throw new Error('This backup needs a newer version of JRNL.');
  if (!isObj(file.journal)) throw new Error('This is not a JRNL backup.');
  const { chapters, entries, bin, folders = {} } = file.journal; // no folders before version 1.4
  const good =
    isObj(chapters) &&
    isObj(entries) &&
    isObj(bin) &&
    isObj(folders) &&
    all(folders, folderOk) &&
    all(chapters, chapterOk) &&
    all(
      entries,
      (key, r) => dayOk(r, chapters) && key === entryKey(r.chapterId as string, r.date as string),
    ) &&
    all(bin, (key, r) => r.id === key && dayOk(r, chapters) && isNum(r.deletedAt));
  if (!good) throw new Error('This backup is damaged, so nothing was changed.');
  const seen = isObj(file.seen) ? Object.entries(file.seen).filter(([, n]) => isNum(n)) : [];
  return {
    journal: { chapters, entries, bin, folders } as unknown as Journal,
    seen: Object.fromEntries(seen) as Record<string, number>,
  };
}
