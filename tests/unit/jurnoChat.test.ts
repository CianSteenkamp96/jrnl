import { beforeEach, expect, test } from 'vitest';
import type { JurnoChat } from '../../src/app/jurnoChat';
import { JurnoChats } from '../../src/app/jurnoChats';
import { type ChatModel, ModelError } from '../../src/app/ports';
import * as j from '../../src/domain/journal';
import type { About } from '../../src/domain/jurno';
import { FakeClock, MemoryStorage } from './fakes';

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
let chats: JurnoChats;
let storage: MemoryStorage;
let clock: FakeClock;
let grown: number;
let changed: number;

const ALL: About = { chapterId: null, folderId: null, when: 'any', from: '2026-12-26', to: '2026-12-26' };
const open = () => JurnoChats.open(storage, { model, journal: () => doc, today: () => '2026-12-26', clock });
beforeEach(async () => {
  doc = j.addChapter(j.emptyJournal(), { id: 'a', title: 'Garden', color: 'green' }, 1);
  doc = j.writeEntry(doc, 'a', '2026-12-10', 'Planted garlic.', 2);
  model = new FakeModel();
  storage = new MemoryStorage();
  clock = new FakeClock();
  grown = changed = 0;
  chats = await open();
  chats.changed = () => changed++;
  chat = chats.start({ ...ALL });
  chat.grew = () => grown++;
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
  expect([grown, changed]).toEqual([2, 2]);
});

test('the model gets the entries in reach and the conversation so far', async () => {
  const first = chat.ask('One');
  model.onText('Garlic [#1].');
  model.finish();
  await first;
  doc = j.writeEntry(doc, 'a', '2026-12-09', 'Bought garlic.', 3);
  chat.about.chapterId = 'a';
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
  chat.about = { ...ALL, when: 'dates', from: '2020-01-01', to: '2020-01-01' };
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

// ---------- keeping them

const answered = async (c: JurnoChat, question: string, answer: string) => {
  const asked = c.ask(question);
  model.onText(answer);
  model.finish();
  await asked;
  clock.tick(1000);
};

test('chats are still there after the app was closed, the newest question first', async () => {
  await answered(chat, 'One', 'Garlic [#1].');
  const other = chats.start({ ...ALL, chapterId: 'a', when: 'week' });
  other.about.when = 'month';
  await answered(other, 'Two', 'Nothing.');
  await answered(chat, 'Three', 'Yes.');
  chats.start({ ...ALL }); // nothing was asked in it
  const later = (await open()).list;
  expect(later.map((c) => c.title)).toEqual(['One', 'Two']);
  expect(later.map((c) => c.messages)).toEqual([chat.messages, other.messages]);
  expect(later[1]?.about).toMatchObject({ chapterId: 'a', when: 'month' });
  expect(later[0]?.id).toBe(chat.id);

  // and the conversation goes on where it was
  void later[0]?.ask('Four');
  expect(model.requests.at(-1)?.messages).toHaveLength(5);
  expect(model.requests.at(-1)?.messages[1]?.content).toBe('Garlic (Garden, 2026-12-10).');
});
test('a chat keeps the entries that it names, not a second copy of the journal', async () => {
  doc = j.writeEntry(doc, 'a', '2026-12-11', 'It rained.', 3);
  await answered(chat, 'One', 'Rain [#2].');
  expect(chat.messages[1]?.sources).toEqual([{ n: 2, chapterId: 'a', title: 'Garden', date: '2026-12-11' }]);
  expect(storage.data.get('jurno-chats')).not.toMatch(/garlic|It rained/);
});
test('a question survives when the app is closed before the answer is there', async () => {
  await answered(chat, 'One', 'Yes.');
  void chat.ask('Two');
  model.onText('Half an ans');
  const [later] = (await open()).list;
  expect(later?.messages).toHaveLength(2);
  expect([later?.unanswered, later?.busy]).toEqual(['Two', false]);
  expect(later?.problem?.text).toMatch(/closed before/);
});
test('two chats can wait for an answer at the same time', async () => {
  const first = chat.ask('One');
  const { onText, finish } = model;
  const other = chats.start({ ...ALL });
  void other.ask('Two');
  onText('Yes.');
  finish();
  await first;
  expect([chat.busy, chat.messages[1]?.text]).toEqual([false, 'Yes.']);
  expect([other.busy, other.messages[1]?.text]).toEqual([true, '']);
});
test('a chat can get a title of its own, and goes back to the first question without one', async () => {
  await answered(chat, 'One', 'Yes.');
  await answered(chats.start({ ...ALL }), 'Two', 'No.');
  const titles = async () => (await open()).list.map((c) => c.title);
  changed = 0;
  chat.rename('  Garlic, and\nwhen  ');
  expect(chat.title).toBe('Garlic, and when');
  expect(changed).toBe(1);
  expect(await titles()).toEqual(['Two', 'Garlic, and when']); // in the same place
  await answered(chat, 'Three', 'Yes.');
  expect(await titles()).toEqual(['Garlic, and when', 'Two']);
  expect(model.requests.at(-1)?.messages[0]?.content).toBe('One');
  chat.rename('  ');
  expect(await titles()).toEqual(['One', 'Two']);
});
test('chats from before they could get a title are still there', async () => {
  await answered(chat, 'One', 'Yes.');
  const saved = await storage.get<Record<string, unknown>[]>('jurno-chats');
  await storage.set(
    'jurno-chats',
    saved?.map(({ name: _, ...old }) => old),
  );
  const [old] = (await open()).list;
  expect([old?.title, old?.name]).toEqual(['One', null]);
});
test('a deleted chat stays away, also when its answer still comes, until it is put back', async () => {
  await answered(chat, 'One', 'Yes.');
  const asked = chat.ask('Two');
  chats.remove(chat);
  await asked;
  expect(chats.list).toEqual([]);
  expect((await open()).list).toEqual([]);
  chats.putBack(chat);
  expect((await open()).list.map((c) => [c.messages.length, c.unanswered])).toEqual([[2, 'Two']]);
});
test('a chat knows all chapters that it read something of', async () => {
  doc = j.addChapter(doc, { id: 'b', title: 'Work', color: 'blue' }, 3);
  doc = j.writeEntry(doc, 'b', '2026-12-11', 'Long day.', 4);
  doc = j.addChapter(doc, { id: 'c', title: 'Empty', color: 'red' }, 5);
  chat.about.chapterId = 'a';
  await answered(chat, 'One', 'Yes.');
  expect(chat.read).toEqual(['a']);
  chat.about.chapterId = null;
  void chat.ask('Two');
  expect(chat.read).toEqual(['a', 'b']);
  const later = await open(); // known before the answer is there
  expect(['a', 'b', 'c'].map(later.readIn)).toEqual([true, true, false]);
});
test('connecting again takes away only that problem', async () => {
  const other = chats.start({ ...ALL });
  for (const [c, problem] of [
    [chat, 'signin'],
    [other, 'limit'],
  ] as const) {
    const asked = c.ask('One');
    model.fail(new ModelError(problem, 'x'));
    await asked;
  }
  chats.connected();
  expect([chat.problem, chat.unanswered]).toEqual([null, 'One']);
  expect(other.problem?.kind).toBe('limit');
});
