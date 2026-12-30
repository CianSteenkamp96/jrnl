import type { AppLock } from '../app/appLock';
import type { BackupWatch } from '../app/backupWatch';
import type { Dictator } from '../app/dictator';
import type { DriveSync } from '../app/driveSync';
import type { JournalStore } from '../app/journalStore';
import type { JurnoChats } from '../app/jurnoChats';
import type { Clock } from '../app/ports';
import type { SafeStorage } from '../app/safeStorage';
import type { Settings } from '../app/settings';
import type { Updates } from '../app/updates';
import { toDate } from '../domain/dates';
import type { Account } from '../platform/account';
import type { ChatGptAccount } from '../platform/chatGptAccount';
import type { ChatGptModel } from '../platform/chatGptModel';
import type { Native } from '../platform/native';
import { h } from './dom';

/** Everything the screens can use. Put together once, in main.ts. */
export interface Services {
  clock: Clock;
  storage: SafeStorage;
  store: JournalStore;
  settings: Settings;
  lock: AppLock;
  sync: DriveSync;
  backupWatch: BackupWatch;
  account: Account;
  updates: Updates;
  chatGpt: ChatGptAccount;
  models: ChatGptModel;
  chats: JurnoChats;
  dictator: Dictator | null;
  native: Native | null;
}

export interface Screen {
  el: HTMLElement;
  /** Something changed outside the screen. Without this, the screen is simply drawn again. */
  changed?(): void;
  /** The app may be on its way out and never come back: save now. */
  pause?(): void;
  /** The app is in the background. */
  background?(): void;
  /** The screen is going away. */
  leave?(): void;
}
export interface MakeScreen {
  (ui: Ui): Screen;
  /** The chapters that the screen shows something of, see aboutChapters(). */
  chapterIds?: () => string[];
}
interface Place {
  make: MakeScreen;
  scroll: number | null;
}

/** Shows one screen at a time and remembers the way back. */
export class Ui {
  private readonly main = h('main');
  private readonly shade = h('div', { class: 'shade', hidden: true });
  private readonly status = h('div', { class: 'toast', role: 'status' });
  private places: Place[];
  private screen: Screen | null = null;
  private covered = false;
  private toastTimer = 0;
  private toastTime = 0;
  private hideTimer = 0;
  /** What Android was last told; null until the first time. */
  private hidden: boolean | null = null;
  /** The password was needed to get the sheet that is there now. */
  sheetIsPrivate = false;

  constructor(
    root: HTMLElement,
    readonly services: Services,
    home: MakeScreen,
  ) {
    this.places = [{ make: home, scroll: null }];
    this.shade.addEventListener('click', (e) => e.target === this.shade && this.closeSheet());
    root.append(this.main, this.shade, this.status);
    this.draw();
  }

  today = () => toDate(new Date(this.services.clock.now()));
  now = () => this.services.clock.now();
  newId = () => crypto.randomUUID();

  // ---------- going around

  private get place() {
    return this.places.at(-1) as Place;
  }
  private get scroller() {
    return this.main.querySelector<HTMLElement>('.body');
  }
  private draw() {
    if (this.covered) return; // uncover() draws it
    this.services.lock.keepOpen(this.places.flatMap(({ make }) => make.chapterIds?.() ?? []));
    this.hide();
    this.screen = this.place.make(this);
    this.main.replaceChildren(this.screen.el);
    const { scroller } = this;
    if (!scroller) return;
    const atEnd = scroller.dataset.start === 'end';
    scroller.scrollTop = this.place.scroll ?? (atEnd ? scroller.scrollHeight : 0);
  }
  private away() {
    if (this.covered) return;
    this.place.scroll = this.scroller?.scrollTop ?? null;
    this.closeSheet();
    const old = this.screen;
    this.screen = null; // so that what leave() changes does not draw it again
    old?.leave?.();
  }
  open(make: MakeScreen) {
    this.away();
    this.places.push({ make, scroll: null });
    this.draw();
  }
  /** Go to a screen as if coming straight from home. */
  openFromHome(make: MakeScreen) {
    this.away();
    this.places = [this.places[0] as Place, { make, scroll: null }];
    this.draw();
  }
  back = () => {
    if (!this.shade.hidden) return this.closeSheet();
    if (this.covered || this.places.length === 1) return this.services.native?.minimize();
    this.away();
    this.places.pop();
    this.draw();
  };
  /** Draw the same screen again from the start, because a chapter was opened or closed. */
  redraw() {
    if (this.covered) return;
    this.away();
    this.draw();
  }
  /** Is this the screen now? */
  isAt = (make: MakeScreen) => !this.covered && this.place.make === make;
  /** Ask for the password when this screen is about a chapter that is closed by now. */
  closeUp() {
    if (this.place.make.chapterIds?.().some((id) => this.services.lock.isClosed(id))) this.redraw();
  }
  /** The person was away for long. What the password opened before has to go. */
  timeUp() {
    if (this.sheetIsPrivate) this.closeSheet();
  }
  /** Keep the app out of the list of recent apps while there is something in it to hide. */
  private hide() {
    clearTimeout(this.hideTimer);
    const { lock, native } = this.services;
    if (lock.hides === this.hidden) return;
    const tell = () => {
      this.hidden = lock.hides;
      void native?.guard.hide({ on: lock.hides });
    };
    if (lock.hides) tell();
    else this.hideTimer = window.setTimeout(tell, 1000); // Android may be taking its picture right now
  }
  /** Something changed: show it. */
  refresh = () => {
    this.hide();
    if (this.covered || !this.screen) return;
    if (this.screen.changed) return this.screen.changed();
    this.place.scroll = this.scroller?.scrollTop ?? null;
    this.draw();
  };
  pause = () => this.screen?.pause?.();
  background = () => this.screen?.background?.();

  /** Take everything off the screen and show only this, until uncover(). */
  cover(make: MakeScreen) {
    if (!this.covered) this.away();
    this.covered = true;
    this.hide();
    this.toast('');
    this.main.replaceChildren(make(this).el);
  }
  uncover() {
    if (!this.covered) return;
    this.covered = false;
    this.draw();
  }

  // ---------- on top of the screen

  sheet(title: string, ...content: Parameters<typeof h>[2][]) {
    this.sheetIsPrivate = false;
    this.shade.replaceChildren(
      h(
        'div',
        { class: 'sheet', role: 'dialog', 'aria-modal': 'true', 'aria-label': title },
        h('h2', {}, title),
        content,
      ),
    );
    this.shade.hidden = false;
    this.main.inert = true;
    this.fade();
  }
  closeSheet() {
    if (this.shade.hidden) return;
    this.shade.hidden = true;
    this.shade.replaceChildren();
    this.main.inert = false;
    this.fade();
  }
  /** A message goes away by itself. Behind a sheet nobody can read it, so its time starts after that. */
  private fade() {
    clearTimeout(this.toastTimer);
    if (this.shade.hidden) this.toastTimer = window.setTimeout(() => this.toast(''), this.toastTime);
  }
  toast(text: string, action?: { label: string; run: () => void }) {
    const run = () => {
      this.toast('');
      action?.run();
    };
    const act = action && h('button', { type: 'button', on: { click: run } }, action.label);
    this.status.replaceChildren(...(text ? [h('div', {}, h('span', {}, text), act)] : []));
    this.toastTime = action ? 8000 : 5000;
    if (text) this.fade();
    else clearTimeout(this.toastTimer);
  }
}
