import { expect, test } from 'vitest';
import { Dictator, type Hearer, type Recogniser } from '../../src/app/dictator';

class FakeRecogniser {
  on: Record<string, (e: never) => void> = {};
  calls: string[] = [];
  fail = false;
  addListener(name: string, fn: (e: never) => void) {
    this.on[name] = fn;
  }
  async start({ language }: { language: string }) {
    if (this.fail) throw new Error('no');
    this.calls.push(`start ${language}`);
  }
  async stop() {
    this.calls.push('stop');
  }
  emit(name: string, e: unknown) {
    this.on[name]?.(e as never);
  }
}
const hearer = () => {
  const heard: string[] = [];
  const h: Hearer = {
    words: (t) => void heard.push(t),
    state: (s) => void heard.push(`listening:${s.listening}`),
    problem: (c) => void heard.push(c),
  };
  return { heard, h };
};
const make = () => {
  const phone = new FakeRecogniser();
  return { phone, dictator: new Dictator(phone as unknown as Recogniser) };
};
const options = { language: 'nl-NL', choices: [] };

test('words that come in after leaving a field go nowhere', async () => {
  const { phone, dictator } = make();
  const { heard, h } = hearer();
  await dictator.start(h, options);
  phone.emit('state', { listening: true, online: false, ready: true });
  phone.emit('words', { text: 'one', final: true });
  dictator.leave();
  phone.emit('words', { text: 'two', final: true });
  expect(heard).toEqual(['listening:true', 'one']);
  expect(phone.calls).toEqual(['start nl-NL', 'stop']);
});
test('leaving without having listened does not bother the phone', () => {
  const { phone, dictator } = make();
  dictator.leave();
  expect(phone.calls).toEqual([]);
});
test('a phone that cannot start says so', async () => {
  const { phone, dictator } = make();
  const { heard, h } = hearer();
  phone.fail = true;
  await dictator.start(h, options);
  expect(heard).toEqual(['FAILED']);
});

test('leaving before the phone started listening still stops it', async () => {
  const { phone, dictator } = make();
  const { heard, h } = hearer();
  await dictator.start(h, options);
  dictator.leave();
  expect(phone.calls).toEqual(['start nl-NL', 'stop']);
  phone.emit('state', { listening: true, online: true, ready: true }); // it had already begun, or was waiting for permission
  expect(phone.calls).toEqual(['start nl-NL', 'stop', 'stop']);
  expect(dictator.state.listening).toBe(false);
  expect(heard).toEqual([]);
});
