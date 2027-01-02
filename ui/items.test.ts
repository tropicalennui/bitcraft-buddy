import assert from 'node:assert/strict';
import { test } from 'node:test';
import { finding, growing, making, planting, readying } from './items.ts';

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

const crop = [{ name: 'Test Seeds', quantity: 40 }, { name: 'Test Fertilizer', quantity: 1200, how: 'fertilise' as const }, { name: 'Test Bucket', quantity: 8, how: 'water' as const }];

test('a Plant says how many patches, then what to do in order', () => {
  const ground = { station: 'Fertile Ground', uses: crop };
  assert.equal(planting({ count: 8, rounds: 1, planted: false }, ground), 'on Fertile Ground, 8 patches: 40 Test Seeds, fertilise with 1,200 Test Fertilizer, then water with 8 Test Buckets');
  assert.match(planting({ count: 10, rounds: 5, planted: false }, ground), /^on Fertile Ground, 10 patches in about 5 rounds: 40/);
});

test("a patch in the ground only says what's left to do", () => {
  const rest = (...uses: typeof crop) => planting({ count: uses.length, rounds: 1, planted: true }, { station: null, uses });
  assert.equal(rest({ ...crop[2], quantity: 1 }), '1 patch already planted: water with 1 Test Bucket');
  assert.equal(rest(...crop.slice(1)), '2 patches already planted: fertilise with 1,200 Test Fertilizer, then water with 8 Test Buckets');
  const patches = (count: number) => ({ count, rounds: 1, planted: true });
  assert.deepEqual([growing({ kind: 'wait', patches: patches(2) }), growing({ kind: 'collect', patches: patches(1) }), growing({ kind: 'wait', patches: null })], ['2 patches growing', '1 patch', null]);
});

test('seeds say which plant to look for, and how many of them', () => {
  const from = (place: string, each: number | null, quantity: number, sure = true) => finding({ place, each, sure }, quantity);
  assert.deepEqual([from('Wild Bulb Plant', 5, 40), from('Wild Bulb Plant', 5, 3), from('Wild Grains', 5, 40), from('Bush', 11, 40, false), from('Berry Bush', null, 3)],
    ['from 8 Wild Bulb Plants', 'from 1 Wild Bulb Plant', 'from 8 Wild Grains', 'from about 4 Bushes', 'a rare find from Berry Bushes']);
});
