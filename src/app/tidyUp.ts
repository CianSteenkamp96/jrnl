import { keepsWords, TIDY_INSTRUCTIONS } from '../domain/tidy';
import { type ChatModel, ModelError } from './ports';

const LONGEST_MS = 40_000;

/** Lets the AI correct what was dictated. Null after `signal`; a ModelError when it did not work, or lost words. */
export async function tidyUp(
  model: ChatModel,
  said: string,
  signal: AbortSignal,
  longest = LONGEST_MS,
): Promise<string | null> {
  const stop = new AbortController();
  const end = () => stop.abort();
  signal.addEventListener('abort', end);
  const timer = setTimeout(end, longest);
  const content = said.trim();
  let tidied = '';
  try {
    await model.answer(
      { instructions: TIDY_INSTRUCTIONS, messages: [{ role: 'user', content }], signal: stop.signal },
      (more) => {
        tidied += more;
      },
    );
  } catch (e) {
    if (signal.aborted) return null;
    throw stop.signal.aborted ? new ModelError('offline', 'ChatGPT took too long.') : e;
  } finally {
    clearTimeout(timer);
    signal.removeEventListener('abort', end);
  }
  if (signal.aborted) return null;
  tidied = tidied.trim();
  if (!keepsWords(content, tidied)) throw new ModelError('failed', 'ChatGPT changed too much.');
  return tidied;
}
