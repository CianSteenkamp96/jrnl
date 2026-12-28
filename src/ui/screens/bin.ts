import { longDate, shortDate, toDate } from '../../domain/dates';
import { BIN_DAYS, type BinItem, binned, purgeBin, restore } from '../../domain/journal';
import { button, h } from '../dom';
import { bar } from '../parts';
import { guarded } from '../password';
import type { MakeScreen } from '../ui';

export const binScreen: MakeScreen = (ui) => {
  const { store, lock } = ui.services;
  const items = binned(store.journal);
  const isSecret = (item: BinItem) =>
    lock.isLocked(item.kind === 'chapter' ? item.id : (store.journal.bin[item.id]?.chapterId ?? ''));
  const describe = (item: BinItem) =>
    item.kind === 'chapter'
      ? [
          h('b', {}, item.title),
          h('span', {}, `Chapter with ${item.entries} ${item.entries === 1 ? 'entry' : 'entries'}`),
        ]
      : [
          h('b', {}, `${item.title}, ${longDate(item.date, ui.today())}`),
          h('span', {}, isSecret(item) ? 'Locked' : item.text),
        ];
  const empty = () =>
    ui.sheet(
      'Empty the bin?',
      h('p', {}, 'What is in it will be gone for good, also in Google Drive.'),
      h(
        'div',
        { class: 'ends' },
        button('Cancel', () => ui.closeSheet()),
        button(
          'Empty the bin',
          () => {
            ui.closeSheet();
            void store.change((doc, now) => purgeBin(doc, now, 0));
          },
          { class: 'go' },
        ),
      ),
    );
  return {
    el: h(
      'div',
      { class: 'screen' },
      bar(ui, 'Bin'),
      h(
        'div',
        { class: 'body' },
        items.length
          ? h('p', { class: 'hint' }, `Things stay here for ${BIN_DAYS} days.`)
          : h('p', { class: 'none' }, 'The bin is empty.'),
        items.map((item) =>
          h(
            'div',
            { class: 'block' },
            describe(item),
            h(
              'div',
              { class: 'ends' },
              h('small', {}, `Deleted: ${shortDate(toDate(new Date(item.deletedAt)), ui.today())}`),
              button('Put back', () => void store.change((doc, now) => restore(doc, item.id, now))),
            ),
          ),
        ),
        items.length > 0 &&
          button(
            'Empty the bin',
            () => (items.some(isSecret) ? guarded(ui, 'Empty the bin?', empty) : empty()),
            { class: 'plain' },
          ),
      ),
    ),
  };
};
