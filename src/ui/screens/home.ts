import { chapters, chaptersIn, type Folder, folders } from '../../domain/journal';
import { chapterList } from '../chapterList';
import { chapterSheet } from '../chapterSheet';
import { button, h, icon, iconButton, onHold } from '../dom';
import { folderSheet } from '../folderSheet';
import { timeOf, writeToday } from '../parts';
import type { MakeScreen } from '../ui';
import { chapterScreen } from './chapter';
import { entryScreen } from './entry';
import { folderScreen } from './folder';
import { askAbout, jurnoScreen } from './jurno';
import { searchScreen } from './search';
import { settingsScreen } from './settings';

export const homeScreen: MakeScreen = (ui) => {
  const { journal } = ui.services.store;
  const list = chapters(journal);
  const create = () => chapterSheet(ui, null, { done: (id) => ui.open(chapterScreen(id)) });
  const createFolder = () => folderSheet(ui, null, { done: (id) => ui.open(folderScreen(id)) });
  const [latest] = list;
  const folderRow = (f: Folder) => {
    const { length } = chaptersIn(journal, f.id);
    const size = length ? `${length} ${length === 1 ? 'chapter' : 'chapters'}` : 'Empty';
    const strip = button(
      [h('strong', {}, icon('folder'), f.title), h('small', {}, size)],
      () => ui.open(folderScreen(f.id)),
      { class: 'chapter c-grey' },
    );
    return onHold(strip, () => folderSheet(ui, f));
  };
  const { warning } = ui.services.backupWatch;
  const late = warning?.since
    ? `Not backed up since ${timeOf(ui, warning.since).replace('Today', 'today')}`
    : 'Not backed up yet';
  const el = h(
    'div',
    { class: 'screen' },
    h(
      'header',
      { class: 'bar' },
      h('h1', {}, 'JRNL'),
      iconButton('plus', 'New chapter', create),
      iconButton('search', 'Search', () => ui.open(searchScreen())),
      iconButton('ask', 'Ask Jurno', () => ui.open(jurnoScreen(askAbout(ui)))),
      iconButton('settings', 'Settings', () => ui.open(settingsScreen)),
    ),
    h(
      'div',
      { class: 'body chapters' },
      warning && button(late, () => ui.open(settingsScreen), { class: 'plain warn' }),
      folders(journal).map(folderRow),
      chapterList(ui, chaptersIn(journal, null)),
      list.length > 0 && button('New folder', createFolder, { class: 'plain' }),
      list.length === 0 &&
        h(
          'div',
          { class: 'empty' },
          h('h2', {}, 'Start with a chapter'),
          h(
            'p',
            {},
            'A chapter is a title with a colour. It holds one entry for each day that you write in it.',
          ),
          h('p', {}, 'Coming from ColorNote? Bring your notes along in Settings.'),
        ),
    ),
    latest &&
      writeToday(() => {
        ui.open(chapterScreen(latest.id));
        ui.open(entryScreen({ chapterId: latest.id, date: ui.today(), add: true }));
      }),
  );
  return { el };
};
