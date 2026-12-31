export type SpeechProblem = 'PERMISSION' | 'OFFLINE' | 'LANGUAGE' | 'BUSY' | 'SILENCE' | 'FAILED';
export interface SpeechState {
  listening: boolean;
  online: boolean;
  /** Words are heard from now on. Before that, the phone is still starting. */
  ready: boolean;
}
export const NOT_LISTENING: SpeechState = { listening: false, online: false, ready: false };
/** What listens on the phone. */
export interface Recogniser {
  start(options: { language: string; choices: string[] }): Promise<void>;
  stop(): Promise<void>;
  addListener(name: 'words', fn: (e: { text: string; final: boolean }) => void): unknown;
  addListener(name: 'state', fn: (e: SpeechState) => void): unknown;
  addListener(name: 'problem', fn: (e: { code: SpeechProblem; detail?: number }) => void): unknown;
}
export interface Hearer {
  words(text: string, final: boolean): void;
  state(state: SpeechState): void;
  /** `detail` is Android's own number for it. */
  problem(code: SpeechProblem, detail?: number): void;
}

/** Passes what the phone hears to whichever field is listening now, and to no other. */
export class Dictator {
  state = NOT_LISTENING;
  private hearer: Hearer | null = null;
  private asked = false;

  constructor(private readonly recogniser: Recogniser) {
    recogniser.addListener('words', ({ text, final }) => this.hearer?.words(text, final));
    recogniser.addListener('problem', ({ code, detail }) => this.hearer?.problem(code, detail));
    recogniser.addListener('state', (state) => {
      // It only began after the field was gone, for example because Android first asked for permission.
      if (!this.hearer && state.listening) return void this.stop();
      this.state = state;
      this.hearer?.state(state);
    });
  }

  /** Also used to go on in another language; the phone then stops the old one itself. */
  async start(hearer: Hearer, options: { language: string; choices: string[] }): Promise<void> {
    this.hearer = hearer;
    this.asked = true;
    try {
      await this.recogniser.start(options);
    } catch {
      hearer.problem('FAILED');
    }
  }
  /** The last words may still come in after this. */
  stop(): Promise<void> {
    return this.recogniser.stop();
  }
  /** The field is going away: stop, and hear nothing more. */
  leave() {
    this.hearer = null;
    if (this.asked) void this.stop();
    this.asked = false;
    this.state = NOT_LISTENING;
  }
}
