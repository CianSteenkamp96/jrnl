import { longDate } from '../../domain/dates';
import { chapterById, entriesOf } from '../../domain/journal';
import { button, h, iconButton } from '../dom';
import { bar, chapterSheet, writeToday } from '../parts';
import type { MakeScreen } from '../ui';
import { entryScreen } from './entry';
import { askAbout, jurnoScreen } from './jurno';

/** A chapter reads as one long page, starting at the latest entry. */
export const chapterScreen =
  (id: string): MakeScreen =>
  (ui) => {
    const { journal } = ui.services.store;
    const chapter = chapterById(journal, id);
    if (!chapter)
      return {
        el: h(
          'div',
          { class: 'screen' },
          bar(ui, ''),
          h('p', { class: 'none' }, 'This chapter is in the bin.'),
        ),
      };
    const entries = entriesOf(journal, id);
    const el = h(
      'div',
      { class: `screen paper c-${chapter.color}` },
      bar(
        ui,
        chapter.title,
        iconButton('ask', 'Ask Jurno', () => ui.open(jurnoScreen(askAbout(ui, { chapterId: id })))),
        iconButton('color', 'Name and colour', () => chapterSheet(ui, chapter, () => {})),
      ),
      h(
        'div',
        { class: 'body', 'data-start': 'end' },
        entries.map((e) =>
          button(
            [h('b', {}, longDate(e.date, ui.today())), h('span', {}, e.text)],
            () => ui.open(entryScreen({ chapterId: id, date: e.date, add: false })),
            { class: 'entry' },
          ),
        ),
        entries.length === 0 && h('p', { class: 'none' }, 'Nothing here yet.'),
      ),
      writeToday(() => ui.open(entryScreen({ chapterId: id, date: ui.today(), add: true }))),
    );
    return { el };
  };
