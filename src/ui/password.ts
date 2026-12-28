// Asking for the password, and choosing it. There is one, for the app and for single chapters.

import type { Lockable } from '../app/appLock';
import { errorCode } from '../platform/native';
import { button, h } from './dom';
import type { Ui } from './ui';

export const passwordField = (label: string) =>
  h('input', {
    class: 'field',
    type: 'password',
    'aria-label': label,
    placeholder: label,
    autocomplete: 'off',
  });

/** The fields with which somebody shows who they are, by password or fingerprint. Calls `proved` when that worked. */
export function proof(ui: Ui, proved: () => void) {
  const { lock, native } = ui.services;
  let trustAgain = false;
  const message = h('p', { class: 'warn', 'aria-live': 'polite' });
  const password = passwordField('Password');
  const submit = async (e: Event) => {
    e.preventDefault();
    const result = await lock.prove(password.value);
    if (result.ok) {
      // The password proves who it is, so the fingerprints that are on the phone now are fine.
      if (trustAgain) await native?.guard.trust().catch(() => {});
      return proved();
    }
    password.value = '';
    password.focus();
    message.textContent = result.waitMs
      ? `That is not the password. Try again in ${Math.ceil(result.waitMs / 1000)} seconds.`
      : 'That is not the password.';
  };
  const check = async () => {
    try {
      await native?.guard.check();
      if (lock.fingerprint) proved();
    } catch (e) {
      if (errorCode(e) !== 'CHANGED') return;
      trustAgain = true;
      finger.hidden = true;
      message.textContent = 'The fingerprints on this phone changed, so please use your password once.';
    }
  };
  const finger = button('Use fingerprint', check, { hidden: !lock.fingerprint || !native });
  // At once, unless another screen took its place before anybody saw this one.
  if (lock.fingerprint && native) queueMicrotask(() => password.isConnected && void check());
  return { submit, password, message, finger };
}

/** Do something after the password or a fingerprint was right. */
export function afterProof(ui: Ui, title: string, action: string, run: () => void) {
  const { submit, password, message, finger } = proof(ui, () => {
    if (!password.isConnected) return; // cancelled in the meantime
    ui.closeSheet();
    run();
    ui.sheetIsPrivate = true; // if there is one now
  });
  ui.sheet(
    title,
    h(
      'form',
      { on: { submit } },
      password,
      message,
      finger,
      h(
        'div',
        { class: 'ends' },
        button('Cancel', () => ui.closeSheet()),
        h('button', { class: 'go' }, action),
      ),
    ),
  );
  password.focus();
}

/**
 * Do something that would show or give away what is in locked chapters. Also with a lock on the app: a locked
 * chapter is there for when somebody else holds the app while it is open.
 */
export function guarded(ui: Ui, title: string, run: () => void) {
  const { lock } = ui.services;
  if (!lock.locksChapters) return run();
  afterProof(ui, title, 'Continue', run);
}

/** Put a lock on the app or on a chapter. The first time, that means choosing the password. */
export async function turnOnLock(ui: Ui, what: Lockable) {
  const { lock } = ui.services;
  if (lock.hasPassword) {
    await lock.turnOn(what);
    return ui.refresh();
  }
  const [one, two] = [passwordField('New password'), passwordField('Same password again')];
  const warn = h('p', { class: 'warn', 'aria-live': 'polite' });
  const submit = async (e: Event) => {
    e.preventDefault();
    if (one.value !== two.value) {
      warn.textContent = 'These are not the same.';
      return;
    }
    try {
      await lock.turnOn(what, one.value);
    } catch (error) {
      warn.textContent = error instanceof Error ? error.message : 'Something went wrong.';
      return;
    }
    ui.closeSheet();
    ui.refresh();
  };
  ui.sheet(
    'Choose a password',
    h(
      'form',
      { on: { submit } },
      h('p', {}, 'It is the same one for the app and for every chapter that you lock.'),
      h(
        'p',
        {},
        'If you forget it, the only way back is to install JRNL again and restore from Google Drive. What was not backed up is then lost.',
      ),
      one,
      two,
      warn,
      h(
        'div',
        { class: 'ends' },
        button('Cancel', () => ui.closeSheet()),
        h('button', { class: 'go' }, 'Turn on'),
      ),
    ),
  );
  one.focus();
}
