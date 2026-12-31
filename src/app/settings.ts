import type { Storage } from './ports';

export const LANGUAGES = { en: 'English', af: 'Afrikaans', nl: 'Nederlands', auto: 'Auto' } as const;
export type Language = keyof typeof LANGUAGES;
export const ENGLISH = {
  'en-GB': 'British',
  'en-US': 'American',
  'en-ZA': 'South African',
  'en-AU': 'Australian',
  'en-IE': 'Irish',
  'en-IN': 'Indian',
} as const;
export type English = keyof typeof ENGLISH;

export interface SettingValues {
  language: Language;
  english: English;
  /** Let ChatGPT correct what was dictated. */
  tidy: boolean;
  /** The Google account that JRNL backs up to, or null. */
  account: string | null;
  lastSync: number | null;
  /** When the oldest change was made that is not in Drive yet, or null. */
  waitingSince: number | null;
}

/** Choices that belong to this device and are not synced. */
export class Settings {
  private constructor(
    private readonly storage: Storage,
    private values: SettingValues,
  ) {}

  /** `locale` is the language of the phone, for a first guess at the accent. */
  static async open(storage: Storage, locale: string): Promise<Settings> {
    const english = locale in ENGLISH ? (locale as English) : 'en-GB';
    const first: SettingValues = {
      language: 'en',
      english,
      tidy: false,
      account: null,
      lastSync: null,
      waitingSince: null,
    };
    return new Settings(storage, { ...first, ...(await storage.get<Partial<SettingValues>>('settings')) });
  }
  get<K extends keyof SettingValues>(key: K): SettingValues[K] {
    return this.values[key];
  }
  set(change: Partial<SettingValues>): Promise<void> {
    this.values = { ...this.values, ...change };
    return this.storage.set('settings', this.values);
  }
  /** What to tell the speech recogniser: one language, or some to choose from. Android cannot recognise Afrikaans by itself. */
  speech(): { language: string; choices: string[] } {
    const tags = { en: this.values.english, af: 'af-ZA', nl: 'nl-NL' };
    const { language } = this.values;
    return { language: language === 'auto' ? 'auto' : tags[language], choices: [tags.en, tags.nl] };
  }
}
