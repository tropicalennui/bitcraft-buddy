import test from 'node:test';
import assert from 'node:assert/strict';
import { fields, isExact, isWhole, list } from './unchecked.ts';

test('anything can be looked into without failing', () => {
  for (const x of [null, undefined, 5, 'text', true]) {
    assert.deepEqual(fields(x), {});
    assert.deepEqual(list(x), []);
  }
  assert.deepEqual(fields({ id: 1 }), { id: 1 });
  assert.deepEqual(list([1, 2]), [1, 2]);
  assert.deepEqual(list({ 0: 1 }), []);
});

test('only real numbers count as numbers', () => {
  for (const x of ['1', null, undefined, NaN, Infinity, 1.5, [1]]) assert.ok(!isWhole(x) && !isExact(x), String(x));
  assert.ok(isWhole(-3) && isExact(-3));
  assert.ok(isWhole(2 ** 60) && !isExact(2 ** 60));
});
