import { chapterById } from '../../domain/journal';
import { h } from '../dom';
import { bar } from '../parts';
import { proof } from '../password';
import type { MakeScreen, Ui } from '../ui';

const door = (ui: Ui, title: string, proved: () => void) => {
  const { submit, password, message, finger } = proof(ui, proved);
  return h(
    'form',
    { class: 'lock', on: { submit } },
    h('h1', {}, title),
    password,
    message,
    h('button', { class: 'go' }, 'Unlock'),
    finger,
  );
};

/** Covers the whole app until the password or a fingerprint is right. */
export const lockScreen =
  (unlocked: () => void): MakeScreen =>
  (ui) => ({
    el: h(
      'div',
      { class: 'screen' },
      door(ui, 'JRNL', () => {
        ui.services.lock.unlock();
        unlocked();
      }),
    ),
  });

/**
 * A screen that shows something of these chapters. Every one of them is made with this: while one of the chapters is
 * closed, it asks for the password instead. They stay open as long as a screen about them is on the way back.
 */
export function aboutChapters(chapterIds: () => string[], title: string, make: MakeScreen): MakeScreen {
  const guarded: MakeScreen = (ui: Ui) => {
    const { lock, store } = ui.services;
    const ids = chapterIds();
    if (!ids.some((id) => lock.isClosed(id))) return make(ui);
    const open = () => {
      if (!ui.isAt(guarded)) return; // gone elsewhere in the meantime
      for (const id of ids) lock.openChapter(id);
      ui.redraw();
    };
    const name = ids.length === 1 ? chapterById(store.journal, ids[0] as string)?.title : null;
    return {
      el: h('div', { class: 'screen' }, bar(ui, ''), door(ui, name ?? title, open)),
      changed: () => {}, // somebody may be typing the password
    };
  };
  guarded.chapterIds = chapterIds;
  return guarded;
}
export const aboutChapter = (chapterId: () => string, make: MakeScreen): MakeScreen =>
  aboutChapters(() => [chapterId()], 'Locked', make);
