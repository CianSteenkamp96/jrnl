// The Android side of the app. Each interface here is a small Java class in android/app/src/main/java.
// In a browser, which is only used for development, `native` is null.

import { App } from '@capacitor/app';
import { Capacitor, type PluginListenerHandle, registerPlugin } from '@capacitor/core';
import { Directory, Encoding, Filesystem } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';
import type { Storage } from '../app/ports';

type Listen<Events> = {
  addListener<K extends keyof Events & string>(
    name: K,
    fn: (event: Events[K]) => void,
  ): Promise<PluginListenerHandle>;
};

/** Dictation.java. Listens until stop(), through pauses. */
export interface DictationPlugin
  extends Listen<{
    words: { text: string; final: boolean };
    /** `online`: the sound goes to Google, because the phone cannot do this language by itself. */
    /** `ready`: words are heard from now on. Starting takes a moment, and what is said before is lost. */
    state: { listening: boolean; online: boolean; ready: boolean };
    problem: { code: 'PERMISSION' | 'OFFLINE' | 'LANGUAGE' | 'BUSY' | 'SILENCE' | 'FAILED'; detail?: number };
  }> {
  info(): Promise<{ available: boolean; auto: boolean }>;
  start(options: { language: string; choices: string[] }): Promise<void>;
  stop(): Promise<void>;
  /** Can the phone do this language by itself? */
  offline(options: { language: string }): Promise<{ state: 'ready' | 'download' | 'busy' | 'no' }>;
  download(options: { language: string }): Promise<void>;
}
/** DriveAuth.java. Rejects with code TAP when Google wants the person to confirm. */
export interface DriveAuthPlugin {
  authorize(options: { email: string | null; interactive: boolean }): Promise<{ token: string }>;
  clear(options: { token: string }): Promise<void>;
}
/** Guard.java: the fingerprint, and hiding the app in the list of recent apps. */
export interface GuardPlugin {
  available(): Promise<{ fingerprint: boolean }>;
  /** Trust the fingerprints that are on the phone now. */
  trust(): Promise<void>;
  /** Rejects with code CHANGED when fingerprints were added since trust(), or CANCELLED. */
  check(): Promise<void>;
  hide(options: { on: boolean }): Promise<void>;
}
/** SharedText.java: text that another app shared with JRNL. */
export interface SharedTextPlugin extends Listen<{ shared: Record<string, never> }> {
  /** Hands the text over once. */
  take(): Promise<{ title?: string; text?: string }>;
}
/** Updater.java. install() resolves once Android's installer is open. */
export interface UpdaterPlugin extends Listen<{ progress: { percent: number } }> {
  install(options: { url: string }): Promise<void>;
}
/** WebUpdate.java: newer pages for the app that is installed, without Android installing anything. */
export interface WebUpdatePlugin extends Listen<{ progress: { percent: number } }> {
  /** `native` names the Android side of this app. Only pages made for the same one can come in this way. */
  info(): Promise<{ native: string }>;
  /** Fetches the pages and checks that they are signed with the key of this app. */
  install(options: { url: string; version: string }): Promise<void>;
  /** Go on with the pages that came in. Everything must be saved. */
  restart(): Promise<void>;
  /** The app started well. Pages that never say so are left out the next time. */
  ready(): Promise<void>;
}
/** Loopback.java: a page in the browser that hands its answer back to the app, over an address on the phone itself. */
export interface LoopbackPlugin {
  /** Wait for the browser to come to /auth/callback with this `state`. */
  listen(options: { state: string }): Promise<{ port: number }>;
  /** Opens the page. Gives the query that the browser came back with. */
  open(options: { url: string }): Promise<{ query: string }>;
}
/** Stream.java: a request by Android, so the rules for web pages do not count. The answer comes in while it is made. */
export interface StreamPlugin
  extends Listen<{
    /** `data`: bytes, in base64. */
    part: { id: string; data: string };
    end: { id: string; problem?: string };
  }> {
  /** Resolves when the answer begins. Rejects with what went wrong as code. */
  start(options: {
    id: string;
    url: string;
    method: string;
    headers: Record<string, string>;
    body?: string;
  }): Promise<{ status: number }>;
  stop(options: { id: string }): Promise<void>;
}

export interface Native {
  dictation: DictationPlugin;
  driveAuth: DriveAuthPlugin;
  guard: GuardPlugin;
  sharedText: SharedTextPlugin;
  stream: StreamPlugin;
  updater: UpdaterPlugin;
  loopback: LoopbackPlugin;
  webUpdate: WebUpdatePlugin;
  /** The app went to the background or came back. A question from Android on top of the app does not count. */
  onActive(fn: (active: boolean) => void): void;
  /** Resolves when the app is on the screen, at once if it is. The page itself does not know: it counts as visible behind the browser too. */
  onScreen(): Promise<void>;
  /** Something may be about to cover the app; also when it then goes to the background. */
  onPause(fn: () => void): void;
  onBack(fn: () => void): void;
  minimize(): void;
}

export const native: Native | null = Capacitor.isNativePlatform()
  ? {
      dictation: registerPlugin<DictationPlugin>('Dictation'),
      driveAuth: registerPlugin<DriveAuthPlugin>('DriveAuth'),
      guard: registerPlugin<GuardPlugin>('Guard'),
      sharedText: registerPlugin<SharedTextPlugin>('SharedText'),
      stream: registerPlugin<StreamPlugin>('Stream'),
      updater: registerPlugin<UpdaterPlugin>('Updater'),
      loopback: registerPlugin<LoopbackPlugin>('Loopback'),
      webUpdate: registerPlugin<WebUpdatePlugin>('WebUpdate'),
      onActive: (fn) => void App.addListener('appStateChange', ({ isActive }) => fn(isActive)),
      onScreen: () =>
        new Promise((done) => {
          const seen = (state: { isActive: boolean }) => {
            if (!state.isActive) return;
            void listening.then((l) => l.remove());
            done();
          };
          const listening = App.addListener('appStateChange', seen);
          void App.getState().then(seen);
        }),
      onPause: (fn) => void App.addListener('pause', fn),
      onBack: (fn) => void App.addListener('backButton', fn),
      minimize: () => void App.minimizeApp(),
    }
  : null;

export const errorCode = (e: unknown): string => (e as { code?: string } | null)?.code ?? '';

/** Values in files that belong to the app, for SafeStorage. */
export const fileStorage: Storage = {
  get: async (key) => {
    const file = { path: `copy-${key}.json`, directory: Directory.Data, encoding: Encoding.UTF8 };
    return JSON.parse(String((await Filesystem.readFile(file)).data));
  },
  set: async (key, value) => {
    await Filesystem.writeFile({
      path: `copy-${key}.json`,
      directory: Directory.Data,
      encoding: Encoding.UTF8,
      data: JSON.stringify(value),
    });
  },
};

/** Hand a text file to the person: Android's share menu, or a download in a browser. */
export async function giveFile(name: string, data: string): Promise<void> {
  if (native) {
    const { uri } = await Filesystem.writeFile({
      path: name,
      data,
      directory: Directory.Cache,
      encoding: Encoding.UTF8,
    });
    await Share.share({ title: name, files: [uri] }).catch(() => {}); // closing the menu counts as an error
    return;
  }
  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob([data], { type: 'application/json' }));
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 10_000);
}
