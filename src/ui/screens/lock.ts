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
 * A screen that shows a chapter. Every one of them is made with this: while the chapter is closed, it asks for the
 * password instead. The chapter stays open as long as a screen about it is on the way back.
 */
export const aboutChapter = (chapterId: () => string | null, make: MakeScreen): MakeScreen =>
  Object.assign(
    (ui: Ui) => {
      const { lock, store } = ui.services;
      const id = chapterId();
      if (!id || !lock.isClosed(id)) return make(ui);
      const open = () => {
        if (!ui.isAbout(id)) return; // gone elsewhere in the meantime
        lock.openChapter(id);
        ui.redraw();
      };
      return {
        el: h(
          'div',
          { class: 'screen' },
          bar(ui, ''),
          door(ui, chapterById(store.journal, id)?.title ?? 'Locked', open),
        ),
        changed: () => {}, // somebody may be typing the password
      };
    },
    { chapterId },
  );
