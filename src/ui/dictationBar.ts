import { NOT_LISTENING, type SpeechProblem } from '../app/dictator';
import { LANGUAGES, type Language } from '../app/settings';
import { SpokenField } from '../app/spokenField';
import { showCursor } from './cursor';
import { choices, h, icon } from './dom';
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

/** The languages and the microphone below a text field. `changed` runs when speech changed the text. */
export function dictationBar(
  ui: Ui,
  field: HTMLTextAreaElement,
  changed: () => void,
): { el: HTMLElement; leave(): void } {
  const { dictator, settings, native } = ui.services;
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
  const start = () => {
    stopped = '';
    void dictator.start(
      {
        words: (text, final) => heard(() => (final ? spoken.final(text) : spoken.interim(text))),
        state: (state) => {
          if (!state.listening) heard(() => spoken.final(''));
          show(state);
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
    leave: () => {
      spoken.final('');
      dictator.leave();
      show();
    },
  };
}
