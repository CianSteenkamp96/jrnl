import { ENGLISH, type English, LANGUAGES, type Language } from '../../app/settings';
import type { NewVersion } from '../../app/updates';
import { readBackup, writeBackup } from '../../domain/backupFile';
import { binned, chapters } from '../../domain/journal';
import { merge } from '../../domain/merge';
import { errorCode, giveFile } from '../../platform/native';
import { button, h } from '../dom';
import { bar, pickFile, row, timeOf, toggle } from '../parts';
import { afterProof, guarded, turnOnLock } from '../password';
import type { MakeScreen, Ui } from '../ui';
import { binScreen } from './bin';
import { importScreen, newImport } from './import';
import { CONNECT_HINT, connectChatGpt } from './jurno';

const RELEASES = 'https://github.com/CianSteenkamp96/jrnl/releases';
const GOOGLE_SETUP = 'https://github.com/CianSteenkamp96/jrnl/blob/main/docs/google-setup.md';
const message = (e: unknown) => (e instanceof Error ? e.message : 'Something went wrong.');

function drivePart(ui: Ui) {
  const { account, sync, settings } = ui.services;
  if (!account.available) return h('p', { class: 'hint' }, 'Google Drive only works in the Android app.');
  if (!account.email) {
    const signIn = async () => {
      try {
        await account.signIn();
        ui.refresh();
        await account.fromTap(() => sync.run());
      } catch (e) {
        if (!account.needsSetup) ui.toast(message(e));
        ui.refresh();
      }
    };
    const signInRow = row(
      'Sign in with Google',
      'Keeps a copy that you can read in a JRNL folder in your Google Drive',
      () => guarded(ui, 'Google Drive', () => void signIn()),
    );
    return [
      signInRow,
      account.needsSetup &&
        h(
          'p',
          { class: 'warn' },
          'Google refused. Most likely it does not know JRNL yet. The owner of the app has to register it once, on a computer: ',
          h('a', { href: GOOGLE_SETUP, target: '_blank' }, 'docs/google-setup.md on GitHub'),
          '. After that it can take a few hours before this works.',
        ),
    ];
  }
  const { state } = sync;
  const last = settings.get('lastSync');
  const backedUp = last ? `Backed up: ${timeOf(ui, last)}` : 'Not backed up yet';
  return [
    h(
      'p',
      { class: 'row' },
      h('span', {}, account.email, h('small', {}, state.status === 'syncing' ? 'Backing up…' : backedUp)),
    ),
    state.status === 'problem' && h('p', { class: 'warn' }, state.message),
    h(
      'div',
      { class: 'ends' },
      button('Sign out', async () => {
        await account.signOut();
        ui.refresh();
      }),
      button('Back up now', () => account.fromTap(() => sync.run()), {
        class: 'go',
        disabled: state.status === 'syncing',
      }),
    ),
  ];
}

function jurnoPart(ui: Ui, again: () => void) {
  const { chatGpt, models } = ui.services;
  if (!chatGpt.available) return h('p', { class: 'hint' }, 'Jurno only works in the Android app.');
  if (!chatGpt.connected) return row('Connect ChatGPT', CONNECT_HINT, () => void connectChatGpt(ui));
  const model = h('select', {
    'aria-label': 'Model',
    on: { change: () => void models.choose(model.value) },
  });
  const pick = h('label', { class: 'row' }, h('span', {}, 'Model'), model);
  Promise.all([models.list(), models.chosen()]).then(
    ([list, chosen]) => {
      model.replaceChildren(...list.map((m) => h('option', { value: m.id }, m.name)));
      model.value = chosen;
    },
    (e) => pick.replaceWith(row('Model', `${message(e)} Tap to try again.`, again)),
  );
  const disconnect = async () => {
    await chatGpt.disconnect();
    ui.services.chats.stop();
    ui.refresh();
  };
  return [
    h('p', { class: 'row' }, h('span', {}, 'ChatGPT', h('small', {}, chatGpt.email))),
    pick,
    h('div', { class: 'ends' }, button('Disconnect', disconnect)),
  ];
}

function lockPart(ui: Ui) {
  const { lock, native, store } = ui.services;
  const turnOff = () =>
    afterProof(ui, 'Turn off the app password', 'Turn off', () => void lock.turnOff('app').then(ui.refresh));
  const fingerprint = async () => {
    try {
      if (!lock.fingerprint) {
        if (!(await native?.guard.available())?.fingerprint)
          return ui.toast('Add a fingerprint in Android’s settings first.');
        await native?.guard.trust();
      }
      await lock.set({ fingerprint: !lock.fingerprint });
      ui.refresh();
    } catch (e) {
      ui.toast(message(e));
    }
  };
  const after = h(
    'select',
    {
      'aria-label': 'Lock after',
      on: {
        change: () => {
          const afterMs = Number(after.value);
          after.value = String(lock.afterMs);
          guarded(ui, 'Lock after', () => void lock.set({ afterMs }).then(ui.refresh));
        },
      },
    },
    [
      ['0', 'At once'],
      ['60000', 'After one minute away'],
      ['300000', 'After five minutes away'],
    ].map(([v, t]) => h('option', { value: v }, t)),
  );
  after.value = String(lock.afterMs);
  const locked = chapters(store.journal).filter((c) => lock.isLocked(c.id));
  return [
    toggle(
      'App password',
      lock.isOn ? 'On' : 'Off',
      lock.isOn,
      lock.isOn ? turnOff : () => void turnOnLock(ui, 'app'),
    ),
    h(
      'p',
      { class: 'row' },
      h(
        'span',
        {},
        'Locked chapters',
        h(
          'small',
          {},
          locked.length ? locked.map((c) => c.title).join(', ') : 'None. Hold a chapter to lock it.',
        ),
      ),
    ),
    lock.hasPassword && [
      native &&
        toggle('Fingerprint', 'Instead of typing the password', lock.fingerprint, () =>
          lock.fingerprint ? void fingerprint() : guarded(ui, 'Fingerprint', () => void fingerprint()),
        ),
      h('label', { class: 'row' }, h('span', {}, 'Lock'), after),
    ],
  ];
}

function dictationPart(ui: Ui) {
  const { settings, native } = ui.services;
  if (!native) return h('p', { class: 'hint' }, 'Dictation only works in the Android app.');
  const accent = h(
    'select',
    {
      'aria-label': 'English accent',
      on: {
        change: () => {
          void settings.set({ english: accent.value as English });
          void check();
        },
      },
    },
    Object.entries(ENGLISH).map(([v, t]) => h('option', { value: v }, t)),
  );
  accent.value = settings.get('english');
  const list = h('div');
  const check = async () => {
    const tags: [Language, string][] = [
      ['en', settings.get('english')],
      ['af', 'af-ZA'],
      ['nl', 'nl-NL'],
    ];
    const rows = await Promise.all(
      tags.map(async ([l, language]) => {
        const { state } = await native.dictation
          .offline({ language })
          .catch(() => ({ state: 'no' as const }));
        const text = {
          ready: 'on this phone',
          download: 'through Google, until you download it',
          busy: 'downloading',
          no: 'through Google',
        }[state];
        const get = () => {
          ui.toast('Android downloads it in the background.');
          void native.dictation.download({ language }).then(check, (e) => ui.toast(message(e)));
        };
        return h(
          'p',
          { class: 'row' },
          h('span', {}, `${LANGUAGES[l]}: ${text}`),
          state === 'download' && button('Download', get, { 'aria-label': `Download ${LANGUAGES[l]}` }),
        );
      }),
    );
    list.replaceChildren(...rows);
  };
  void check();
  const { chatGpt } = ui.services;
  const tidy = async () => {
    const on = !(settings.get('tidy') && chatGpt.connected);
    if (on && !chatGpt.connected) await connectChatGpt(ui);
    if (on && !chatGpt.connected) return;
    await settings.set({ tidy: on });
    ui.refresh();
  };
  const tidying = toggle(
    'Tidy up with ChatGPT',
    'Corrects full stops, capitals and wrong words when you stop dictating. What you said goes to OpenAI as text, on your own ChatGPT plan. Not in locked chapters.',
    settings.get('tidy') && chatGpt.connected,
    () => void tidy(),
  );
  return [tidying, h('label', { class: 'row' }, h('span', {}, 'English accent'), accent), list];
}

function updatePart(ui: Ui) {
  const { updates, native, storage } = ui.services;
  const line = h('p', { class: 'hint' }, `JRNL ${__APP_VERSION__}`);
  const box = h('div', {}, line);
  if (!native) return box;
  const offer = async ({ version, assets }: NewVersion) => {
    const files = `${RELEASES}/download/v${version}`;
    const { native: side } = await native.webUpdate.info();
    const pages = `web-${side}.zip`;
    const quick = assets.includes(pages);
    line.textContent = quick
      ? `Version ${version} is ready. JRNL starts again with it; your journal stays as it is.`
      : `Version ${version} is ready. Android has to install this one; your journal stays as it is. On a Samsung phone, turn off Auto Blocker until it is done.`;
    const install = async () => {
      go.disabled = true;
      const from = quick ? native.webUpdate : native.updater;
      const listener = await from.addListener('progress', ({ percent }) => {
        line.textContent = percent < 100 ? `Downloading… ${percent}%` : 'Installing…';
      });
      try {
        if (quick) {
          await native.webUpdate.install({ url: `${files}/${pages}`, version });
          await storage.flush();
          await native.webUpdate.restart();
        } else {
          await native.updater.install({ url: `${files}/jrnl.apk` });
          line.textContent = `Android is installing version ${version}. Open JRNL again afterwards.`;
        }
      } catch (e) {
        line.textContent =
          errorCode(e) === 'ALLOW'
            ? 'Android has to let JRNL install updates. Allow it, and tap Update again.'
            : 'The update did not work. Please try again later.';
      } finally {
        go.disabled = false;
        await listener.remove();
      }
    };
    const go = button('Update', install, { class: 'go' });
    box.replaceChildren(line, go);
  };
  const look = async () => {
    try {
      const version = await updates.check(true);
      if (version) await offer(version);
      else ui.toast('You have the newest version.');
    } catch {
      ui.toast('GitHub cannot be reached. Please try again later.');
    }
  };
  box.append(button('Check for updates', look, { class: 'plain' }));
  void updates.check().then((version) => version && void offer(version));
  return box;
}

export const settingsScreen: MakeScreen = (ui) => {
  const { store } = ui.services;
  const restoreFrom = async (_: string, text: string) => {
    try {
      const backup = readBackup(text);
      await store.change((doc) => merge(null, doc, backup));
      ui.toast('Restored. Nothing that was already here was removed.');
    } catch (e) {
      ui.toast(message(e));
    }
  };
  const exportAll = () => void giveFile(`jrnl-${ui.today()}.json`, writeBackup(store.journal));
  const inBin = binned(store.journal).length;
  // Only this part follows the sync, so that the rest does not jump while somebody uses it.
  const drive = h('div');
  const showDrive = () => drive.replaceChildren(...h('div', {}, drivePart(ui)).childNodes);
  const lock = h('div');
  const showLock = () => lock.replaceChildren(...h('div', {}, lockPart(ui)).childNodes);
  const jurno = h('div');
  let connected = ui.services.chatGpt.connected;
  const showJurno = () => jurno.replaceChildren(...h('div', {}, jurnoPart(ui, showJurno)).childNodes);
  const dictation = h('div');
  const tidies = () => ui.services.settings.get('tidy') && ui.services.chatGpt.connected;
  let tidy = tidies();
  const showDictation = () => dictation.replaceChildren(...h('div', {}, dictationPart(ui)).childNodes);
  showDrive();
  showLock();
  showJurno();
  showDictation();
  return {
    el: h(
      'div',
      { class: 'screen' },
      bar(ui, 'Settings'),
      h(
        'div',
        { class: 'body' },
        h('h2', {}, 'Google Drive'),
        drive,
        h('h2', {}, 'Jurno'),
        jurno,
        h('h2', {}, 'Lock'),
        lock,
        h('h2', {}, 'Dictation'),
        dictation,
        h('h2', {}, 'Your journal'),
        row('Import from ColorNote', 'Share or paste a note', () => ui.open(importScreen(newImport()))),
        row('Bin', inBin ? `${inBin} ${inBin === 1 ? 'thing' : 'things'}, kept for 30 days` : 'Empty', () =>
          ui.open(binScreen),
        ),
        row('Export', 'Save everything as one file', () => guarded(ui, 'Export', exportAll)),
        pickFile(
          'Restore from an export',
          'Adds what is in the file to what is here',
          '.json,application/json',
          restoreFrom,
        ),
        h('h2', {}, 'About'),
        updatePart(ui),
      ),
    ),
    changed: () => {
      showDrive();
      showLock();
      if (tidy !== tidies()) {
        tidy = tidies();
        showDictation();
      }
      if (connected === ui.services.chatGpt.connected) return;
      connected = ui.services.chatGpt.connected;
      showJurno();
    },
  };
};
