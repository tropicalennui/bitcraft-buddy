import test from 'node:test';
import assert from 'node:assert/strict';
import { levelOf } from './levels.ts';

test('points give the same level as in the game', () => {
  assert.deepEqual([0, 519, 520, 1099, 1100].map(levelOf), [1, 1, 2, 2, 3]);
  assert.deepEqual([10_000, 100_000, 1_000_000, 1e12].map(levelOf), [11, 29, 50, 125]);
});
