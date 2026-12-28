import { longDate } from '../../domain/dates';
import { chapterById, deleteEntry, type Entry, entriesOf } from '../../domain/journal';
import { chapterSheet } from '../chapterSheet';
import { button, h, iconButton, onHold } from '../dom';
import { bar, binChapter, binned, deleteSheet, writeToday } from '../parts';
import type { MakeScreen } from '../ui';
import { entryScreen } from './entry';
import { askAbout, jurnoScreen } from './jurno';
import { aboutChapter } from './lock';

/** A chapter reads as one long page, starting at the latest entry. */
export const chapterScreen = (id: string): MakeScreen =>
  aboutChapter(
    () => id,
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
      const askDelete = () => {
        const n = entries.length;
        const what = n === 0 ? '' : n === 1 ? ' and its entry' : ` and its ${n} entries`;
        const text = `“${chapter.title}”${what} ${n ? 'go' : 'goes'} to the bin.`;
        deleteSheet(ui, 'Delete chapter', text, () => {
          ui.back();
          binChapter(ui, chapter);
        });
      };
      const askDeleteEntry = ({ date }: Entry) =>
        deleteSheet(ui, longDate(date, ui.today()), 'This entry goes to the bin.', () => {
          const binId = ui.newId();
          void ui.services.store.change((doc, now) => deleteEntry(doc, id, date, binId, now));
          binned(ui, 'The entry', binId);
        });
      const el = h(
        'div',
        { class: `screen paper c-${chapter.color}` },
        bar(
          ui,
          chapter.title,
          iconButton('ask', 'Ask Jurno', () => ui.open(jurnoScreen(askAbout(ui, { chapterId: id })))),
          iconButton('bin', 'Delete chapter', askDelete),
          iconButton('more', 'Chapter options', () => chapterSheet(ui, chapter, { leave: ui.back })),
        ),
        h(
          'div',
          { class: 'body', 'data-start': 'end' },
          entries.map((e) =>
            onHold(
              button(
                [h('b', {}, longDate(e.date, ui.today())), h('span', {}, e.text)],
                () => ui.open(entryScreen({ chapterId: id, date: e.date, add: false })),
                { class: 'entry' },
              ),
              () => askDeleteEntry(e),
            ),
          ),
          entries.length === 0 && h('p', { class: 'none' }, 'Nothing here yet.'),
        ),
        writeToday(() => ui.open(entryScreen({ chapterId: id, date: ui.today(), add: true }))),
      );
      return { el };
    },
  );
