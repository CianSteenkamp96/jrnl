// Pieces that several screens share.

import {
  addChapter,
  type Chapter,
  COLORS,
  type Color,
  deleteChapter,
  editChapter,
  restore,
} from '../domain/journal';
import { button, choices, h, icon, iconButton } from './dom';
import type { Ui } from './ui';

export const bar = (ui: Ui, title: string, ...actions: HTMLElement[]) =>
  h('header', { class: 'bar' }, iconButton('back', 'Back', ui.back), h('h1', {}, title), actions);

export const writeToday = (click: () => void) =>
  button([icon('pen'), 'Write today'], click, { class: 'fab' });

/** A row in Settings that can be tapped. */
export const row = (title: string, hint: string, click: () => void) =>
  button(h('span', {}, title, hint && h('small', {}, hint)), click, { class: 'row' });

export const toggle = (title: string, hint: string, on: boolean, click: () => void) =>
  button([h('span', {}, title, h('small', {}, hint)), h('i', { class: 'switch' })], click, {
    class: 'row',
    role: 'switch',
    'aria-checked': String(on),
  });

export const pickFile = (
  label: string,
  hint: string,
  accept: string,
  read: (name: string, text: string) => void,
) => {
  const input = h('input', {
    type: 'file',
    accept,
    'aria-label': label,
    on: {
      change: async () => {
        const file = input.files?.[0];
        if (file) read(file.name, await file.text());
        input.value = '';
      },
    },
  });
  return h('label', { class: 'row file' }, h('span', {}, label, h('small', {}, hint)), input);
};

const capital = (word: string) => word[0]?.toUpperCase() + word.slice(1);
const colorNames = COLORS.map((c) => [c, capital(c)] as const);

/** The sheet to make a chapter, or to change its name and colour. */
export function chapterSheet(ui: Ui, chapter: Chapter | null, done: (id: string) => void) {
  const { store } = ui.services;
  let color: Color = chapter?.color ?? nextColor(ui);
  const title = h('input', {
    class: 'field',
    'aria-label': 'Title',
    placeholder: 'Title',
    value: chapter?.title ?? '',
    maxlength: 100,
    autocomplete: 'off',
  });
  const save = (e: Event) => {
    e.preventDefault();
    if (!title.value.trim()) return title.focus();
    const id = chapter?.id ?? ui.newId();
    ui.closeSheet();
    void store.change((doc, now) =>
      chapter
        ? editChapter(doc, id, { title: title.value, color }, now)
        : addChapter(doc, { id, title: title.value, color }, now),
    );
    done(id);
  };
  const remove = () => {
    if (!chapter) return;
    ui.closeSheet();
    ui.back();
    void store.change((doc, now) => deleteChapter(doc, chapter.id, now));
    ui.toast(`“${chapter.title}” is in the bin.`, {
      label: 'Undo',
      run: () => void store.change((doc, now) => restore(doc, chapter.id, now)),
    });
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
      h(
        'div',
        { class: 'ends' },
        chapter ? button('Delete chapter', remove) : button('Cancel', () => ui.closeSheet()),
        h('button', { class: 'go' }, chapter ? 'Save' : 'Create'),
      ),
    ),
  );
  if (!chapter) title.focus();
}

/** The colour that has been used least. */
export function nextColor(ui: Ui): Color {
  const used = Object.values(ui.services.store.journal.chapters)
    .filter((c) => !c.gone)
    .map((c) => c.color);
  const count = (c: Color) => used.filter((u) => u === c).length;
  return COLORS.reduce((best, c) => (count(c) < count(best) ? c : best));
}
