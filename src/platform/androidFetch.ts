import { ModelError } from '../app/ports';
import { errorCode, type StreamPlugin } from './native';

export interface Sending {
  method: 'GET' | 'POST';
  headers: Record<string, string>;
  body?: string;
  signal?: AbortSignal;
}
export type Fetch = (url: string, sending: Sending) => Promise<Response>;

const stopped = () => new DOMException('Stopped', 'AbortError');
const bytes = (base64: string) => Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));

/** The same as fetch, but Android asks. Without an answer, the ModelError says what Android ran into. */
export function androidFetch(stream: StreamPlugin): Fetch {
  const incoming = new Map<string, ReadableStreamDefaultController<Uint8Array>>();
  let listening: Promise<unknown> | null = null;
  const listen = () =>
    Promise.all([
      stream.addListener('part', ({ id, data }) => incoming.get(id)?.enqueue(bytes(data))),
      stream.addListener('end', ({ id, problem }) => {
        const answer = incoming.get(id);
        incoming.delete(id);
        // A TypeError is also what fetch gives when the connection is lost halfway.
        if (problem) answer?.error(new TypeError(problem));
        else answer?.close();
      }),
    ]);

  return async (url, { method, headers, body, signal }) => {
    listening ??= listen();
    await listening; // or the first part could be missed
    if (signal?.aborted) throw stopped();
    const id = crypto.randomUUID();
    const stop = () => {
      const answer = incoming.get(id);
      if (!answer) return; // it was complete
      incoming.delete(id);
      answer.error(stopped());
      void stream.stop({ id });
    };
    const answer = new ReadableStream<Uint8Array>({
      start: (controller) => void incoming.set(id, controller),
      cancel: () => {
        incoming.delete(id);
        void stream.stop({ id });
      },
    });
    const aborted = new Promise<never>((_, reject) => {
      const abort = () => {
        stop();
        reject(stopped());
      };
      signal?.addEventListener('abort', abort, { once: true });
    });
    aborted.catch(() => {}); // after the answer began, nobody waits for this any more
    const begun = stream.start({ id, url, method, headers, body }).catch((e) => {
      incoming.delete(id);
      const why = errorCode(e);
      throw new ModelError('offline', `There is no connection.${why ? ` (${why})` : ''}`);
    });
    const { status } = await Promise.race([begun, aborted]);
    return new Response(answer, { status });
  };
}
