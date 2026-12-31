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
  // After every pause the phone begins with a capital, also in the middle of a sentence.
  ['It was cold,', 'But we went', '', ' but we went'],
  ['We like', 'Swimming in the sea.', '', ' swimming in the sea.'],
  ['And then', "I'm going", '', " I'm going"],
  ['And then', 'I went', '', ' I went'],
  ['We meet', 'Monday morning', '', ' Monday morning'],
  ['It is called', 'JRNL', '', ' JRNL'],
  ['I saw Anna there and', 'Anna waved', '', ' Anna waved'],
  ['Hello\n', 'There', '', 'There'],
])('after %j, saying %j before %j inserts %j', (before, said, after, expected) =>
  expect(joinSpeech(before, said, after)).toBe(expected),
);
