// Puts the app together: the real clock, disk, Drive and Android behind the screens.

import { AppLock } from './app/appLock';
import { BackupWatch } from './app/backupWatch';
import { Dictator } from './app/dictator';
import { DriveSync } from './app/driveSync';
import { JournalStore } from './app/journalStore';
import { JurnoChats } from './app/jurnoChats';
import { SafeStorage } from './app/safeStorage';
import { Settings } from './app/settings';
import { Updates } from './app/updates';
import { Uploads } from './app/uploads';
import { toDate } from './domain/dates';
import { without } from './domain/journal';
import { Account } from './platform/account';
import { androidFetch } from './platform/androidFetch';
import { ChatGptAccount } from './platform/chatGptAccount';
import { ChatGptModel } from './platform/chatGptModel';
import { openStorage } from './platform/idbStorage';
import { fileStorage, native } from './platform/native';
import { followKeyboard } from './ui/cursor';
import { homeScreen } from './ui/screens/home';
import { importScreen, newImport } from './ui/screens/import';
import { lockScreen } from './ui/screens/lock';
import { Ui } from './ui/ui';

const LATEST = 'https://api.github.com/repos/CianSteenkamp96/jrnl/releases/latest';
const SYNC_AFTER = 10_000;

async function start(root: HTMLElement) {
  const clock = { now: () => Date.now() };
  const storage = new SafeStorage(await openStorage(), native ? fileStorage : await openStorage('copy'));
  const [store, lock, settings, chatGpt] = await Promise.all([
    JournalStore.open(storage, clock),
    AppLock.open(storage, clock),
    Settings.open(storage, navigator.language),
    ChatGptAccount.open(storage, native?.loopback ?? null, clock, native?.onScreen ?? (async () => {})),
  ]);
  const account = new Account(native?.driveAuth ?? null, settings, store);
  const uploads = new Uploads(storage);
  const sync = new DriveSync(store, account.drive, clock, uploads, settings.get('lastSync'), (state) => {
    if (state.status === 'idle' && account.email) void settings.set({ lastSync: state.lastSync });
    backupWatch.synced(state);
    ui.refresh();
  });
  const backupWatch = new BackupWatch(settings, store, sync, clock);
  store.subscribe(backupWatch.changed); // before the screens, which show what it found
  const latest = async () => {
    const res = await fetch(LATEST);
    if (!res.ok) throw new Error(`GitHub gave an error (${res.status}).`);
    const { tag_name, assets } = (await res.json()) as { tag_name: string; assets?: { name: string }[] };
    return { tag: tag_name, assets: (assets ?? []).map(({ name }) => name) };
  };
  const updates = new Updates(__APP_VERSION__, latest, storage, clock);
  const models = new ChatGptModel(chatGpt, storage, native ? androidFetch(native.stream) : undefined);
  const chats = await JurnoChats.open(storage, {
    model: models,
    journal: () => without(store.journal, (id) => lock.isClosed(id)),
    today: () => toDate(new Date(clock.now())),
    clock,
  });
  const dictator = native && new Dictator(native.dictation);
  const ui = new Ui(
    root,
    {
      clock,
      storage,
      store,
      settings,
      lock,
      sync,
      backupWatch,
      account,
      updates,
      chatGpt,
      models,
      chats,
      dictator,
      native,
    },
    homeScreen,
  );

  chats.changed = ui.refresh;
  followKeyboard(root);

  // ---------- the lock
  const showLock = () =>
    ui.cover(
      lockScreen(() => {
        ui.uncover();
        void takeShared();
      }),
    );
  if (lock.locked) showLock();
  // Only now: while the app runs, words that are still being written may bring a chapter back.
  void lock.forget((id) => store.journal.chapters[id]?.gone === true && !chats.readIn(id));

  // ---------- backing up, a moment after the last change
  let syncTimer = 0;
  const backUp = () => {
    clearTimeout(syncTimer);
    if (account.email && navigator.onLine) void sync.run();
  };
  store.subscribe(() => {
    ui.refresh();
    if (store.journal === store.base) return;
    clearTimeout(syncTimer);
    syncTimer = window.setTimeout(backUp, SYNC_AFTER);
  });
  window.addEventListener('online', backUp);

  // ---------- text shared from another app
  let shared: { title?: string; text?: string } = {};
  const takeShared = async () => {
    if (!native || lock.locked) return;
    const { title, text } = await native.sharedText.take();
    if (text) shared = { title, text };
    if (!shared.text || lock.locked) return; // Android hands it over before we know that it is time to lock
    const note = newImport(shared.title, shared.text);
    shared = {};
    ui.openFromHome(importScreen(note));
  };
  await native?.sharedText.addListener('shared', () => void takeShared());

  // ---------- leaving and coming back
  native?.onBack(ui.back);
  native?.onPause(ui.pause);
  const active = (here: boolean) => {
    if (!here) {
      if (lock.left()) ui.timeUp(); // first, so that nothing can get in its way
      ui.pause();
      ui.background();
      void storage.flush();
    } else if (lock.returned()) ui.timeUp();
    if (lock.locked) return showLock();
    ui.closeUp();
    if (!here) return;
    ui.refresh(); // it may be another day by now
    backUp();
  };
  if (native) native.onActive(active);
  else document.addEventListener('visibilitychange', () => active(!document.hidden));

  window.addEventListener('unhandledrejection', (e) => {
    e.preventDefault();
    console.error(e.reason);
    ui.toast('Something could not be saved. Is there space left on the phone?');
  });
  void native?.webUpdate.ready();
  await takeShared();
  backUp();
}

const root = document.querySelector<HTMLElement>('#app');
if (root) {
  start(root).catch((e) => {
    console.error(e);
    root.textContent = `JRNL could not open your journal. Nothing was changed. (${e instanceof Error ? e.message : e})`;
  });
}
