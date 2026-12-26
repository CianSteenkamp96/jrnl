import 'fake-indexeddb/auto';
import { expect, test } from 'vitest';
import { openStorage } from '../../src/platform/idbStorage';

test('values survive closing and opening again', async () => {
  const one = await openStorage('t');
  expect(await one.get('x')).toBeUndefined();
  await one.set('x', { a: [1, 'é'] });
  expect(await (await openStorage('t')).get('x')).toEqual({ a: [1, 'é'] });
});
