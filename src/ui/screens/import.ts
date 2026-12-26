import { addNote, type NoteBlock, parseNote, splitTitle } from '../../domain/importNote';
import { addChapter, chapters, joinTexts } from '../../domain/journal';
import { button, h } from '../dom';
import { bar, nextColor, pickFile } from '../parts';
import type { MakeScreen } from '../ui';
import { chapterScreen } from './chapter';

export interface ImportState {
  note: string;
  title: string;
  /** The chapter to add to, or '' for a new one. */
  target: string;
  blocks: NoteBlock[];
}
export const newImport = (title = '', note = ''): ImportState => ({ note, title, target: '', blocks: [] });

const PROBLEMS = {
  'no-date': 'There is no date above this text. Choose one, or leave it out.',
  'bad-date': 'This starts with a date that does not exist. Choose the right one.',
  future: 'This date is in the future. Is it right?',
};

export const importScreen =
  (state: ImportState): MakeScreen =>
  (ui) => {
    const { store } = ui.services;
    const read = () => {
      const split = splitTitle(state.note);
      // A first line without a date is the title, but only when a new chapter can use it.
      const isTitle = !state.target && split.title && (!state.title || state.title === split.title);
      if (isTitle) state.title = split.title;
      state.blocks = parseNote(isTitle ? split.text : state.note, ui.today());
    };
    const list = h('div');
    const go = h('button', { type: 'button', class: 'go wide', on: { click: () => save() } });

    const title = h('input', {
      class: 'field',
      'aria-label': 'Chapter title',
      placeholder: 'Chapter title',
      maxlength: 100,
      on: {
        input: () => {
          state.title = title.value;
          show();
        },
      },
    });
    const target = h(
      'select',
      {
        class: 'field',
        'aria-label': 'Put it in',
        on: {
          change: () => {
            state.target = target.value;
            read();
            show();
          },
        },
      },
      h('option', { value: '' }, 'A new chapter'),
      chapters(store.journal).map((c) => h('option', { value: c.id }, c.title)),
    );
    const note = h('textarea', {
      class: 'field',
      rows: 5,
      'aria-label': 'Note',
      placeholder: 'Paste a note here',
      on: {
        input: () => {
          state.note = note.value;
          read();
          show();
        },
      },
    });

    const block = (b: NoteBlock, i: number) => {
      const { blocks } = state;
      const date = h('input', {
        type: 'date',
        class: 'field',
        'aria-label': 'Date',
        value: b.date ?? '',
        on: {
          change: () => {
            b.date = date.value || null;
            b.problem = b.date ? null : 'no-date';
            show();
          },
        },
      });
      const join = () => {
        const above = blocks[i - 1] as NoteBlock;
        above.text = joinTexts(above.text, b.text);
        blocks.splice(i, 1);
        show();
      };
      return h(
        'div',
        { class: 'block' },
        date,
        b.problem && h('p', { class: 'warn' }, PROBLEMS[b.problem]),
        h('p', { class: 'preview' }, b.text),
        h(
          'div',
          { class: 'ends' },
          i > 0 ? button('Join to the one above', join) : h('span'),
          button('Leave out', () => {
            blocks.splice(i, 1);
            show();
          }),
        ),
      );
    };
    const show = () => {
      const { blocks } = state;
      title.value = state.title;
      title.hidden = state.target !== '';
      target.value = state.target;
      if (note.value !== state.note) note.value = state.note;
      list.replaceChildren(...blocks.map(block));
      go.textContent = `Import ${blocks.length} ${blocks.length === 1 ? 'entry' : 'entries'}`;
      go.hidden = blocks.length === 0;
      go.disabled = blocks.some((b) => !b.date) || (!state.target && !state.title.trim());
    };
    const save = async () => {
      const id = state.target || ui.newId();
      const dated = state.blocks.flatMap((b) => (b.date ? [{ date: b.date, text: b.text }] : []));
      const color = nextColor(ui);
      const saved = store.change((doc, now) =>
        addNote(state.target ? doc : addChapter(doc, { id, title: state.title, color }, now), id, dated, now),
      );
      Object.assign(state, newImport());
      ui.openFromHome(chapterScreen(id));
      await saved;
      ui.toast('Imported. Compare it with your note before you delete anything in ColorNote.');
    };

    if (state.note && !state.blocks.length) {
      const same = chapters(store.journal).find(
        (c) => c.title.toLowerCase() === state.title.trim().toLowerCase(),
      );
      if (same) state.target = same.id;
      read();
    }
    show();
    return {
      el: h(
        'div',
        { class: 'screen' },
        bar(ui, 'Import'),
        h(
          'div',
          { class: 'body form' },
          h(
            'p',
            { class: 'hint' },
            'In ColorNote, open a note and share it with JRNL. You can also paste it here. Each date starts a new entry.',
          ),
          note,
          pickFile(
            'Choose a text file',
            'For a note that you saved as a file',
            '.txt,text/plain',
            (name, text) => {
              Object.assign(state, newImport(name.replace(/\.txt$/i, ''), text));
              read();
              show();
            },
          ),
          target,
          title,
          list,
          go,
        ),
      ),
      changed: () => {},
    };
  };
