// The journal and everything that can be done with it. Pure functions: each takes a journal and
// returns a new one, or the very same object when nothing changed.
//
// Records are never removed from the maps. A record that is no longer needed becomes a tombstone
// (`gone`) without any words in it, so that other devices learn that it went away.

import { type DateText, isDate } from './dates';

export const COLORS = ['yellow', 'orange', 'red', 'pink', 'purple', 'blue', 'green', 'grey'] as const;
export type Color = (typeof COLORS)[number];

interface Stamped {
  /** When it last changed, in ms. Always moves forward, even when the clock does not. */
  updatedAt: number;
  gone?: true;
}
export interface Chapter extends Stamped {
  id: string;
  title: string;
  color: Color;
  createdAt: number;
  /** In the bin since then, or null. */
  deletedAt: number | null;
  /** May point to a folder that is gone; see folderOf(). Not there in chapters from before folders. */
  folderId?: string | null;
}
/** A group of chapters. A chapter is in one folder at most, and there are no folders in folders. */
export interface Folder extends Stamped {
  id: string;
  title: string;
  createdAt: number;
  /** Not there until somebody chooses one; see colorOf(). */
  color?: Color;
}
export interface Entry extends Stamped {
  chapterId: string;
  date: DateText;
  text: string;
}
export interface BinnedEntry extends Entry {
  id: string;
  deletedAt: number;
}
export interface Journal {
  chapters: Record<string, Chapter>;
  /** Keyed by entryKey(), which is what makes it one entry per chapter per day. */
  entries: Record<string, Entry>;
  bin: Record<string, BinnedEntry>;
  folders: Record<string, Folder>;
}
export type BinItem =
  | { kind: 'chapter'; id: string; title: string; entries: number; deletedAt: number }
  | { kind: 'entry'; id: string; title: string; date: DateText; text: string; deletedAt: number };

export const BIN_DAYS = 30;

export const emptyJournal = (): Journal => ({ chapters: {}, entries: {}, bin: {}, folders: {} });
/** A journal that an earlier version kept may miss what came later. */
export const complete = (doc: Journal): Journal => (doc.folders ? doc : { ...doc, folders: {} });
export const entryKey = (chapterId: string, date: DateText) => `${chapterId}/${date}`;
export const joinTexts = (...texts: string[]) => texts.filter(Boolean).join('\n\n');

const stamp = (now: number, old?: Stamped) => (old ? Math.max(now, old.updatedAt + 1) : now);

// ---------- reading

export const entriesOf = (doc: Journal, chapterId: string): Entry[] =>
  Object.values(doc.entries)
    .filter((e) => e.chapterId === chapterId && !e.gone)
    .sort((a, b) => a.date.localeCompare(b.date));

export const entryOn = (doc: Journal, chapterId: string, date: DateText): Entry | null => {
  const entry = doc.entries[entryKey(chapterId, date)];
  return entry && !entry.gone ? entry : null;
};

const isLive = (c: Chapter) => !c.gone && c.deletedAt === null;

export const chapterById = (doc: Journal, id: string): Chapter | null => {
  const chapter = doc.chapters[id];
  return chapter && isLive(chapter) ? chapter : null;
};

/** Chapters outside the bin; the one written in most recently comes first. */
export function chapters(doc: Journal): Chapter[] {
  const used = new Map<string, number>();
  for (const e of Object.values(doc.entries)) {
    if (!e.gone) used.set(e.chapterId, Math.max(used.get(e.chapterId) ?? 0, e.updatedAt));
  }
  const lastUse = (c: Chapter) => Math.max(c.createdAt, used.get(c.id) ?? 0);
  return Object.values(doc.chapters)
    .filter(isLive)
    .sort((a, b) => lastUse(b) - lastUse(a) || a.title.localeCompare(b.title));
}

export const folders = (doc: Journal): Folder[] =>
  Object.values(doc.folders)
    .filter((f) => !f.gone)
    .sort((a, b) => a.title.localeCompare(b.title, undefined, { sensitivity: 'base' }));

export function folderById(doc: Journal, id: string): Folder | null {
  const folder = doc.folders[id];
  return folder && !folder.gone ? folder : null;
}
export const colorOf = (folder: Folder | null): Color => folder?.color ?? 'grey';
/** The folder that a chapter is in. Chapters of a folder that is gone are outside again. */
export const folderOf = (doc: Journal, { folderId }: Chapter): Folder | null =>
  folderId ? folderById(doc, folderId) : null;

/** The chapters in a folder, or with null those outside any folder; in the same order as chapters(). */
export const chaptersIn = (doc: Journal, folderId: string | null): Chapter[] =>
  chapters(doc).filter((c) => (folderOf(doc, c)?.id ?? null) === folderId);

/** The journal as it may be shown when some chapters are closed. Only for reading. */
export function without(doc: Journal, isHidden: (chapterId: string) => boolean): Journal {
  const hidden = Object.keys(doc.chapters).filter(isHidden);
  if (!hidden.length) return doc;
  const rest = <T>(map: Record<string, T>, chapterOf: (record: T) => string) =>
    Object.fromEntries(Object.entries(map).filter(([, r]) => !hidden.includes(chapterOf(r))));
  return {
    ...doc,
    chapters: rest(doc.chapters, (c) => c.id),
    entries: rest(doc.entries, (e) => e.chapterId),
    bin: rest(doc.bin, (b) => b.chapterId),
  };
}

/** What is in the bin, most recently deleted first. */
export function binned(doc: Journal): BinItem[] {
  const deletedChapters = Object.values(doc.chapters).flatMap((c): BinItem[] =>
    c.gone || c.deletedAt === null
      ? []
      : [
          {
            kind: 'chapter',
            id: c.id,
            title: c.title,
            entries: entriesOf(doc, c.id).length,
            deletedAt: c.deletedAt,
          },
        ],
  );
  const deletedEntries = Object.values(doc.bin)
    .filter((b) => !b.gone)
    .map((b): BinItem => {
      const title = doc.chapters[b.chapterId]?.title || 'Deleted chapter';
      return { kind: 'entry', id: b.id, title, date: b.date, text: b.text, deletedAt: b.deletedAt };
    });
  return [...deletedChapters, ...deletedEntries].sort((a, b) => b.deletedAt - a.deletedAt);
}

// ---------- chapters

const putChapter = (doc: Journal, chapter: Chapter): Journal => ({
  ...doc,
  chapters: { ...doc.chapters, [chapter.id]: chapter },
});

function cleanTitle(title: string) {
  const clean = title.trim().replace(/\s+/g, ' ');
  if (!clean) throw new Error('A title is needed');
  return clean;
}
function mustHave(doc: Journal, id: string): Chapter {
  const chapter = chapterById(doc, id);
  if (!chapter) throw new Error(`There is no chapter ${id}`);
  return chapter;
}

export const addChapter = (
  doc: Journal,
  { id, title, color, folderId }: { id: string; title: string; color: Color; folderId?: string | null },
  now: number,
): Journal =>
  putChapter(doc, {
    id,
    title: cleanTitle(title),
    color,
    createdAt: now,
    updatedAt: now,
    deletedAt: null,
    ...(folderId ? { folderId } : {}),
  });

export function editChapter(
  doc: Journal,
  id: string,
  change: { title?: string; color?: Color; folderId?: string | null },
  now: number,
): Journal {
  const old = mustHave(doc, id);
  const title = change.title === undefined ? old.title : cleanTitle(change.title);
  const color = change.color ?? old.color;
  const folderId = change.folderId === undefined ? (old.folderId ?? null) : change.folderId;
  if (title === old.title && color === old.color && folderId === (old.folderId ?? null)) return doc;
  const place = folderId || old.folderId ? { folderId } : {};
  return putChapter(doc, { ...old, title, color, ...place, updatedAt: stamp(now, old) });
}

export function deleteChapter(doc: Journal, id: string, now: number): Journal {
  const old = mustHave(doc, id);
  // Later than anything in it: a phone with a fast clock must not look as if it wrote after this.
  const deletedAt = Math.max(now, ...entriesOf(doc, id).map((e) => e.updatedAt));
  return putChapter(doc, { ...old, deletedAt, updatedAt: stamp(deletedAt, old) });
}

/** Make sure that a chapter that was there before can be written in, also when it was deleted since. */
export function reopenChapter(doc: Journal, known: Chapter, now: number): Journal {
  const old = doc.chapters[known.id];
  if (old && isLive(old)) return doc;
  return putChapter(doc, {
    ...(old && !old.gone ? old : known),
    deletedAt: null,
    updatedAt: stamp(now, old),
  });
}

/**
 * Save what somebody changed in the options of a chapter. `shown` is the chapter as they saw it: what they left as it
 * was is not a change, because another device may have changed it meanwhile. A change is stronger than a deletion.
 */
export function changeChapter(
  doc: Journal,
  shown: Chapter,
  to: { title: string; color: Color; folderId: string | null },
  now: number,
): Journal {
  const change = {
    ...(cleanTitle(to.title) !== shown.title ? { title: to.title } : {}),
    ...(to.color !== shown.color ? { color: to.color } : {}),
    ...(to.folderId !== (shown.folderId ?? null) ? { folderId: to.folderId } : {}),
  };
  if (!Object.keys(change).length) return doc;
  return editChapter(reopenChapter(doc, shown, now), shown.id, change, now);
}

// ---------- folders

const putFolder = (doc: Journal, folder: Folder): Journal => ({
  ...doc,
  folders: { ...doc.folders, [folder.id]: folder },
});

export const addFolder = (
  doc: Journal,
  { id, title, color }: { id: string; title: string; color?: Color },
  now: number,
): Journal =>
  putFolder(doc, {
    id,
    title: cleanTitle(title),
    createdAt: now,
    updatedAt: now,
    ...(color ? { color } : {}),
  });

export function editFolder(
  doc: Journal,
  id: string,
  change: { title?: string; color?: Color },
  now: number,
): Journal {
  const old = folderById(doc, id);
  if (!old) return doc;
  const title = change.title === undefined ? old.title : cleanTitle(change.title);
  const color = change.color ?? colorOf(old);
  if (title === old.title && color === colorOf(old)) return doc;
  const look = change.color ? { color } : {};
  return putFolder(doc, { ...old, title, ...look, updatedAt: stamp(now, old) });
}

/** Make these the chapters of a folder: they come in, and what else was in it goes out. */
export function fillFolder(doc: Journal, id: string, chapterIds: string[], now: number): Journal {
  let next = doc;
  for (const c of chapters(doc)) {
    const inside = folderOf(doc, c)?.id === id;
    if (inside !== chapterIds.includes(c.id))
      next = editChapter(next, c.id, { folderId: inside ? null : id }, now);
  }
  return next;
}

/** The folder goes away, and its chapters are outside again. They keep pointing to it, for restoreFolder(). */
export function removeFolder(doc: Journal, id: string, now: number): Journal {
  const old = folderById(doc, id);
  return old ? putFolder(doc, { ...old, title: '', updatedAt: stamp(now, old), gone: true }) : doc;
}

export const restoreFolder = (doc: Journal, folder: Folder, now: number): Journal =>
  folderById(doc, folder.id)
    ? doc
    : putFolder(doc, { ...folder, updatedAt: stamp(now, doc.folders[folder.id]) });

/** Save what somebody changed in the options of a folder: the same rules as for changeChapter(). */
export function changeFolder(
  doc: Journal,
  shown: Folder,
  to: { title: string; color: Color; put: string[]; take: string[] },
  now: number,
): Journal {
  const change = {
    ...(cleanTitle(to.title) !== shown.title ? { title: to.title } : {}),
    ...(to.color !== colorOf(shown) ? { color: to.color } : {}),
  };
  if (!Object.keys(change).length && !to.put.length && !to.take.length) return doc;
  const edited = editFolder(restoreFolder(doc, shown, now), shown.id, change, now);
  const inside = chaptersIn(edited, shown.id).map((c) => c.id);
  return fillFolder(edited, shown.id, [...inside.filter((id) => !to.take.includes(id)), ...to.put], now);
}

// ---------- entries

const putEntry = (doc: Journal, entry: Entry): Journal => ({
  ...doc,
  entries: { ...doc.entries, [entryKey(entry.chapterId, entry.date)]: entry },
});
const dropEntry = (doc: Journal, { chapterId, date, updatedAt }: Entry, now: number): Journal =>
  putEntry(doc, { chapterId, date, text: '', updatedAt: Math.max(now, updatedAt + 1), gone: true });

/** Set the whole text of a day. Blank text changes nothing; use deleteEntry to remove an entry. */
export function writeEntry(
  doc: Journal,
  chapterId: string,
  date: DateText,
  text: string,
  now: number,
): Journal {
  mustHave(doc, chapterId);
  if (!isDate(date)) throw new Error(`${date} is not a date`);
  const clean = text.trimEnd();
  if (!clean.trim() || entryOn(doc, chapterId, date)?.text === clean) return doc;
  return putEntry(doc, {
    chapterId,
    date,
    text: clean,
    updatedAt: stamp(now, doc.entries[entryKey(chapterId, date)]),
  });
}

/** Add a paragraph to a day, making the entry if there is none. */
export function addToEntry(
  doc: Journal,
  chapterId: string,
  date: DateText,
  text: string,
  now: number,
): Journal {
  const clean = text.trim();
  if (!clean) return doc;
  return writeEntry(doc, chapterId, date, joinTexts(entryOn(doc, chapterId, date)?.text ?? '', clean), now);
}

/** Give an entry another date. When that day already has an entry, this one is added to it. */
export function moveEntry(
  doc: Journal,
  chapterId: string,
  from: DateText,
  to: DateText,
  now: number,
): Journal {
  const entry = entryOn(doc, chapterId, from);
  if (!entry || from === to) return doc;
  return dropEntry(addToEntry(doc, chapterId, to, entry.text, now), entry, now);
}

export function deleteEntry(
  doc: Journal,
  chapterId: string,
  date: DateText,
  binId: string,
  now: number,
): Journal {
  const entry = entryOn(doc, chapterId, date);
  if (!entry) return doc;
  const binned: BinnedEntry = {
    id: binId,
    chapterId,
    date,
    text: entry.text,
    deletedAt: now,
    updatedAt: now,
  };
  return { ...dropEntry(doc, entry, now), bin: { ...doc.bin, [binId]: binned } };
}

// ---------- the bin

const wipeBinned = (b: BinnedEntry, now: number): BinnedEntry => ({
  ...b,
  text: '',
  updatedAt: stamp(now, b),
  gone: true,
});

/** Put a chapter or an entry back. An entry brings its chapter along when that is in the bin too. */
export function restore(doc: Journal, id: string, now: number): Journal {
  const item = doc.bin[id];
  const chapter = doc.chapters[item?.chapterId ?? id];
  if (!chapter || chapter.gone || item?.gone) return doc;
  const back =
    chapter.deletedAt === null
      ? doc
      : putChapter(doc, { ...chapter, deletedAt: null, updatedAt: stamp(now, chapter) });
  if (!item) return back;
  return {
    ...addToEntry(back, item.chapterId, item.date, item.text, now),
    bin: { ...doc.bin, [id]: wipeBinned(item, now) },
  };
}

/** Really remove what has been in the bin for `days`. */
export function purgeBin(doc: Journal, now: number, days = BIN_DAYS): Journal {
  const old = (deletedAt: number) => now - deletedAt >= days * 86_400_000;
  const goneChapters = new Set(
    Object.values(doc.chapters)
      .filter((c) => !c.gone && c.deletedAt !== null && old(c.deletedAt))
      .map((c) => c.id),
  );
  const goneItems = Object.values(doc.bin).filter(
    (b) => !b.gone && (old(b.deletedAt) || goneChapters.has(b.chapterId)),
  );
  if (!goneChapters.size && !goneItems.length) return doc;

  let next = doc;
  for (const id of goneChapters) {
    for (const entry of entriesOf(next, id)) next = dropEntry(next, entry, now);
    const c = next.chapters[id] as Chapter;
    next = putChapter(next, { ...c, title: '', updatedAt: stamp(now, c), gone: true });
  }
  return {
    ...next,
    bin: { ...next.bin, ...Object.fromEntries(goneItems.map((b) => [b.id, wipeBinned(b, now)])) },
  };
}
