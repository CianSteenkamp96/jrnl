import {
  addChapter,
  addFolder,
  type Chapter,
  COLORS,
  type Color,
  changeChapter,
  folderOf,
  folders,
} from '../domain/journal';
import { button, choices, h } from './dom';
import { binChapter, nextColor, toggle } from './parts';
import { turnOnLock } from './password';
import type { Ui } from './ui';

const NEW = 'new';
const capital = (word: string) => word[0]?.toUpperCase() + word.slice(1);
const colorNames = COLORS.map((c) => [c, capital(c)] as const);

interface Options {
  /** For a new chapter: the folder it starts in. */
  folderId?: string | null;
  done?: (id: string) => void;
  /** Called before the chapter goes to the bin. */
  leave?: () => void;
}

/** The sheet to make a chapter, or to change everything about it except its entries. */
export function chapterSheet(ui: Ui, chapter: Chapter | null, { folderId, done, leave }: Options = {}) {
  const { store, lock } = ui.services;
  const { journal } = store;
  const shown = chapter && { ...chapter, folderId: folderOf(journal, chapter)?.id ?? null };
  let color: Color = chapter?.color ?? nextColor(ui);
  const title = h('input', {
    class: 'field',
    'aria-label': 'Title',
    placeholder: 'Title',
    value: chapter?.title ?? '',
    maxlength: 100,
    autocomplete: 'off',
  });
  const newFolder = h('input', {
    class: 'field',
    'aria-label': 'Name of the folder',
    placeholder: 'Name of the folder',
    maxlength: 100,
    autocomplete: 'off',
    hidden: true,
  });
  const folder = h(
    'select',
    {
      'aria-label': 'Folder',
      on: {
        change: () => {
          newFolder.hidden = folder.value !== NEW;
          if (!newFolder.hidden) newFolder.focus();
        },
      },
    },
    h('option', { value: '' }, 'No folder'),
    folders(journal).map((f) => h('option', { value: f.id }, f.title)),
    h('option', { value: NEW }, 'New folder…'),
  );
  folder.value = (shown ? shown.folderId : folderId) ?? '';

  const wasLocked = chapter !== null && lock.isLocked(chapter.id);
  let locked = wasLocked;
  const lockSwitch = toggle('Lock this chapter', 'Asks for your password or fingerprint', locked, () => {
    locked = !locked;
    lockSwitch.setAttribute('aria-checked', String(locked));
  });

  const save = (e: Event) => {
    e.preventDefault();
    if (!title.value.trim()) return title.focus();
    const making = folder.value === NEW;
    if (making && !newFolder.value.trim()) return newFolder.focus();
    const id = chapter?.id ?? ui.newId();
    const inFolder = making ? ui.newId() : folder.value || null;
    const about = { title: title.value, color, folderId: inFolder };
    ui.closeSheet();
    void store.change((doc, now) => {
      const ready = making && inFolder ? addFolder(doc, { id: inFolder, title: newFolder.value }, now) : doc;
      return shown ? changeChapter(ready, shown, about, now) : addChapter(ready, { id, ...about }, now);
    });
    done?.(id);
    if (locked && !wasLocked) void turnOnLock(ui, { chapter: id });
    if (!locked && wasLocked) void lock.turnOff({ chapter: id }).then(ui.refresh);
  };
  const remove = () => {
    if (!chapter) return;
    ui.closeSheet();
    leave?.();
    binChapter(ui, chapter);
  };
  ui.sheet(
    chapter ? 'Chapter' : 'New chapter',
    h(
      'form',
      { on: { submit: save } },
      title,
      h(
        'div',
        { class: 'colors' },
        choices(
          'Colour',
          colorNames,
          color,
          (c) => {
            color = c;
          },
          () => null,
        ),
      ),
      h('div', {}, h('label', { class: 'row' }, h('span', {}, 'Folder'), folder), newFolder, lockSwitch),
      h(
        'div',
        { class: 'ends stay' },
        chapter ? button('Delete chapter', remove) : button('Cancel', () => ui.closeSheet()),
        h('button', { class: 'go' }, chapter ? 'Save' : 'Create'),
      ),
    ),
  );
  if (!chapter) title.focus();
}
