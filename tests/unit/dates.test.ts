import { expect, test } from 'vitest';
import { isDate, longDate, shortDate, toDate } from '../../src/domain/dates';

test('the date is the one on the wall, not the one in Greenwich', () => {
  expect(toDate(new Date(2026, 11, 26, 0, 5))).toBe('2026-12-26');
  expect(toDate(new Date(2026, 0, 3, 23, 59))).toBe('2026-01-03');
});

test.each([
  ['2024-02-29', true],
  ['2026-02-29', false],
  ['2026-13-01', false],
  ['2026-1-1', false],
  ['', false],
])('%s is a real date: %s', (text, real) => expect(isDate(text)).toBe(real));

test('dates read naturally', () => {
  expect(longDate('2026-12-26', '2026-12-26')).toBe('Today, 26 December');
  expect(longDate('2026-12-20', '2026-12-26')).toBe('Sunday, 20 December 2026');
  expect(shortDate('2026-12-26', '2026-12-26')).toBe('Today');
  expect(shortDate('2026-12-20', '2026-12-26')).toBe('20 Dec');
  expect(shortDate('2025-01-12', '2026-12-26')).toBe('12 Jan 2025');
});
