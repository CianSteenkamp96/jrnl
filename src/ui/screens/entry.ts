import { EntryDraft } from '../../app/entryDraft';
import { type DateText, isDate, longDate } from '../../domain/dates';
import { chapterById, entryOn, writeEntry } from '../../domain/journal';
import { dictationBar } from '../dictationBar';
import { button, h, iconButton } from '../dom';
import { bar, binned } from '../parts';
import type { MakeScreen } from '../ui';
import { askJurno } from './jurno';
import { aboutChapter } from './lock';

const SAVE_AFTER = 500;

/** Writing in one entry. `at` stays the same object while the app is locked, so that writing goes on where it was. */
export const entryScreen = (at: { chapterId: string; date: DateText; add: boolean }): MakeScreen =>
  aboutChapter(
    () => at.chapterId,
    (ui) => {
      const { store, lock } = ui.services;
      let binId = '';
      const draft = new EntryDraft(store, at, () => {
        binId = ui.newId();
        return binId;
      });
      const chapter = chapterById(store.journal, at.chapterId);

      const text = h('textarea', {
        'aria-label': 'Entry',
        placeholder: 'Write or dictate…',
        autocapitalize: 'sentences',
        on: { input: () => typed() },
      });
      const show = () => {
        if (text.value !== draft.text) text.value = draft.text;
        dateText.textContent = longDate(draft.date, ui.today());
        date.value = draft.date;
      };
      let timer = 0;
      const save = () => {
        clearTimeout(timer);
        void draft.save();
      };
      const typed = () => {
        draft.text = text.value;
        clearTimeout(timer);
        timer = window.setTimeout(save, SAVE_AFTER);
      };

      const dateText = h('span');
      const date = h('input', {
        type: 'date',
        'aria-label': 'Date',
        max: ui.today(),
        on: {
          click: () => date.showPicker?.(),
          change: async () => {
            if (!isDate(date.value) || date.value === draft.date) return show();
            clearTimeout(timer);
            dictation.leave();
            draft.text = text.value;
            const moving = draft.moveTo(date.value);
            at.date = draft.date;
            show();
            const result = await moving;
            if (result === 'joined') ui.toast('That day already had an entry, so they are together now.');
          },
        },
      });
      const remove = async () => {
        clearTimeout(timer);
        dictation.leave({ tidy: false });
        draft.text = text.value;
        const had = draft.text.trim() !== '';
        const id = await draft.delete();
        text.value = '';
        ui.back();
        if (had) binned(ui, 'The entry', id);
      };

      const ask = () => {
        const { chapterId } = at;
        askJurno(ui, { chapterId, when: 'dates', from: draft.date, to: draft.date });
      };

      const dictation = dictationBar(ui, text, typed, {
        allowed: () => !lock.isLocked(at.chapterId),
        later: (change) => {
          const { chapterId, date } = at;
          const entry = chapterById(store.journal, chapterId) && entryOn(store.journal, chapterId, date);
          const next = entry && change(entry.text);
          if (!next) return false;
          void store.change((doc, now) => writeEntry(doc, chapterId, date, next, now));
          return true;
        },
      });
      show();
      const el = h(
        'div',
        { class: `screen paper c-${chapter?.color ?? 'grey'}` },
        bar(
          ui,
          chapter?.title ?? '',
          iconButton('ask', 'Ask Jurno', ask),
          iconButton('bin', 'Delete entry', remove),
          button('Done', ui.back),
        ),
        h('label', { class: 'date' }, dateText, date),
        text,
        dictation.el,
      );
      queueMicrotask(() => {
        text.focus({ preventScroll: true });
        text.setSelectionRange(text.value.length, text.value.length);
        text.scrollTop = text.scrollHeight;
      });

      return {
        el,
        changed: () => {
          draft.text = text.value;
          if (!draft.refresh()) return;
          const before = text.value;
          const { selectionStart } = text;
          show();
          // Stay in the same place in the words that were being written.
          const added = text.value.startsWith(before) ? 0 : text.value.length - before.length;
          const cursor = Math.max(0, selectionStart + added);
          text.setSelectionRange(cursor, cursor);
        },
        background: () => dictation.leave(),
        pause: () => {
          draft.text = text.value;
          save();
        },
        leave: () => {
          clearTimeout(timer);
          dictation.leave();
          draft.text = text.value;
          const before = draft.text;
          void draft.finish().then((result) => {
            if (result === 'binned') binned(ui, 'The entry', binId);
          });
          if (before.trim()) at.add = false;
        },
      };
    },
  );
