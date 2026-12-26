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
