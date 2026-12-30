import { chaptersIn, folderById } from '../../domain/journal';
import { chapterList } from '../chapterList';
import { chapterSheet } from '../chapterSheet';
import { h, iconButton } from '../dom';
import { folderSheet } from '../folderSheet';
import { bar } from '../parts';
import type { MakeScreen } from '../ui';
import { chapterScreen } from './chapter';
import { askAbout, jurnoScreen } from './jurno';

export const folderScreen =
  (id: string): MakeScreen =>
  (ui) => {
    const { journal } = ui.services.store;
    const folder = folderById(journal, id);
    if (!folder)
      return {
        el: h('div', { class: 'screen' }, bar(ui, ''), h('p', { class: 'none' }, 'This folder is gone.')),
      };
    const list = chaptersIn(journal, id);
    const create = () =>
      chapterSheet(ui, null, { folderId: id, done: (chapter) => ui.open(chapterScreen(chapter)) });
    return {
      el: h(
        'div',
        { class: 'screen' },
        bar(
          ui,
          folder.title,
          ...(list.length
            ? [iconButton('ask', 'Ask Jurno', () => ui.open(jurnoScreen(askAbout(ui, { folderId: id }))))]
            : []),
          iconButton('plus', 'New chapter', create),
          iconButton('more', 'Folder options', () => folderSheet(ui, folder, { leave: ui.back })),
        ),
        h(
          'div',
          { class: 'body chapters' },
          chapterList(ui, list),
          list.length === 0 && h('p', { class: 'none' }, 'There are no chapters in this folder yet.'),
        ),
      ),
    };
  };
