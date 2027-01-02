import test from 'node:test';
import assert from 'node:assert/strict';
import type { Craft, Planted, Snapshot } from '../shared/model.ts';
import { holdHarvests, holdLate, HOLD_MS, plantedThen } from './late.ts';
import { EVERY_MS } from './poller.ts';

const craft = (id: string, more: Partial<Craft> = {}): Craft => ({ id, recipe: 1, count: 2, place: 'Kiln', passive: true, finished: true, done: 1, gives: [], ...more });
const set = (at: number, bricks: number, crafts: Craft[], id = '1'): Snapshot => ({
  player: { id, name: 'Mosswick', region: 4, online: true, lastActive: null }, at, crafts, wallet: [], toolbelt: [], gone: [],
  places: [{ id: '2', group: 'you', name: 'Pockets', region: 4, items: bricks ? [{ type: 'Item', id: 5, name: 'Rough Brick', quantity: bricks }] : [] }],
});
const hold = (last: Snapshot | null, fresh: Snapshot) => holdLate(last, fresh, () => [['Item:5', 2]]);
const ids = (s: Snapshot) => s.crafts.map((c) => c.id);

test('a collected craft stays until what it made arrives', () => {
  const waiting = hold(set(0, 1, [craft('a')]), set(5000, 1, []));
  assert.deepEqual(ids(waiting), ['a']);
  const still = hold(waiting, set(10_000, 1, []));
  assert.deepEqual(ids(still), ['a']);
  assert.deepEqual(ids(hold(still, set(15_000, 3, []))), []);
  assert.deepEqual(ids(hold(set(0, 1, [craft('a')]), set(5000, 3, []))), [], 'both at once');
});

test('it still works across a normal wait between refreshes', () => {
  const slow = EVERY_MS + 10_000; // the relay can take a while to answer
  assert.deepEqual(ids(hold(set(0, 1, [craft('a')]), set(slow, 1, []))), ['a']);
});

test('one arrival only accounts for one craft', () => {
  assert.deepEqual(ids(hold(set(0, 0, [craft('a'), craft('b')]), set(5000, 2, []))), ['b']);
});

test("it isn't kept for long, or after a gap, or for someone else", () => {
  const waiting = hold(set(0, 0, [craft('a')]), set(5000, 0, []));
  assert.deepEqual(ids(hold(waiting, set(5000 + HOLD_MS, 0, []))), []);
  assert.deepEqual(ids(hold(set(0, 0, [craft('a')]), set(3_600_000, 0, []))), []);
  assert.deepEqual(ids(hold(set(0, 0, [craft('a')]), set(5000, 0, [], '9'))), []);
  assert.deepEqual(ids(hold(null, set(5000, 0, []))), []);
});

test("if what it made arrives first, there's nothing left to wait for", () => {
  const first = hold(set(0, 0, [craft('a')]), set(5000, 2, [craft('a')]));
  assert.deepEqual(ids(hold(first, set(10_000, 2, []))), []);
});

const patch = (id: string, what = 52): Planted => ({ id, what, until: null });
const reap = (last: Snapshot | null, fresh: Snapshot, now: Planted[] = []) => holdHarvests(last, fresh, now, (p) => (p.what === 52 ? [['Item:5', 10]] : [])).map((p) => p.id);
const field = (at: number, bricks: number, ...planted: Planted[]): Snapshot => ({ ...set(at, bricks, []), planted });

test('a harvested crop stays until it arrives, and only crops do', () => {
  assert.deepEqual(reap(field(0, 1, patch('a'), patch('net', 99)), set(5000, 1, [])), ['a']);
  assert.deepEqual(reap(field(0, 1, patch('a')), set(5000, 9, [])), []);
  assert.deepEqual(reap(field(0, 0, patch('a'), patch('b')), set(5000, 9, [])), ['b'], 'one arrival is one harvest');
  assert.deepEqual(reap(field(0, 1, patch('a')), set(5000, 1, []), [patch('a'), patch('c')]), ['a', 'c'], 'nothing is listed twice');
  assert.deepEqual(reap(field(5000, 1, { ...patch('a'), missing: 1000 }), set(1000 + HOLD_MS, 1, [])), [], 'not for long');
  for (const last of [null, set(0, 1, []), field(-3_600_000, 1, patch('a'))]) assert.deepEqual(reap(last, set(5000, 1, [])), []);
});

test('planting and harvesting wait for the amounts, and growing does not', () => {
  const then = field(7, 1, patch('a', 51), patch('b'));
  assert.deepEqual(plantedThen(then, [patch('a'), patch('c')]), [patch('a'), { ...patch('b'), missing: 7 }]);
  assert.deepEqual([plantedThen(then, null), plantedThen(set(0, 1, []), [patch('c')]), plantedThen(set(0, 1, []), null)], [then.planted, [patch('c')], []]);
});
