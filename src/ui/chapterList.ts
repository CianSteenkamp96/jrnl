import { shortDate } from '../domain/dates';
import { type Chapter, entriesOf } from '../domain/journal';
import { chapterSheet } from './chapterSheet';
import { button, h, icon, onHold } from './dom';
import { afterProof } from './password';
import { chapterScreen } from './screens/chapter';
import type { Ui } from './ui';

/** Chapters as strips of colour. Tapping opens one, holding offers its options. */
export const chapterList = (ui: Ui, list: Chapter[]) =>
  list.map((c) => {
    const { lock, store } = ui.services;
    const last = entriesOf(store.journal, c.id).at(-1);
    const strip = button(
      [
        h('strong', {}, c.title),
        h(
          'small',
          {},
          lock.isLocked(c.id) && icon('lock'),
          last ? shortDate(last.date, ui.today()) : 'Empty',
        ),
      ],
      () => ui.open(chapterScreen(c.id)),
      { class: `chapter c-${c.color}` },
    );
    const options = () => chapterSheet(ui, c);
    return onHold(strip, () =>
      lock.isClosed(c.id) ? afterProof(ui, c.title, 'Continue', options) : options(),
    );
  });
