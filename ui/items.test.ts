import assert from 'node:assert/strict';
import { test } from 'node:test';
import { making, readying } from './items.ts';

const uses = [{ name: 'Test Clay', quantity: 1200 }, { name: 'Test Sand', quantity: 10 }];

test('a Make says where, then what it uses, with each amount kept beside its name', () => {
  assert.equal(making({ station: 'Kiln', uses }), 'at a Kiln, using Test Clay\u00a0×1,200, Test Sand\u00a0×10');
  assert.equal(making({ station: 'Anvil', uses: uses.slice(1) }), 'at an Anvil, using Test Sand\u00a0×10');
});

test('a Make without a station only says what it uses', () => {
  assert.equal(making({ station: null, uses: uses.slice(1) }), 'using Test Sand\u00a0×10');
});

test('steps with no ingredients say nothing about them', () => {
  assert.equal(making({ station: null, uses: [] }), '');
});

test('gathering says what to do to each place first', () => {
  assert.equal(readying({ how: 'bait', place: 'school', uses: [{ name: 'Basic Bait', quantity: 10 }] }), 'bait each school with 10 Basic Bait');
});
