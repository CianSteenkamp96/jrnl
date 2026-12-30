import type { JurnoChat, Message } from '../../app/jurnoChat';
import { longDate, shortDate } from '../../domain/dates';
import { type Chapter, chapters, chaptersIn, entryOn, folders } from '../../domain/journal';
import { type About, PERIODS, parseAnswer, type Source } from '../../domain/jurno';
import { errorCode } from '../../platform/native';
import { chatSheet, deleteChat } from '../chatSheet';
import { dictationBar } from '../dictationBar';
import { button, h, icon, iconButton } from '../dom';
import { bar } from '../parts';
import type { MakeScreen, Ui } from '../ui';
import { entryScreen } from './entry';
import { aboutChapters } from './lock';

/** Start a new chat with Jurno. */
export const askJurno = (ui: Ui, about: Partial<About> = {}) =>
  ui.open(
    jurnoScreen(
      ui.services.chats.start({
        chapterId: null,
        folderId: null,
        when: 'any',
        from: ui.today(),
        to: ui.today(),
        ...about,
      }),
    ),
  );

/** Tells a folder from a chapter in the list. */
const FOLDER = 'folder:';

/** Opens the browser to connect ChatGPT, and says what went wrong if it did not work. */
export async function connectChatGpt(ui: Ui) {
  try {
    await ui.services.chatGpt.connect();
    ui.services.chats.connected();
    ui.refresh();
  } catch (e) {
    if (errorCode(e) !== 'CANCELLED') ui.toast(e instanceof Error ? e.message : 'That did not work.');
  }
}

export const CONNECT_HINT =
  'Uses your own ChatGPT Plus or Pro plan. The entries that you ask about are sent to OpenAI.';

/** An answer grows many times a second, and drawing a long one takes a phone a while. In ms. */
const DRAW_EVERY = 250;

/** Chatting with the AI about the journal. */
export const jurnoScreen = (chat: JurnoChat): MakeScreen =>
  aboutChapters(
    () => [...new Set([...(chat.about.chapterId ? [chat.about.chapterId] : []), ...chat.read])],
    'Locked chat',
    (ui) => {
      const { chatGpt, store, lock } = ui.services;
      const at = chat.about;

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
              at.when = when.value as About['when'];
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
      /** Counts, so that a long wait does not look like an app that hangs. */
      const waiting = h('span', { class: 'hint' });
      const count = () => {
        const seconds = Math.floor((ui.now() - chat.askedAt) / 1000);
        const entries = chat.sent === 1 ? '1 entry' : `${chat.sent} entries`;
        waiting.replaceChildren(
          `Reading ${entries}…`,
          ...(seconds >= 5 ? [h('span', { 'aria-hidden': 'true' }, ` ${seconds} s`)] : []),
        );
      };
      const counting = window.setInterval(count, 1000);
      const bubble = (m: Message) => {
        if (m.from === 'me') return h('p', { class: 'mine' }, m.text);
        const mixed = new Set(m.sources.map((s) => s.chapterId)).size > 1;
        const pieces = parseAnswer(m.text, m.sources).map((p) =>
          typeof p === 'string' ? p : lead(p, mixed),
        );
        return h('p', { class: 'answer' }, pieces.length ? pieces : waiting);
      };
      const talk = h('div', { class: 'talk', 'aria-live': 'polite' });
      const body = h('div', { class: 'body', 'data-start': 'end' }, talk);
      const another = iconButton('plus', 'New chat', () => {
        ui.back();
        askJurno(ui, { ...at });
      });
      const remove = iconButton('bin', 'Delete chat', () => deleteChat(ui, chat, ui.back));
      const more = iconButton('more', 'Chat options', () => chatSheet(ui, chat, ui.back));
      const title = h('span');
      const send = h('button', { class: 'icon send' });

      let drawing = 0;
      const show = () => {
        clearTimeout(drawing);
        drawing = 0;
        count();
        const atEnd = body.scrollHeight - body.scrollTop - body.clientHeight < 60;
        const { messages, leftOut, problem, unanswered, busy } = chat;
        const connect = !chatGpt.connected || problem?.kind === 'signin';
        another.hidden = remove.hidden = more.hidden = chat.title === null;
        title.textContent = chat.name ?? 'Jurno';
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
        value: chat.draft,
        on: {
          input: () => {
            chat.draft = question.value;
          },
        },
      });
      const dictation = dictationBar(ui, question, () => {
        chat.draft = question.value;
      });
      const ask = (text: string) => {
        void chat.ask(text);
        body.scrollTop = body.scrollHeight;
      };
      const submit = (e: Event) => {
        e.preventDefault();
        if (chat.busy) return chat.stop();
        dictation.leave();
        const text = question.value;
        question.value = chat.draft = '';
        ask(text);
      };
      const foot = h('div', { class: 'asking' }, h('form', { on: { submit } }, question, send), dictation.el);

      chat.grew = () => {
        drawing ||= window.setTimeout(show, DRAW_EVERY);
      };
      show();
      return {
        el: h(
          'div',
          { class: 'screen' },
          bar(ui, title, another, remove, more),
          h('div', { class: 'about' }, about, when),
          dates,
          body,
          foot,
        ),
        changed: () => {
          if (question.value !== chat.draft) question.value = chat.draft;
          show();
        },
        background: () => dictation.leave(),
        leave: () => {
          dictation.leave();
          chat.grew = () => {};
          clearTimeout(drawing);
          clearInterval(counting);
        },
      };
    },
  );
