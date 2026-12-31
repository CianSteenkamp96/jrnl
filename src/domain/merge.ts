// Bringing two copies of the journal together. `base` is what both sides had the last time they
// met, which is how we tell "changed here" from "changed there". The rule above all others: words
// that somebody wrote are never lost.

import {
  type Chapter,
  complete,
  type Entry,
  emptyJournal,
  type Folder,
  type Journal,
  joinTexts,
} from './journal';

const OTHER_VERSION = '[Also written on another device:]';

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** Both texts changed since `base`. The result is the same whichever device works it out. */
export function mergeText(base: string, older: string, newer: string): string {
  if (older.startsWith(newer)) return older;
  if (newer.startsWith(older)) return newer;
  if (older.startsWith(base) && newer.startsWith(base)) {
    const [a, b] = [older.slice(base.length), newer.slice(base.length)];
    // Text that goes on in the same paragraph may not be torn apart, perhaps in the middle of a word.
    const goesOn = (added: string) => base !== '' && !added.startsWith('\n');
    if (!goesOn(a) && !goesOn(b)) return joinTexts(base, a.trim(), b.trim());
    if (!goesOn(b)) return joinTexts(older, b.trim());
    if (!goesOn(a)) return joinTexts(newer, a.trim());
  }
  return joinTexts(newer, OTHER_VERSION, older);
}

interface Rec {
  updatedAt: number;
  gone?: true;
}
const inOrder = <T extends Rec>(a: T, b: T): [older: T, newer: T] =>
  a.updatedAt < b.updatedAt || (a.updatedAt === b.updatedAt && JSON.stringify(a) < JSON.stringify(b))
    ? [a, b]
    : [b, a];

function mergeRecords<T extends Rec>(
  base: Record<string, T>,
  local: Record<string, T>,
  remote: Record<string, T>,
  bothChanged: (base: T | undefined, older: T, newer: T) => T,
  /** Would words be lost if we forget this copy? */
  hasMore: (copy: T, kept: T[]) => boolean = () => false,
): Record<string, T> {
  const pick = (b: T | undefined, l: T | undefined, r: T | undefined): T | undefined => {
    if (!l || !r) return l ?? r;
    if (same(l, r)) return l;
    // A copy older than the last one we saw was written by a device that had missed it.
    if (b && l.updatedAt < b.updatedAt) return hasMore(l, [b, r]) ? bothChanged(b, l, r) : r;
    if (b && r.updatedAt < b.updatedAt) return hasMore(r, [b, l]) ? bothChanged(b, r, l) : l;
    if (same(l, b)) return r;
    if (same(r, b)) return l;
    return bothChanged(b, ...inOrder(l, r));
  };
  const ids = [...new Set([...Object.keys(local), ...Object.keys(remote)])].sort();
  return Object.fromEntries(ids.map((id) => [id, pick(base[id], local[id], remote[id]) as T]));
}

const alive = <T extends Rec>(older: T, newer: T): T | null =>
  older.gone === newer.gone ? null : older.gone ? newer : older;

const mergeEntry = (base: Entry | undefined, older: Entry, newer: Entry): Entry => {
  const survivor = alive(older, newer);
  // Newer than both, so that no device mistakes the merged version for one it has already seen.
  if (survivor) return { ...survivor, updatedAt: newer.updatedAt + 1 };
  return {
    ...newer,
    text: mergeText(base?.text ?? '', older.text, newer.text),
    updatedAt: newer.updatedAt + 1,
  };
};

const mergeChapter = (base: Chapter | undefined, older: Chapter, newer: Chapter): Chapter => {
  const survivor = alive(older, newer);
  if (survivor) return { ...survivor, updatedAt: newer.updatedAt + 1 };
  const field = <K extends keyof Chapter>(k: K): Chapter[K] =>
    base && newer[k] === base[k] ? older[k] : newer[k];
  return {
    ...newer,
    title: field('title'),
    color: field('color'),
    deletedAt: field('deletedAt'),
    ...('folderId' in older || 'folderId' in newer ? { folderId: field('folderId') ?? null } : {}),
    updatedAt: newer.updatedAt + 1,
  };
};

const mergeFolder = (base: Folder | undefined, older: Folder, newer: Folder): Folder => {
  const survivor = alive(older, newer);
  if (survivor) return { ...survivor, updatedAt: newer.updatedAt + 1 };
  const color = base && newer.color === base.color ? older.color : newer.color;
  return {
    ...newer,
    title: base && newer.title === base.title ? older.title : newer.title,
    ...(color ? { color } : {}),
    updatedAt: newer.updatedAt + 1,
  };
};

/** Writing in a chapter while another device deleted it brings the chapter back. */
function reviveChapters(merged: Journal, sides: Journal[]): Journal {
  const chapters = { ...merged.chapters };
  for (const e of Object.values(merged.entries)) {
    const c = chapters[e.chapterId];
    if (e.gone || !c || c.deletedAt === null || (!c.gone && e.updatedAt <= c.deletedAt)) continue;
    const known = c.gone ? sides.map((s) => s.chapters[c.id]).find((x) => x && !x.gone) : c;
    if (!known) continue;
    chapters[c.id] = { ...known, deletedAt: null, updatedAt: Math.max(c.updatedAt, e.updatedAt) + 1 };
  }
  return { ...merged, chapters };
}

/**
 * A device that emptied its bin removed everything in a chapter, and then the chapter turned out to be
 * in use elsewhere. Bring back what the other device still has of it.
 */
function reviveContents(merged: Journal, one: Journal, two: Journal): Journal {
  const back = <T extends Rec & { chapterId: string }>(from: (doc: Journal) => Record<string, T>) =>
    Object.fromEntries(
      Object.entries(from(merged)).map(([id, record]) => {
        const { chapterId } = record;
        const emptied = one.chapters[chapterId]?.gone || two.chapters[chapterId]?.gone;
        if (!record.gone || !emptied || merged.chapters[chapterId]?.gone) return [id, record];
        const kept = [from(one)[id], from(two)[id]].find((r) => r && !r.gone);
        return [id, kept ? { ...kept, updatedAt: record.updatedAt + 1 } : record];
      }),
    );
  return { ...merged, entries: back((doc) => doc.entries), bin: back((doc) => doc.bin) };
}

/**
 * A version from before folders renames a chapter without knowing that it is in a folder. A chapter that ever was in
 * one keeps saying where it is, so when only one side says it, the other did not know.
 */
const placed = (doc: Journal, other: Journal): Journal => ({
  ...doc,
  chapters: Object.fromEntries(
    Object.entries(doc.chapters).map(([id, c]) => {
      const folderId = other.chapters[id]?.folderId;
      return [id, c.folderId === undefined && folderId !== undefined ? { ...c, folderId } : c];
    }),
  ),
});

export function merge(base: Journal | null, one: Journal, two: Journal): Journal {
  const b = complete(base ?? emptyJournal());
  const [local, remote] = [placed(complete(one), two), placed(complete(two), one)];
  const inBin = (e: Entry) =>
    [local, remote].some((doc) =>
      Object.values(doc.bin).some(
        (x) => x.chapterId === e.chapterId && x.date === e.date && x.text.includes(e.text),
      ),
    );
  const hasMore = (e: Entry, kept: Entry[]) =>
    !e.gone && !kept.some((k) => k.text.includes(e.text)) && !inBin(e);
  const merged: Journal = {
    chapters: mergeRecords(b.chapters, local.chapters, remote.chapters, mergeChapter),
    entries: mergeRecords(b.entries, local.entries, remote.entries, mergeEntry, hasMore),
    bin: mergeRecords(b.bin, local.bin, remote.bin, (_, older, newer) => (older.gone ? older : newer)),
    folders: mergeRecords(b.folders, local.folders, remote.folders, mergeFolder),
  };
  return reviveContents(reviveChapters(merged, [local, remote, b]), local, remote);
}

/** Do two copies hold the same records, whatever order they are in? */
export const sameJournal = (a: Journal, b: Journal): boolean => {
  const sorted = (doc: Journal) =>
    JSON.stringify(
      [doc.chapters, doc.entries, doc.bin, complete(doc).folders].map((m) =>
        Object.entries(m).sort(([x], [y]) => (x < y ? -1 : 1)),
      ),
    );
  return sorted(a) === sorted(b);
};
