import { expect, test } from 'vitest';
import { type ChatModel, ModelError } from '../../src/app/ports';
import { tidyUp } from '../../src/app/tidyUp';
import { keepsWords, replaceSpoken } from '../../src/domain/tidy';

test.each([
  ['points and capitals', 'we went to the beach it was cold', 'We went to the beach. It was cold.'],
  ['a word that was heard wrongly', 'I eight an apple in the garden', 'I ate an apple in the garden.'],
  ['words that were cut wrongly', 'we saw a no the there boat', 'We saw another boat.'],
  [
    'something that is there twice',
    'after lunch we after lunch we all went home',
    'After lunch we all went home.',
  ],
  ['two or three words', 'eye scream', 'Ice cream'],
  ['Afrikaans', 'ons het gister lekker gebraai dit was koud', 'Ons het gister lekker gebraai. Dit was koud.'],
  ['a dash or a figure', 'at ten o clock we left', "At ten o'clock we left."],
])('tidying may change %s', (_, said, tidied) => expect(keepsWords(said, tidied)).toBe(true));

test.each([
  ['nothing at all', 'we went to the beach', ''],
  ['an answer', 'what is the capital of france I wonder', 'The capital of France is Paris.'],
  ['another language', 'we went to the beach and it was cold', 'We gingen naar het strand en het was koud.'],
  [
    'a sentence less',
    'we went to the beach it was cold then Anna told me about her new job and we went home',
    'We went to the beach. It was cold. We went home.',
  ],
  [
    'a sentence more',
    'we went to the beach it was cold',
    'We went to the beach. It was cold. I hope that you had a lovely day!',
  ],
  [
    'the last words less',
    'we went to the beach it was cold and then we had some coffee',
    'We went to the beach. It was cold.',
  ],
  ['a talk around it', 'we went to the beach', 'Sure, here is the corrected text: We went to the beach.'],
])('tidying may not give %s', (_, said, tidied) => expect(keepsWords(said, tidied)).toBe(false));

test('the tidy words take the place of the spoken ones, and nothing else changes', () => {
  const spoken = { before: 'Dear diary.', said: ' We went. it was' };
  expect(replaceSpoken('Dear diary. We went. it was\n\nMore', spoken, 'We went; it was.')).toEqual({
    text: 'Dear diary. We went; it was.\n\nMore',
    said: ' We went; it was.',
  });
  expect(replaceSpoken('Dear diary, We went. it was', spoken, 'We went.')).toBeNull();
});
test('in the middle of a sentence the tidy words get no capital', () => {
  expect(replaceSpoken('I saw the dog run', { before: 'I saw', said: ' the dog' }, 'The dog')?.text).toBe(
    'I saw the dog run',
  );
});
test('an entry is stored without the blank at its end, and is found all the same', () => {
  expect(replaceSpoken('We went', { before: '', said: 'We went ' }, 'We went.')?.text).toBe('We went.');
});

const model = (...answer: string[]) => {
  const asked: Parameters<ChatModel['answer']>[0][] = [];
  const m: ChatModel = {
    answer: async (request, onText) => {
      asked.push(request);
      for (const piece of answer) onText(piece);
    },
  };
  return { asked, m };
};
test('only the spoken words are sent', async () => {
  const { asked, m } = model('We went to ', 'the beach. ');
  expect(await tidyUp(m, ' we went to the beach', new AbortController().signal)).toBe(
    'We went to the beach.',
  );
  expect(asked[0]?.messages).toEqual([{ role: 'user', content: 'we went to the beach' }]);
});
test('an answer that loses words is refused', async () => {
  const { m } = model('We went.');
  await expect(
    tidyUp(m, 'we went to the beach and had coffee', new AbortController().signal),
  ).rejects.toThrow(ModelError);
});
test('stopping ends the wait', async () => {
  const stop = new AbortController();
  const m: ChatModel = {
    answer: ({ signal }) =>
      new Promise((_, no) => signal.addEventListener('abort', () => no(new DOMException('x', 'AbortError')))),
  };
  const waiting = tidyUp(m, 'we went to the beach', stop.signal);
  stop.abort();
  expect(await waiting).toBeNull();
});
test('it does not wait for ever', async () => {
  const m: ChatModel = {
    answer: ({ signal }) =>
      new Promise((_, no) => signal.addEventListener('abort', () => no(new DOMException('x', 'AbortError')))),
  };
  await expect(tidyUp(m, 'we went to the beach', new AbortController().signal, 10)).rejects.toThrow(
    /too long/,
  );
});
