import type { JournalStore } from '../app/journalStore';
import { DriveError } from '../app/ports';
import type { Settings } from '../app/settings';
import { type Access, DriveApi } from './driveApi';
import { type DriveAuthPlugin, errorCode } from './native';

/**
 * What Google Play services say when the app is not registered with Google, see docs/google-setup.md. Usually that
 * is status 10, but it also comes as 8, "internal error".
 */
const UNKNOWN_APP = /failed \(8\)|does not know this app/;

/** What DriveAuth.java says without a connection. */
const UNREACHABLE = /cannot be reached/;

/** The Google account that JRNL backs up to. */
export class Account implements Access {
  readonly drive = new DriveApi(this);
  /** True while the person asked for something, so Google may open its own screen. */
  private interactive = false;
  private signingIn = false;
  /** The last sign-in failed because Google does not know the app. */
  needsSetup = false;

  constructor(
    private readonly auth: DriveAuthPlugin | null,
    private readonly settings: Settings,
    private readonly store: JournalStore,
  ) {}

  get available() {
    return this.auth !== null;
  }
  get email() {
    return this.settings.get('account');
  }

  async token(): Promise<string> {
    if (!this.auth) throw new DriveError('failed', 'Google Drive only works in the Android app.');
    try {
      const email = this.signingIn ? null : this.email;
      return (await this.auth.authorize({ email, interactive: this.interactive })).token;
    } catch (e) {
      if (errorCode(e) === 'TAP')
        throw new DriveError('tap', 'Google wants you to confirm. Tap “Back up now”.');
      const why = e instanceof Error ? e.message : 'Google sign-in failed.';
      throw new DriveError(UNREACHABLE.test(why) ? 'offline' : 'failed', why);
    }
  }
  async clear(token: string): Promise<void> {
    await this.auth?.clear({ token });
  }

  /** Run something that came from a tap. */
  async fromTap<T>(fn: () => Promise<T>): Promise<T> {
    this.interactive = true;
    try {
      return await fn();
    } finally {
      this.interactive = false;
    }
  }

  signIn(): Promise<void> {
    return this.fromTap(async () => {
      this.signingIn = true;
      this.needsSetup = false;
      this.drive.forgetAccess();
      try {
        const account = await this.drive.email();
        await this.store.forgetBase();
        await this.settings.set({ account, lastSync: null });
      } catch (e) {
        this.needsSetup = e instanceof Error && UNKNOWN_APP.test(e.message);
        throw e;
      } finally {
        this.signingIn = false;
      }
    });
  }
  async signOut(): Promise<void> {
    this.drive.forgetAccess();
    await this.settings.set({ account: null, lastSync: null });
    await this.store.forgetBase();
  }
}
