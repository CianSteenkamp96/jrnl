import { type ChatModel, ModelError, type Storage } from '../app/ports';
import { type ChatGptAccount, reach } from './chatGptAccount';
import { errorCode, type HttpPlugin } from './native';

// See https://developers.openai.com/siwc/token-sharing-open-source/models-and-inference.md
const API = 'https://api.openai.com/v1';

interface OpenAiError {
  code?: string;
  message?: string;
  /** The part of the request that is wrong. */
  param?: string | null;
}
/** OpenAI does not take this part of the request. */
class NotTaken extends ModelError {
  constructor(
    readonly param: string,
    { problem, message }: ModelError,
  ) {
    super(problem, message);
  }
}
interface StreamEvent {
  type: string;
  delta?: string;
  response?: { error?: OpenAiError };
  error?: OpenAiError;
  code?: string;
  message?: string;
}

function explain(error: OpenAiError, status = ''): ModelError {
  switch (error.code) {
    case 'subscription_sharing_usage_limit_exceeded':
      return new ModelError('limit', 'Your ChatGPT plan has no room left for now. Please try again later.');
    case 'subscription_sharing_user_not_eligible':
      return new ModelError('failed', 'Jurno needs a ChatGPT Plus or Pro plan.');
    case 'subscription_sharing_invalid_user':
      return new ModelError('signin', 'Please connect ChatGPT again.');
    default:
      return new ModelError('failed', `ChatGPT gave an error. (${error.message ?? error.code ?? status})`);
  }
}

/** The events in a stream, whatever pieces it arrives in. */
async function* events(body: ReadableStream<Uint8Array>): AsyncGenerator<StreamEvent> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let rest = '';
  for (;;) {
    const { done, value } = await reader.read();
    rest += decoder.decode(value, { stream: !done });
    const blocks = rest.split(/\r?\n\r?\n/);
    rest = done ? '' : (blocks.pop() ?? '');
    for (const block of blocks) {
      const lines = block.split(/\r?\n/).filter((l) => l.startsWith('data:'));
      const data = lines.map((l) => l.slice(5).trim()).join('\n');
      if (data && data !== '[DONE]') yield JSON.parse(data);
    }
    if (done) return;
  }
}

interface Sending {
  method: 'GET' | 'POST';
  headers: Record<string, string>;
  body?: string;
  signal?: AbortSignal;
}

/** The same as fetch, by Android. The answer comes in one piece. */
async function reachByAndroid(
  http: HttpPlugin,
  url: string,
  { method, headers, body, signal }: Sending,
): Promise<Response> {
  const stopped = new Promise<never>((_, reject) => {
    const stop = () => reject(new DOMException('Stopped', 'AbortError'));
    if (signal?.aborted) stop();
    signal?.addEventListener('abort', stop, { once: true });
  });
  const request = http.request({
    method,
    url,
    headers,
    data: body,
    connectTimeout: 20_000,
    readTimeout: 180_000, // of silence; a model may think for a while
  });
  const answer = request.catch((e) => {
    const why = errorCode(e);
    throw new ModelError('offline', `There is no connection.${why ? ` (${why})` : ''}`);
  });
  const { status, data } = await Promise.race([answer, stopped]);
  return new Response(typeof data === 'string' ? data : JSON.stringify(data), { status });
}

/** The models of OpenAI, on the ChatGPT plan of the person. */
export class ChatGptModel implements ChatModel {
  private models: { id: string; name: string }[] | null = null;
  /** The account that offers these models. */
  private modelsOf: string | null = null;
  /** The page did not get through and Android did. A question must not be asked twice to find that out again. */
  private byAndroid = false;
  /** Models that do not let us say how long they may think. */
  private readonly ownPace = new Set<string>();

  constructor(
    private readonly account: ChatGptAccount,
    private readonly storage: Storage,
    private readonly http: HttpPlugin | null = null,
  ) {}

  /**
   * The page asks first, because it gets the answer word by word. It cannot tell "no connection" from an answer that
   * OpenAI does not let web pages read, so then Android tries.
   */
  private async send(url: string, sending: Sending): Promise<Response> {
    if (!this.http) return reach(url, sending);
    if (!this.byAndroid) {
      try {
        return await reach(url, sending);
      } catch (e) {
        if (!(e instanceof ModelError)) throw e; // stopped
      }
    }
    const answer = await reachByAndroid(this.http, url, sending);
    this.byAndroid = true;
    return answer;
  }

  private async call(path: string, init: Omit<Sending, 'headers'>): Promise<Response> {
    const send = (token: string) => {
      const type: Record<string, string> = init.body ? { 'Content-Type': 'application/json' } : {};
      return this.send(`${API}${path}`, { ...init, headers: { ...type, Authorization: `Bearer ${token}` } });
    };
    const token = await this.account.token();
    let res = await send(token);
    if (res.status === 401) res = await send(await this.account.token(token));
    if (res.ok) return res;
    const { error, detail } = await res.json().catch(() => ({}));
    if (res.status === 401) throw new ModelError('signin', 'Please connect ChatGPT again.');
    const problem = explain(error ?? { message: detail }, String(res.status));
    throw res.status === 400 && error?.param ? new NotTaken(error.param, problem) : problem;
  }

  async list(): Promise<{ id: string; name: string }[]> {
    if (!this.models?.length || this.modelsOf !== this.account.id) {
      const { id } = this.account;
      const { models } = await (await this.call('/models', { method: 'GET' })).json();
      this.modelsOf = id;
      this.models = ((models ?? []) as { slug: string; display_name: string; visibility: string }[])
        .filter((m) => m.visibility === 'list')
        .map((m) => ({ id: m.slug, name: m.display_name }));
    }
    return this.models;
  }
  /** The model that the person picked, or else the first that OpenAI offers. */
  async chosen(): Promise<string> {
    const list = await this.list();
    const picked = await this.storage.get<string>('jurno-model');
    const model = list.find((m) => m.id === picked) ?? list[0];
    if (!model) throw new ModelError('failed', 'ChatGPT offers no model for this plan.');
    return model.id;
  }
  choose(id: string): Promise<void> {
    return this.storage.set('jurno-model', id);
  }

  async answer(
    { instructions, messages, signal }: Parameters<ChatModel['answer']>[0],
    onText: (text: string) => void,
  ): Promise<void> {
    const model = await this.chosen();
    const body = {
      model,
      instructions,
      input: messages,
      store: false, // OpenAI does not keep the conversation for us
      stream: true,
    };
    const post = (more: object) =>
      this.call('/responses', { method: 'POST', body: JSON.stringify({ ...body, ...more }), signal });
    // Looking things up in entries needs little thinking, and thinking is a good part of the wait.
    const quick = { reasoning: { effort: 'low' } };
    const res = await post(this.ownPace.has(model) ? {} : quick).catch((e) => {
      if (!(e instanceof NotTaken && e.param.startsWith('reasoning'))) throw e;
      this.ownPace.add(model);
      return post({});
    });
    const brokeOff = new ModelError('offline', 'The answer broke off.');
    if (!res.body) throw brokeOff;
    try {
      for await (const e of events(res.body)) {
        if (e.type === 'response.output_text.delta' || e.type === 'response.refusal.delta')
          onText(e.delta ?? '');
        else if (e.type === 'response.completed') return;
        else if (e.type === 'response.incomplete') throw brokeOff;
        else if (e.type === 'response.failed') throw explain(e.response?.error ?? {});
        else if (e.type === 'error') throw explain(e.error ?? e);
      }
    } catch (e) {
      throw e instanceof TypeError ? brokeOff : e; // the connection was lost
    }
    throw brokeOff;
  }
}
