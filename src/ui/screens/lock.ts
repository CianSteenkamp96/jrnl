import { errorCode } from '../../platform/native';
import { button, h } from '../dom';
import type { MakeScreen } from '../ui';

/** Covers the whole app until the password or a fingerprint is right. */
export const lockScreen =
  (unlocked: () => void): MakeScreen =>
  (ui) => {
    const { lock, native } = ui.services;
    let trustAgain = false;
    const message = h('p', { class: 'warn', 'aria-live': 'polite' });
    const password = h('input', {
      class: 'field',
      type: 'password',
      'aria-label': 'Password',
      placeholder: 'Password',
      autocomplete: 'off',
    });
    const submit = async (e: Event) => {
      e.preventDefault();
      const result = await lock.unlock(password.value);
      if (result.ok) {
        // The password proves who it is, so the fingerprints that are on the phone now are fine.
        if (trustAgain) await native?.guard.trust().catch(() => {});
        return unlocked();
      }
      password.value = '';
      password.focus();
      message.textContent = result.waitMs
        ? `That is not the password. Try again in ${Math.ceil(result.waitMs / 1000)} seconds.`
        : 'That is not the password.';
    };
    const fingerprint = async () => {
      try {
        await native?.guard.check();
        lock.unlockedByFingerprint();
        if (!lock.locked) unlocked();
      } catch (e) {
        if (errorCode(e) !== 'CHANGED') return;
        trustAgain = true;
        finger.hidden = true;
        message.textContent = 'The fingerprints on this phone changed, so please use your password once.';
      }
    };
    const finger = button('Use fingerprint', fingerprint, { hidden: !lock.fingerprint || !native });
    if (lock.fingerprint && native) queueMicrotask(fingerprint);
    return {
      el: h(
        'form',
        { class: 'screen lock', on: { submit } },
        h('h1', {}, 'JRNL'),
        password,
        message,
        h('button', { class: 'go' }, 'Unlock'),
        finger,
      ),
    };
  };
