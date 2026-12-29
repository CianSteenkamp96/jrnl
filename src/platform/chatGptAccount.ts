import { type Clock, ModelError, type Storage } from '../app/ports';
import type { LoopbackPlugin } from './native';

// "Sign in with ChatGPT" for open-source apps, which run on the ChatGPT plan of the person.
// See https://developers.openai.com/siwc/token-sharing-open-source/sign-in.md
const ISSUER = 'https://auth.openai.com';
const AUTHORIZE = `${ISSUER}/api/accounts/authorize`;
const TOKEN = `${ISSUER}/api/accounts/oauth/token`;
const REVOKE = `${ISSUER}/api/accounts/oauth/revoke`;
const RESOURCE = 'https://api.openai.com/v1';
const USE_PLAN = 'chatgpt.tokens.use.direct';
const SCOPE = `openid profile email offline_access resource.invoke ${USE_PLAN}`;
/** Only for the first time; OpenAI then hands out an id for this phone. */
const NEW_CLIENT = 'dynamic_agent_client';
/** Only these mean that the connection is over. Anything else may just be a network that is in the way. */
const OVER = [
  'invalid_grant',
  'invalid_client',
  'invalid_refresh_token',
  'token_expired',
  'refresh_token_expired',
  'refresh_token_invalidated',
  'refresh_token_reused',
];

interface Saved {
  /** Tells this phone apart from others. Stays the same, also after disconnecting. */
  host: string;
  /** Who connected before. Stays when the connection runs out, to make connecting again easy. */
  known: { clientId: string; idToken: string; email: string } | null;
  tokens: { access: string; refresh: string; until: number } | null;
}
interface TokenAnswer {
  access_token: string;
  refresh_token: string;
  id_token?: string;
  expires_in: number;
  scope?: string;
}

const base64url = (bytes: Uint8Array) =>
  btoa(String.fromCharCode(...bytes))
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replace(/=+$/, '');
const random = () => base64url(crypto.getRandomValues(new Uint8Array(32)));
const claims = (jwt: string) => {
  const text = atob((jwt.split('.')[1] ?? '').replaceAll('-', '+').replaceAll('_', '/'));
  return JSON.parse(new TextDecoder().decode(Uint8Array.from(text, (c) => c.charCodeAt(0))));
};

/** fetch, with "there is no connection" as a problem that the app knows. */
export async function reach(url: string, init: RequestInit): Promise<Response> {
  try {
    return await fetch(url, init);
  } catch (e) {
    if (e instanceof DOMException && e.name === 'AbortError') throw e;
    throw new ModelError('offline', 'There is no connection.');
  }
}

/** How long to wait before each next try, in ms, when the network is not back yet after the browser. */
const PATIENCE = [250, 500, 1000, 2000, 4000, 6000];

/** Resolves when the app is on the screen, at once if it is. */
export const pageOnScreen = () =>
  new Promise<void>((done) => {
    const look = () => {
      if (document.hidden) return;
      document.removeEventListener('visibilitychange', look);
      done();
    };
    document.addEventListener('visibilitychange', look);
    look();
  });

/** The ChatGPT account that Jurno runs on. Kept on this phone only, never in Drive or in an export. */
export class ChatGptAccount {
  private renewing: Promise<string> | null = null;

  private constructor(
    private readonly storage: Storage,
    private readonly loopback: LoopbackPlugin | null,
    private readonly clock: Clock,
    private readonly onScreen: () => Promise<void>,
    private saved: Saved,
  ) {}

  static async open(
    storage: Storage,
    loopback: LoopbackPlugin | null,
    clock: Clock,
    onScreen: () => Promise<void> = pageOnScreen,
  ): Promise<ChatGptAccount> {
    const fresh: Saved = { host: `urn:uuid:${crypto.randomUUID()}`, known: null, tokens: null };
    const saved = (await storage.get<Saved>('chatgpt')) ?? fresh;
    return new ChatGptAccount(storage, loopback, clock, onScreen, saved);
  }

  get available() {
    return this.loopback !== null;
  }
  get connected() {
    return this.saved.tokens !== null;
  }
  /** Something that differs between accounts. */
  get id() {
    return this.saved.known?.idToken ?? null;
  }
  get email() {
    return this.saved.known?.email ?? null;
  }

  private save(change: Partial<Saved>) {
    this.saved = { ...this.saved, ...change };
    return this.storage.set('chatgpt', this.saved);
  }
  private post(url: string, form: Record<string, string>) {
    return reach(url, { method: 'POST', body: new URLSearchParams(form) });
  }

  /** Opens the browser, where the person says yes or no. */
  async connect(): Promise<void> {
    if (!this.loopback) throw new ModelError('failed', 'Jurno only works in the Android app.');
    const { known, host } = this.saved;
    await this.save({}); // `host` has to be the same the next time
    const [state, nonce, verifier] = [random(), random(), random()];
    const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier));
    const { port } = await this.loopback.listen({ state });
    const redirect = `http://127.0.0.1:${port}/auth/callback`;
    const who: Record<string, string> = known
      ? { client_id: known.clientId, id_token_hint: known.idToken, login_hint: known.email }
      : { client_id: NEW_CLIENT, agent_name_hint: 'JRNL' };
    const query = new URLSearchParams({
      ...who,
      ext_agent_host_id: host,
      response_type: 'code',
      redirect_uri: redirect,
      scope: SCOPE,
      resource: RESOURCE,
      state,
      nonce,
      code_challenge_method: 'S256',
      code_challenge: base64url(new Uint8Array(hash)),
    });
    const back = new URLSearchParams((await this.loopback.open({ url: `${AUTHORIZE}?${query}` })).query);
    if (back.get('error') === 'access_denied')
      throw new ModelError('failed', 'You did not allow JRNL to use ChatGPT.');
    const code = back.get('code');
    const clientId = back.get('client_id') ?? known?.clientId;
    const mixedUp = back.get('state') !== state || (known && clientId !== known.clientId);
    if (!code || !clientId || mixedUp) {
      const why = back.get('error');
      if (known) await this.save({ known: null }); // start fresh the next time, in case that is what is wrong
      throw new ModelError('failed', `That did not work. Please try again.${why ? ` (${why})` : ''}`);
    }

    const answer = await this.afterBrowser({
      grant_type: 'authorization_code',
      client_id: clientId,
      code,
      code_verifier: verifier,
      redirect_uri: redirect,
    });
    // It comes straight from OpenAI over a secure connection, so the signature adds nothing.
    const idToken = answer.id_token ?? '';
    const { iss, aud, nonce: seen, email } = claims(idToken);
    if (iss !== ISSUER || ![aud].flat().includes(clientId) || seen !== nonce)
      throw new ModelError('failed', 'OpenAI’s answer was not meant for JRNL. Please try again.');
    if (!answer.scope?.split(' ').includes(USE_PLAN))
      throw new ModelError('failed', 'JRNL was not allowed to use your ChatGPT plan.');
    await this.save({ known: { clientId, idToken, email: email ?? '' }, tokens: this.lasting(answer) });
  }

  /**
   * The answer of the browser comes while the browser is still on top of the app. Android refuses the network to an
   * app that is not on the screen, and may need a moment to give it back.
   */
  private async afterBrowser(form: Record<string, string>): Promise<TokenAnswer> {
    for (const pause of PATIENCE) {
      await this.onScreen();
      try {
        return await this.tokens(form);
      } catch (e) {
        if (!(e instanceof ModelError) || e.problem !== 'offline') throw e;
      }
      await new Promise((done) => setTimeout(done, pause));
    }
    return this.tokens(form);
  }

  private lasting = (a: TokenAnswer) => ({
    access: a.access_token,
    refresh: a.refresh_token,
    until: this.clock.now() + a.expires_in * 1000,
  });

  private async tokens(form: Record<string, string>): Promise<TokenAnswer> {
    const res = await this.post(TOKEN, { ...form, resource: RESOURCE });
    if (res.ok) return res.json();
    const { error } = await res.json().catch(() => ({}));
    const code = typeof error === 'string' ? error : error?.code;
    // OpenAI does not know this phone any more: be a new one the next time.
    if (code === 'invalid_client') await this.save({ known: null, tokens: null });
    if (OVER.includes(code)) throw new ModelError('signin', `Please connect ChatGPT again. (${code})`);
    throw new ModelError(
      'failed',
      `OpenAI did not answer well (${code ?? res.status}). Please try again later.`,
    );
  }

  /** A token for a request. With `refused`, a new one instead of that one. */
  async token(refused?: string): Promise<string> {
    const { tokens } = this.saved;
    if (!tokens) throw new ModelError('signin', 'Connect ChatGPT first.');
    if (tokens.access !== refused && this.clock.now() < tokens.until - 60_000) return tokens.access;
    // A refresh token works only once, so everybody waits for the same one.
    this.renewing ??= this.renew(tokens.refresh).finally(() => {
      this.renewing = null;
    });
    return this.renewing;
  }
  private async renew(refresh: string): Promise<string> {
    try {
      const client_id = this.saved.known?.clientId ?? '';
      const answer = await this.tokens({ grant_type: 'refresh_token', client_id, refresh_token: refresh });
      if (this.saved.tokens?.refresh !== refresh) {
        await this.revoke(answer.refresh_token, client_id);
        throw new ModelError('signin', 'ChatGPT was disconnected.');
      }
      await this.save({ tokens: this.lasting(answer) });
      return answer.access_token;
    } catch (e) {
      const current = this.saved.tokens?.refresh === refresh;
      if (current && e instanceof ModelError && e.problem === 'signin') await this.save({ tokens: null });
      throw e;
    }
  }

  async disconnect(): Promise<void> {
    const { tokens, known } = this.saved;
    await this.save({ tokens: null, known: null });
    if (tokens && known) await this.revoke(tokens.refresh, known.clientId);
  }
  private async revoke(token: string, client_id: string) {
    const form = { token, token_type_hint: 'refresh_token', client_id };
    await this.post(REVOKE, form).catch(() => {}); // offline: the token runs out by itself
  }
}
