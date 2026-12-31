import { NOT_LISTENING, type SpeechProblem } from '../app/dictator';
import { LANGUAGES, type Language } from '../app/settings';
import { SpokenField } from '../app/spokenField';
import { tidyUp } from '../app/tidyUp';
import { replaceSpoken, type Spoken } from '../domain/tidy';
import { showCursor } from './cursor';
import { button, choices, h, icon } from './dom';
import type { Ui } from './ui';

const PROBLEMS: Record<SpeechProblem, string> = {
  PERMISSION: 'JRNL may not use the microphone. You can allow it in Android’s settings for this app.',
  OFFLINE: 'There is no connection, and the phone cannot do this language by itself.',
  LANGUAGE: 'This phone cannot listen in that language.',
  BUSY: 'Another app is using the microphone.',
  SILENCE: 'Dictation stopped, because it heard nothing for three minutes.',
  FAILED: 'Dictation stopped working. Please try again.',
};

const AUTO = 'Auto tells English and Dutch apart. For Afrikaans, choose Afrikaans.';

/** Fewer words than this are not worth asking ChatGPT about. */
const TIDY_WORDS = 3;

/** Changes the text it is given, or gives null when it does not fit there. */
export type Change = (text: string) => string | null;
export interface Tidying {
  /** May this text go to ChatGPT? */
  allowed(): boolean;
  /** Changes the text when its field is gone already. False when that could not be done. */
  later(change: Change): boolean;
}

/**
 * The languages and the microphone below a text field. `changed` runs when speech changed the text. With `tidying`,
 * ChatGPT corrects what was said, if the person turned that on.
 */
export function dictationBar(
  ui: Ui,
  field: HTMLTextAreaElement,
  changed: () => void,
  tidying?: Tidying,
): { el: HTMLElement; leave(how?: { tidy: boolean }): void } {
  const { dictator, settings, native, chatGpt, models } = ui.services;
  if (!dictator) return { el: h('div'), leave: () => {} };

  const spoken = new SpokenField(field);
  const note = h('small', { class: 'listening' });
  const mic = h('button', {
    type: 'button',
    class: 'mic',
    // Keep the keyboard until the press is complete: when it slides away, this button moves.
    on: { mousedown: (e: Event) => e.preventDefault(), click: () => press() },
  });
  /** Why it stopped by itself. Stays until dictation starts again, so that it can be read and passed on. */
  let stopped = '';
  const show = ({ listening, online, ready } = dictator.state) => {
    mic.classList.toggle('on', ready);
    mic.setAttribute('aria-label', listening ? 'Stop dictating' : 'Dictate');
    mic.replaceChildren(icon(listening ? 'stop' : 'mic'));
    const hint = settings.get('language') === 'auto' ? AUTO : '';
    const busy = !ready ? 'One moment…' : online ? 'Listening, through Google' : 'Listening';
    note.textContent = listening ? busy : stopped || hint;
  };
  const heard = (fn: () => void) => {
    fn();
    showCursor(field);
    changed();
  };

  // ---------- ChatGPT corrects what was said
  let tidyJob: AbortController | null = null;
  const inPlace = (spoken: Spoken, words: string): Spoken | null => {
    let now: Spoken | null = null;
    const change: Change = (text) => {
      const next = replaceSpoken(text, spoken, words);
      if (next) now = { before: spoken.before, said: next.said };
      return next?.text ?? null;
    };
    if (!field.isConnected) return tidying?.later(change) ? now : null;
    const { value, selectionStart: cursor, scrollTop } = field;
    const text = change(value);
    if (text === null) return null;
    const end = spoken.before.length + spoken.said.length;
    field.value = text;
    // Stay in the same place in the words around it.
    const at = cursor >= end ? cursor + text.length - value.length : Math.min(cursor, text.length);
    field.setSelectionRange(at, at);
    field.scrollTop = scrollTop;
    changed();
    return now;
  };
  const tell = (text: string, action?: { label: string; run: () => void }) => {
    if (!field.isConnected) {
      if (action?.label === 'Undo') ui.toast(text, action);
      return;
    }
    const act = action && button(action.label, action.run, { class: 'plain' });
    note.replaceChildren(`${stopped} ${text} `.trimStart(), ...(act ? [act] : []));
  };
  const tidy = async () => {
    const said = spoken.spoken();
    if (!said || tidyJob || !tidying?.allowed() || !settings.get('tidy') || !chatGpt.connected) return;
    if (said.said.trim().split(/\s+/).length < TIDY_WORDS) return;
    const job = new AbortController();
    tidyJob = job;
    tell('Tidying up…');
    try {
      const words = await tidyUp(models, said.said, job.signal);
      if (words === null) return;
      const now = inPlace(said, words);
      spoken.forget();
      if (!now || now.said === said.said) return show();
      const undo = () => {
        if (!inPlace(now, said.said)) return ui.toast('You changed these words since then.');
        show();
      };
      tell('Tidied up by ChatGPT.', { label: 'Undo', run: undo });
    } catch (e) {
      const why = e instanceof Error ? e.message : String(e);
      tell(`Not tidied up. ${why}`, { label: 'Try again', run: () => void tidy() });
    } finally {
      if (tidyJob === job) tidyJob = null;
    }
  };

  const start = () => {
    stopped = '';
    tidyJob?.abort(); // the new words go along next time
    tidyJob = null;
    void dictator.start(
      {
        words: (text, final) => heard(() => (final ? spoken.final(text) : spoken.interim(text))),
        state: (state) => {
          if (!state.listening) heard(() => spoken.final(''));
          show(state);
          if (!state.listening) void tidy();
        },
        problem: (code, detail) => {
          stopped = `${PROBLEMS[code] ?? PROBLEMS.FAILED}${detail ? ` (${detail})` : ''}`;
          ui.toast(stopped);
        },
      },
      settings.speech(),
    );
  };
  const press = () => {
    if (dictator.state.listening) return void dictator.stop();
    field.blur(); // the keyboard would only be in the way
    start();
  };

  const languages = h('div');
  const showLanguages = (auto: boolean) => {
    const options = (Object.entries(LANGUAGES) as [Language, string][]).filter(([l]) => auto || l !== 'auto');
    languages.replaceChildren(
      choices('Language', options, settings.get('language'), (language) => {
        void settings.set({ language });
        stopped = '';
        if (!dictator.state.listening) return show();
        spoken.final(''); // the other language starts a new phrase
        start();
      }),
    );
  };
  showLanguages(settings.get('language') === 'auto');
  native?.dictation.info().then(
    ({ auto }) => showLanguages(auto),
    () => {},
  );
  show(NOT_LISTENING);
  return {
    el: h('footer', { class: 'dictation' }, note, languages, mic),
    leave: ({ tidy: may } = { tidy: true }) => {
      spoken.final('');
      dictator.leave();
      if (!tidyJob) show();
      if (may) void tidy();
      else tidyJob?.abort();
    },
  };
}
