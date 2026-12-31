import { expect, test } from 'vitest';
import { SpokenField } from '../../src/app/spokenField';

/** A text field as the browser has it. */
const field = (value = '', at = value.length) => ({ value, selectionStart: at, selectionEnd: at });

test('words appear while speaking and are replaced as they become clearer', () => {
  const f = field('Dear diary.');
  const s = new SpokenField(f);
  s.interim('to day');
  expect(f.value).toBe('Dear diary. To day');
  s.interim('today I');
  expect(f.value).toBe('Dear diary. Today I');
  s.final('today I ran.');
  expect(f.value).toBe('Dear diary. Today I ran.');
  s.final('it rained');
  expect(f.value).toBe('Dear diary. Today I ran. It rained');
  expect(f.selectionStart).toBe(f.value.length);
});

test('speaking goes in at the cursor and replaces a selection', () => {
  const f = { value: 'I saw the old dog', selectionStart: 6, selectionEnd: 13 };
  new SpokenField(f).final('a big');
  expect(f.value).toBe('I saw a big dog');
});

test('typing while speaking is left alone; speech goes on at the cursor', () => {
  const f = field('');
  const s = new SpokenField(f);
  s.interim('hello');
  f.value = 'Hello, friend.';
  f.selectionStart = f.selectionEnd = f.value.length;
  s.final('how are you');
  expect(f.value).toBe('Hello, friend. How are you');
});

test('stopping keeps the words that were heard so far', () => {
  const f = field('');
  const s = new SpokenField(f);
  s.interim('half a sen');
  s.final('');
  expect(f.value).toBe('Half a sen');
});

test('text that a sync adds at the end does not disturb the phrase that is being spoken', () => {
  const f = field('');
  const s = new SpokenField(f);
  s.interim('hello wor');
  f.value += '\n\nElsewhere';
  s.final('hello world');
  expect(f.value).toBe('Hello world\n\nElsewhere');
});

/** Says each text after so many ms, as the phone sends what it heard. */
const hear = (steps: [wait: number, words: string, final?: 'final'][], f = field('')) => {
  let now = 0;
  const s = new SpokenField(f, () => now);
  for (const [wait, words, final] of steps) {
    now += wait;
    if (final) s.final(words);
    else s.interim(words);
  }
  return f.value;
};

test('when the phone starts over after a pause, everything that was said stays', () => {
  const said = 'This morning I walked to the beach. It was cold.';
  expect(
    hear([
      [0, 'this morning I walked'],
      [300, said],
      [2500, 'then'],
      [300, 'then we had'],
      [300, 'then we had coffee'],
      [2500, 'after'],
      [300, 'after that it rained'],
      [1500, 'after that it rained.', 'final'],
      [2000, 'the end', 'final'],
    ]),
  ).toBe(`${said} Then we had coffee after that it rained. The end`);
});

test('starting over without a pause keeps the words too', () => {
  expect(
    hear([
      [0, 'we went to the market and bought bread'],
      [100, 'then'],
      [100, 'then home'],
    ]),
  ).toBe('We went to the market and bought bread then home');
});

test.each([
  ['the same first word', ['I', 'I ate', 'I ate bread'], 'I went to the shop. I ate bread'],
  ['nearly the same words', ['I went to the', 'I went to the gym'], 'I went to the shop. I went to the gym'],
])('a new sentence with %s does not replace the one before', (_, next, expected) => {
  expect(
    hear([[0, 'I went to the shop.'], ...next.map((w, i): [number, string] => [i ? 200 : 2000, w])]),
  ).toBe(expected);
});

test('a short sentence before a pause stays', () => {
  expect(
    hear([
      [0, 'good day'],
      [3000, 'it was raining'],
    ]),
  ).toBe('Good day it was raining');
});

test('a last result that repeats only the end is not there twice', () => {
  expect(
    hear([
      [0, 'we walked to the beach it was cold'],
      [1500, 'It was cold.', 'final'],
    ]),
  ).toBe('We walked to the beach it was cold');
});

test('two sentences that are nearly the same both stay', () => {
  const [bread, milk] = ['I went to the shop and bought bread', 'I went to the shop and bought milk'];
  const words = milk.split(' ');
  expect(
    hear([
      [0, bread],
      ...words.map((_, i): [number, string] => [i ? 200 : 2000, words.slice(0, i + 1).join(' ')]),
      [1500, milk, 'final'],
    ]),
  ).toBe(`${bread} ${milk}`);
  expect(
    hear([
      [0, bread],
      [3000, `${milk} today`],
    ]),
  ).toBe(`${bread} ${milk} today`);
});

test('one short word before a longer sentence stays', () => {
  expect(
    hear([
      [0, 'yes'],
      [2000, 'it'],
      [200, 'it rained all day long'],
      [1500, 'it rained all day long', 'final'],
    ]),
  ).toBe('Yes it rained all day long');
});

test('a sentence that is said again after a pause is there again', () => {
  expect(
    hear([
      [0, 'it rained'],
      [2000, 'it'],
      [200, 'it rained'],
      [200, 'it rained all day'],
      [1500, 'it rained all day', 'final'],
    ]),
  ).toBe('It rained it rained all day');
});

test('a word that the next one happens to begin with stays', () => {
  expect(
    hear([
      [0, 'we'],
      [2000, 'went'],
      [200, 'went home'],
      [1500, 'went home', 'final'],
    ]),
  ).toBe('We went home');
});

test('going on after a pause in one phrase does not write it twice', () => {
  expect(
    hear([
      [0, 'we walked to the beech'],
      [3000, 'We walked to the beach, with'],
      [3000, 'We walked to the beach, with the dog.'],
    ]),
  ).toBe('We walked to the beach, with the dog.');
});

test('a last result with everything in it, or with only the last part, gives the same text', () => {
  const start: [number, string][] = [
    [0, 'we walked to the beach'],
    [2500, 'it'],
    [200, 'it was cold'],
  ];
  const expected = 'We walked to the beach it was cold';
  expect(hear([...start, [1500, 'it was cold', 'final']])).toBe(expected);
  expect(hear([...start, [1500, 'we walked to the beach it was cold', 'final']])).toBe(expected);
  expect(hear([...start, [1500, '', 'final']])).toBe(expected);
});

test('a guess that shrinks for a moment and comes back is not there twice', () => {
  expect(
    hear([
      [0, 'today I walked to the beach'],
      [200, 'today'],
      [200, 'today I walked'],
      [200, 'today I walked to the beach with'],
    ]),
  ).toBe('Today I walked to the beach with');
});

test.each([
  [
    'other first words',
    [
      [0, 'eight'],
      [200, 'I ate bread'],
    ],
    'I ate bread',
  ],
  [
    'other words at the end',
    [
      [0, 'wreck a nice beach'],
      [1800, 'recognise speech', 'final'],
    ],
    'Recognise speech',
  ],
  [
    'numbers after a pause',
    [
      [0, 'twenty five people came'],
      [1500, '25 people came.'],
    ],
    '25 people came.',
  ],
  [
    'one word less at the end',
    [
      [0, 'we went home and'],
      [1500, 'We went home.', 'final'],
    ],
    'We went home.',
  ],
  [
    'capitals and points',
    [
      [0, 'it rained we stayed in'],
      [1500, 'It rained. We stayed in.', 'final'],
    ],
    'It rained. We stayed in.',
  ],
] as [string, [number, string, 'final'?][], string][])(
  'a better guess still replaces the old one: %s',
  (_, steps, expected) => expect(hear(steps)).toBe(expected),
);

test('starting over in the middle of a text stays at the cursor, and keeps what a sync adds', () => {
  const f = { value: 'Before. After', selectionStart: 7, selectionEnd: 7 };
  let now = 0;
  const s = new SpokenField(f, () => now);
  s.interim('we walked to the beach');
  now = 3000;
  s.interim('then home');
  f.value += '\n\nElsewhere';
  s.interim('then home again');
  expect(f.value).toBe('Before. We walked to the beach then home again After\n\nElsewhere');
  expect(f.value.slice(0, f.selectionStart)).toBe('Before. We walked to the beach then home again');
});

test('typing after the phone started over leaves everything alone', () => {
  const f = field('');
  let now = 0;
  const s = new SpokenField(f, () => now);
  s.interim('we walked to the beach');
  now = 3000;
  s.interim('then home');
  f.value += '!';
  f.selectionStart = f.selectionEnd = f.value.length;
  s.final('we slept');
  expect(f.value).toBe('We walked to the beach then home! We slept');
});

test('whatever is said, with pauses in between, is there once', () => {
  const sentences = [
    'I went to the shop and bought bread',
    'I went to the shop and bought milk',
    'then we had coffee with Anna',
    'today was a good day',
    'yes',
    'so we stayed in',
    'it rained all day long',
    'I do not know what to do about it',
    'maybe tomorrow',
  ];
  let seed = 1;
  const upTo = (n: number) => {
    seed = (seed * 1103515245 + 12345) % 2147483648;
    return Math.floor((seed / 2147483648) * n);
  };
  for (let run = 0; run < 300; run++) {
    const left = [...sentences];
    const said = Array.from({ length: 2 + upTo(4) }, () => left.splice(upTo(left.length), 1)[0] as string);
    for (const startsOver of [true, false]) {
      const steps: [number, string, 'final'?][] = [];
      said.forEach((sentence, i) => {
        const earlier = startsOver ? [] : said.slice(0, i);
        sentence.split(' ').forEach((_, w, all) => {
          steps.push([w ? 250 : 1500 + upTo(3000), [...earlier, ...all.slice(0, w + 1)].join(' ')]);
        });
      });
      const last = steps.at(-1)?.[1] as string;
      const expected = said.join(' ');
      const text = hear([...steps, [1500, last, 'final']]);
      expect(text, `run ${run}, starts over: ${startsOver}`).toBe(
        expected[0]?.toUpperCase() + expected.slice(1),
      );
    }
  }
});
