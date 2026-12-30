import type { Message } from '../../app/jurnoChat';
import { type DateText, longDate, shortDate } from '../../domain/dates';
import { type Chapter, chapters, chaptersIn, entryOn, folders } from '../../domain/journal';
import { PERIODS, parseAnswer, period, type Scope, type Source } from '../../domain/jurno';
import { errorCode } from '../../platform/native';
import { dictationBar } from '../dictationBar';
import { button, h, icon } from '../dom';
import { bar } from '../parts';
import type { MakeScreen, Ui } from '../ui';
import { entryScreen } from './entry';
import { aboutChapter } from './lock';

/** What is chosen on the screen. Stays the same object while the person is elsewhere. */
export interface Asking {
  chapterId: string | null;
  /** A whole folder; then there is no `chapterId`. */
  folderId: string | null;
  when: keyof typeof PERIODS | 'dates';
  from: DateText;
  to: DateText;
  question: string;
}
export const askAbout = (ui: Ui, about: Partial<Asking> = {}): Asking => ({
  chapterId: null,
  folderId: null,
  when: 'any',
  from: ui.today(),
  to: ui.today(),
  question: '',
  ...about,
});

/** Tells a folder from a chapter in the list. */
const FOLDER = 'folder:';

/** Opens the browser to connect ChatGPT, and says what went wrong if it did not work. */
export async function connectChatGpt(ui: Ui) {
  try {
    await ui.services.chatGpt.connect();
    ui.services.jurno.problem = null;
    ui.refresh();
  } catch (e) {
    if (errorCode(e) !== 'CANCELLED') ui.toast(e instanceof Error ? e.message : 'That did not work.');
  }
}

export const CONNECT_HINT =
  'Uses your own ChatGPT Plus or Pro plan. The entries that you ask about are sent to OpenAI.';

/** Chatting with the AI about the journal. */
export const jurnoScreen = (at: Asking): MakeScreen =>
  aboutChapter(
    () => at.chapterId,
    (ui) => {
      const { jurno, chatGpt, store, lock } = ui.services;

      // ---------- which entries
      const { journal } = store;
      const closed = (list: Chapter[]) => list.some((c) => lock.isClosed(c.id));
      const options = (list: Chapter[]) =>
        list.map((c) => h('option', { value: c.id }, lock.isClosed(c.id) ? `${c.title} (locked)` : c.title));
      const groups = folders(journal)
        .map((f) => ({ ...f, inside: chaptersIn(journal, f.id) }))
        .filter((f) => f.inside.length);
      const loose = options(chaptersIn(journal, null));
      const about = h(
        'select',
        {
          'aria-label': 'About',
          on: {
            change: () => {
              const { value } = about;
              at.folderId = value.startsWith(FOLDER) ? value.slice(FOLDER.length) : null;
              at.chapterId = at.folderId ? null : value || null;
              ui.closeUp();
            },
          },
        },
        h('option', { value: '' }, closed(chapters(journal)) ? 'Everything not locked' : 'Everything'),
        groups.map(({ id, title, inside }) =>
          h(
            'optgroup',
            { label: title },
            h(
              'option',
              { value: FOLDER + id },
              closed(inside) ? `All of ${title}, except locked` : `All of ${title}`,
            ),
            options(inside),
          ),
        ),
        groups.length && loose.length ? h('optgroup', { label: 'No folder' }, loose) : loose,
      );
      about.value = at.folderId ? FOLDER + at.folderId : (at.chapterId ?? '');
      const when = h(
        'select',
        {
          'aria-label': 'When',
          on: {
            change: () => {
              at.when = when.value as Asking['when'];
              dates.hidden = at.when !== 'dates';
            },
          },
        },
        [...Object.entries(PERIODS), ['dates', 'Dates…']].map(([v, t]) => h('option', { value: v }, t)),
      );
      when.value = at.when;
      const day = (label: string, key: 'from' | 'to') => {
        const input = h('input', {
          type: 'date',
          class: 'field',
          'aria-label': label,
          value: at[key],
          on: {
            change: () => {
              if (input.value) at[key] = input.value;
              else input.value = at[key];
            },
          },
        });
        return input;
      };
      const dates = h(
        'div',
        { class: 'about', hidden: at.when !== 'dates' },
        day('From', 'from'),
        day('To', 'to'),
      );
      const scope = (): Scope => ({
        chapterId: at.chapterId,
        folderId: at.folderId,
        ...(at.when === 'dates' ? { from: at.from, to: at.to } : period(at.when, ui.today())),
      });

      // ---------- the conversation
      const lead = (s: Source, withTitle: boolean) => {
        const open = () =>
          entryOn(store.journal, s.chapterId, s.date)
            ? ui.open(entryScreen({ chapterId: s.chapterId, date: s.date, add: false }))
            : ui.toast('That entry is no longer there.');
        const date = shortDate(s.date, ui.today());
        return button(withTitle ? `${s.title}, ${date}` : date, open, {
          class: 'lead',
          title: `${s.title}, ${longDate(s.date, ui.today())}`,
        });
      };
      const bubble = (m: Message) => {
        if (m.from === 'me') return h('p', { class: 'mine' }, m.text);
        const mixed = new Set(m.sources.map((s) => s.chapterId)).size > 1;
        const pieces = parseAnswer(m.text, m.sources).map((p) =>
          typeof p === 'string' ? p : lead(p, mixed),
        );
        return h('p', { class: 'answer' }, pieces.length ? pieces : h('span', { class: 'hint' }, 'Reading…'));
      };
      const talk = h('div', { class: 'talk', 'aria-live': 'polite' });
      const body = h('div', { class: 'body', 'data-start': 'end' }, talk);
      const clear = button('Clear', () => jurno.clear());
      const send = h('button', { class: 'icon send' });

      const show = () => {
        const atEnd = body.scrollHeight - body.scrollTop - body.clientHeight < 60;
        const { messages, leftOut, problem, unanswered, busy } = jurno;
        const connect = !chatGpt.connected || problem?.kind === 'signin';
        clear.hidden = !messages.length && !unanswered;
        send.replaceChildren(icon(busy ? 'stop' : 'send'));
        send.setAttribute('aria-label', busy ? 'Stop the answer' : 'Ask');
        foot.hidden = !chatGpt.connected;
        const note = leftOut
          ? `${leftOut === 1 ? 'The oldest entry' : `The ${leftOut} oldest entries`} did not fit, so Jurno did not read ${leftOut === 1 ? 'it' : 'them'}.`
          : '';
        talk.replaceChildren(
          ...messages.map(bubble),
          ...(messages.length && note ? [h('p', { class: 'hint' }, note)] : []),
          ...(unanswered ? [h('p', { class: 'mine' }, unanswered)] : []),
          ...(problem ? [h('p', { class: 'warn' }, problem.text)] : []),
          ...(connect
            ? [invitation()]
            : unanswered
              ? [button('Try again', () => ask(unanswered), { class: 'plain again' })]
              : []),
        );
        if (atEnd) body.scrollTop = body.scrollHeight;
      };
      const invitation = () =>
        chatGpt.available
          ? h(
              'div',
              { class: 'empty' },
              h('p', {}, 'Jurno answers questions about what you wrote.'),
              h('p', { class: 'hint' }, CONNECT_HINT),
              button('Connect ChatGPT', () => connectChatGpt(ui), { class: 'go' }),
            )
          : h('p', { class: 'none' }, 'Jurno only works in the Android app.');

      // ---------- asking
      const question = h('textarea', {
        class: 'field',
        rows: 1,
        'aria-label': 'Question',
        placeholder: 'Ask about what you wrote…',
        autocapitalize: 'sentences',
        value: at.question,
        on: {
          input: () => {
            at.question = question.value;
          },
        },
      });
      const dictation = dictationBar(ui, question, () => {
        at.question = question.value;
      });
      const ask = (text: string) => {
        jurno.scope = scope();
        void jurno.ask(text);
        body.scrollTop = body.scrollHeight;
      };
      const submit = (e: Event) => {
        e.preventDefault();
        if (jurno.busy) return jurno.stop();
        dictation.leave();
        const text = question.value;
        question.value = at.question = '';
        ask(text);
      };
      const foot = h('div', { class: 'asking' }, h('form', { on: { submit } }, question, send), dictation.el);

      jurno.changed = show;
      show();
      return {
        el: h(
          'div',
          { class: 'screen' },
          bar(ui, 'Jurno', clear),
          h('div', { class: 'about' }, about, when),
          dates,
          body,
          foot,
        ),
        changed: () => {
          if (question.value !== at.question) question.value = at.question;
          show();
        },
        background: () => dictation.leave(),
        leave: () => {
          dictation.leave();
          jurno.changed = () => {};
        },
      };
    },
  );
