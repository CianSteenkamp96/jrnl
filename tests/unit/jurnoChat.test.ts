import { beforeEach, expect, test } from 'vitest';
import { JurnoChat } from '../../src/app/jurnoChat';
import { type ChatModel, ModelError } from '../../src/app/ports';
import * as j from '../../src/domain/journal';
import { EVERYTHING } from '../../src/domain/jurno';

type Request = Parameters<ChatModel['answer']>[0];
class FakeModel implements ChatModel {
  requests: Request[] = [];
  onText: (text: string) => void = () => {};
  finish: () => void = () => {};
  fail: (e: Error) => void = () => {};
  answer(request: Request, onText: (text: string) => void) {
    this.requests.push(request);
    this.onText = onText;
    return new Promise<void>((resolve, reject) => {
      this.finish = resolve;
      this.fail = reject;
      request.signal.addEventListener('abort', () => reject(new DOMException('', 'AbortError')));
    });
  }
}
let doc: j.Journal;
let model: FakeModel;
let chat: JurnoChat;
let drawn: number;
beforeEach(() => {
  doc = j.addChapter(j.emptyJournal(), { id: 'a', title: 'Garden', color: 'green' }, 1);
  doc = j.writeEntry(doc, 'a', '2026-12-10', 'Planted garlic.', 2);
  model = new FakeModel();
  drawn = 0;
  chat = new JurnoChat(
    model,
    () => doc,
    () => '2026-12-26',
  );
  chat.changed = () => drawn++;
});
const texts = () => chat.messages.map((m) => [m.from, m.text]);

test('an answer grows while it comes in', async () => {
  const asked = chat.ask('  What did I plant? ');
  expect(chat.busy).toBe(true);
  model.onText('Garlic ');
  model.onText('[#1].');
  expect(texts()).toEqual([
    ['me', 'What did I plant?'],
    ['jurno', 'Garlic [#1].'],
  ]);
  model.finish();
  await asked;
  expect(chat.busy).toBe(false);
  expect(chat.unanswered).toBeNull();
  expect(chat.messages[1]?.sources[0]?.date).toBe('2026-12-10');
  expect(drawn).toBeGreaterThanOrEqual(4);
});

test('the model gets the entries in reach and the conversation so far', async () => {
  const first = chat.ask('One');
  model.onText('Garlic [#1].');
  model.finish();
  await first;
  doc = j.writeEntry(doc, 'a', '2026-12-09', 'Bought garlic.', 3);
  chat.scope = { ...EVERYTHING, chapterId: 'a' };
  void chat.ask('Two');
  expect(model.requests[1]?.instructions).toContain('Bought garlic.');
  expect(model.requests[1]?.messages).toEqual([
    { role: 'user', content: 'One' },
    { role: 'assistant', content: 'Garlic (Garden, 2026-12-10).' },
    { role: 'user', content: 'Two' },
  ]);
});

test('a question that got no answer is set apart, with the reason', async () => {
  const asked = chat.ask('Hello');
  model.fail(new ModelError('limit', 'Your plan has no room left.'));
  await asked;
  expect(chat.unanswered).toBe('Hello');
  expect(chat.messages).toEqual([]);
  expect(chat.problem).toEqual({ kind: 'limit', text: 'Your plan has no room left.' });
  void chat.ask('Again');
  expect(chat.problem).toBeNull();
  expect(chat.unanswered).toBeNull();
});
test('half an answer is kept when it breaks off', async () => {
  const asked = chat.ask('Hello');
  model.onText('You wro');
  model.fail(new Error('odd'));
  await asked;
  expect(chat.unanswered).toBeNull();
  expect(texts()[1]).toEqual(['jurno', 'You wro']);
  expect(chat.problem?.kind).toBe('failed');
});
test('stopping keeps what was said and is not a problem', async () => {
  const asked = chat.ask('Hello');
  model.onText('You');
  chat.stop();
  await asked;
  expect(chat.problem).toBeNull();
  expect(chat.busy).toBe(false);
});

test('nothing is sent when there is nothing to read or to ask', async () => {
  await chat.ask('  ');
  expect(chat.unanswered).toBeNull();
  chat.scope = { ...EVERYTHING, to: '2020-01-01' };
  await chat.ask('Hello');
  expect(chat.unanswered).toBe('Hello');
  expect(chat.problem?.text).toMatch(/nothing written/i);
  expect(model.requests).toEqual([]);
});
test('one question at a time', async () => {
  void chat.ask('One');
  await chat.ask('Two');
  expect(model.requests).toHaveLength(1);
});
test('starting over forgets the conversation, also when an answer is still coming in', async () => {
  const asked = chat.ask('One');
  model.onText('You');
  chat.clear();
  await asked;
  expect(chat.messages).toEqual([]);
  expect(chat.busy).toBe(false);
});

test('a conversation in which a chapter was read goes when that chapter closes', async () => {
  const asked = chat.ask('One');
  model.onText('Garlic [#1].');
  model.finish();
  await asked;
  chat.forget(['other']);
  expect(chat.messages).toHaveLength(2);
  chat.forget(['a']);
  expect(chat.messages).toEqual([]);
});
test('it goes too when the answer is still coming in, and nothing comes after', async () => {
  const asked = chat.ask('One');
  model.onText('Garlic');
  chat.forget(['a']);
  model.onText(' and more');
  await asked;
  expect([chat.messages, chat.unanswered, chat.busy]).toEqual([[], null, false]);
});
test('a question that got no answer goes when it was about a chapter that closes', async () => {
  chat.scope = { ...EVERYTHING, chapterId: 'a' };
  const asked = chat.ask('Why was I sad?');
  model.fail(new ModelError('offline', 'x'));
  await asked;
  expect(chat.unanswered).toBe('Why was I sad?');
  chat.forget(['a']);
  expect(chat.unanswered).toBeNull();
});
