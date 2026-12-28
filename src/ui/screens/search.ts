import { shortDate } from '../../domain/dates';
import { chapters } from '../../domain/journal';
import { search } from '../../domain/search';
import { button, h } from '../dom';
import { bar } from '../parts';
import type { MakeScreen } from '../ui';
import { chapterScreen } from './chapter';
import { entryScreen } from './entry';

export const searchScreen =
  (state = { query: '' }): MakeScreen =>
  (ui) => {
    const list = h('div', { class: 'body' });
    const show = () => {
      const { store, lock } = ui.services;
      const found = search(store.journal, state.query);
      found.entries = found.entries.filter((hit) => !lock.isClosed(hit.chapterId));
      const closed = chapters(store.journal).some((c) => lock.isClosed(c.id));
      const nothing = !found.chapters.length && !found.entries.length;
      list.replaceChildren(
        ...found.chapters.map((c) =>
          button(h('strong', {}, c.title), () => ui.open(chapterScreen(c.id)), {
            class: `chapter c-${c.color}`,
          }),
        ),
        ...found.entries.map((hit) =>
          button(
            [
              h('b', {}, `${hit.title}, ${shortDate(hit.date, ui.today())}`),
              h('span', {}, hit.before, h('mark', {}, hit.match), hit.after),
            ],
            () => ui.open(entryScreen({ chapterId: hit.chapterId, date: hit.date, add: false })),
            { class: 'entry' },
          ),
        ),
        ...(nothing && state.query.trim() ? [h('p', { class: 'none' }, 'Nothing found.')] : []),
        ...(closed && state.query.trim()
          ? [h('p', { class: 'hint' }, 'Locked chapters are not searched.')]
          : []),
      );
    };
    const input = h('input', {
      type: 'search',
      class: 'field',
      'aria-label': 'Search all chapters',
      placeholder: 'Search all chapters',
      value: state.query,
      on: {
        input: () => {
          state.query = input.value;
          show();
        },
      },
    });
    show();
    if (!state.query) queueMicrotask(() => input.focus());
    return {
      el: h('div', { class: 'screen' }, bar(ui, 'Search'), h('div', { class: 'above' }, input), list),
      changed: show,
    };
  };
