import {
  addFolder,
  changeFolder,
  chapters,
  colorOf,
  type Folder,
  fillFolder,
  folderOf,
  removeFolder,
  restoreFolder,
} from '../domain/journal';
import { button, h } from './dom';
import { colorChoice } from './parts';
import type { Ui } from './ui';

interface Options {
  done?: (id: string) => void;
  /** Called before the folder goes away. */
  leave?: () => void;
}

/** The sheet to make a folder, or to change its name, its colour and what is in it. */
export function folderSheet(ui: Ui, folder: Folder | null, { done, leave }: Options = {}) {
  const { store } = ui.services;
  const { journal } = store;
  let color = colorOf(folder);
  const name = h('input', {
    class: 'field',
    'aria-label': 'Name',
    placeholder: 'Name',
    value: folder?.title ?? '',
    maxlength: 100,
    autocomplete: 'off',
  });
  const boxes = chapters(journal).map((c) => {
    const now = folderOf(journal, c);
    const box = h('input', {
      type: 'checkbox',
      value: c.id,
      checked: folder !== null && now?.id === folder.id,
      'aria-label': c.title,
    });
    const elsewhere = now && now.id !== folder?.id ? `In ${now.title}` : '';
    const row = h(
      'label',
      { class: 'row' },
      h('span', {}, c.title, elsewhere && h('small', {}, elsewhere)),
      box,
    );
    return { box, row, was: box.checked };
  });
  const save = (e: Event) => {
    e.preventDefault();
    if (!name.value.trim()) return name.focus();
    const id = folder?.id ?? ui.newId();
    const changed = boxes.filter(({ box, was }) => box.checked !== was).map(({ box }) => box);
    const put = changed.filter((box) => box.checked).map((box) => box.value);
    const take = changed.filter((box) => !box.checked).map((box) => box.value);
    ui.closeSheet();
    void store.change((doc, now) => {
      const title = name.value;
      return folder
        ? changeFolder(doc, folder, { title, color, put, take }, now)
        : fillFolder(addFolder(doc, { id, title, color }, now), id, put, now);
    });
    done?.(id);
  };
  const remove = () => {
    if (!folder) return;
    ui.closeSheet();
    leave?.();
    void store.change((doc, now) => removeFolder(doc, folder.id, now));
    ui.toast(`“${folder.title}” is gone. Its chapters are on the first screen.`, {
      label: 'Undo',
      run: () => void store.change((doc, now) => restoreFolder(doc, folder, now)),
    });
  };
  ui.sheet(
    folder ? 'Folder' : 'New folder',
    h(
      'form',
      { on: { submit: save } },
      name,
      colorChoice(color, (c) => {
        color = c;
      }),
      h(
        'div',
        {},
        boxes.map(({ row }) => row),
      ),
      h(
        'div',
        { class: 'ends stay' },
        folder ? button('Remove folder', remove) : button('Cancel', () => ui.closeSheet()),
        h('button', { class: 'go' }, folder ? 'Save' : 'Create'),
      ),
    ),
  );
  if (!folder) name.focus();
}
