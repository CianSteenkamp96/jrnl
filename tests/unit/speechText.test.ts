import { expect, test } from 'vitest';
import { joinSpeech } from '../../src/domain/speechText';

test.each([
  ['', 'hello there', '', 'Hello there'],
  ['Hello', 'there', '', ' there'],
  ['Hello ', 'there', '', 'there'],
  ['Done.', 'next one', '', ' Next one'],
  ['Done.\n\n', 'next one', '', 'Next one'],
  ['I saw', 'the dog', 'run', ' the dog '],
  ['I saw', 'the dog', ', run', ' the dog'],
  ['I saw', ', and then', '', ', and then'],
  ['(', 'maybe', ')', 'maybe'],
  ['Wat?', '’n mens', '', ' ’n Mens'],
  ['x', '   ', '', ''],
])('after %j, saying %j before %j inserts %j', (before, said, after, expected) =>
  expect(joinSpeech(before, said, after)).toBe(expected),
);
