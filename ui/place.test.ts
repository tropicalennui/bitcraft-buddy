import test from 'node:test';
import assert from 'node:assert/strict';
import { closest, whereTo } from './place.ts';

test('the keyboard goes to the closest button before the one that went away, or the first one left', () => {
  assert.equal(closest(['a', 'b', 'd'], new Set(['a', 'b'])), 'b');
  assert.equal(closest(['a', 'd'], new Set(['a', 'b'])), 'a', 'when that one went away too');
  assert.equal(closest(['c', 'd'], new Set(['a'])), 'c');
  assert.equal(closest([], new Set(['a'])), undefined);
});

test('the same button somewhere else comes before the closest one', () => {
  assert.equal(whereTo({ keys: true, typing: false, same: true }), 'same');
  assert.equal(whereTo({ keys: true, typing: false, same: false }), 'closest');
});

test('typing never ends up on a button, or in a different box', () => {
  assert.equal(whereTo({ keys: true, typing: true, same: false }), 'beside');
  assert.equal(whereTo({ keys: true, typing: true, same: true }), 'same');
});

test('nothing moves for someone using a mouse', () => {
  for (const typing of [true, false]) for (const same of [true, false]) assert.equal(whereTo({ keys: false, typing, same }), 'nowhere');
});
