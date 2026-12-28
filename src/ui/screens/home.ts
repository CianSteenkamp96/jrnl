import { shortDate } from '../../domain/dates';
import { chapters, entriesOf } from '../../domain/journal';
import { button, h, iconButton, onHold } from '../dom';
import { chapterSheet, writeToday } from '../parts';
import type { MakeScreen } from '../ui';
import { chapterScreen } from './chapter';
import { entryScreen } from './entry';
import { askAbout, jurnoScreen } from './jurno';
import { searchScreen } from './search';
import { settingsScreen } from './settings';

export const homeScreen: MakeScreen = (ui) => {
  const { journal } = ui.services.store;
  const list = chapters(journal);
  const create = () => chapterSheet(ui, null, (id) => ui.open(chapterScreen(id)));
  const [latest] = list;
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
      list.map((c) => {
        const last = entriesOf(journal, c.id).at(-1);
        const strip = button(
          [h('strong', {}, c.title), h('small', {}, last ? shortDate(last.date, ui.today()) : 'Empty')],
          () => ui.open(chapterScreen(c.id)),
          { class: `chapter c-${c.color}` },
        );
        return onHold(strip, () => chapterSheet(ui, c));
      }),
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
