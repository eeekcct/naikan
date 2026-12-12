import { expect, test } from 'bun:test';
import { decode } from './wire';

const expected = { account: 11, repo: 21, generation: 1, ticket: 2 };

test('accepts only exact scoped inert read and explicit missing', () => {
  expect(decode([3, 11, 21, 1, 2, 73], expected)).toEqual({ status: 3, account: 11, repo: 21, generation: 1, ticket: 2, value: 73 });
  expect(decode([5, 11, 21, 1, 2, 0], expected)?.status).toBe(5);
  for (const bad of [null, true, '73', [3, 11, 21, 1, 2, 73, 0], [3, 11, 21, 1, 2],
    [3, '11', 21, 1, 2, 73], [3, 12, 21, 1, 2, 73], [3, 11, 22, 1, 2, 73],
    [3, 11, 21, 2, 2, 73], [3, 11, 21, 1, 3, 73], [3, 11, 21, 1, 2, 74],
    [3, 11, 21, 1, 2, Infinity], [5, 11, 21, 1, 2, 73], [0, 0, 0, 0, 0, 0],
    [4, 11, 21, 1, 2, 1], [3, 11, 21, 1.5, 2, 73], [3,11,21,1,2,73.5]]) {
    expect(decode(bad, expected)).toBeNull();
  }
});
