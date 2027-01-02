import test from 'node:test';
import assert from 'node:assert/strict';
import type { Goal, Item, Place } from '../shared/model.ts';
import type { Step } from './plan.ts';
import { addFirst, addGoal, countAll, moveGoal, progress, removeGoal, setQuantity, settle } from './goals.ts';

const plank: Item = { type: 'Item', id: 1, name: 'Simple Plank', tier: 2, rarity: 'Common' };
const pack: Item = { type: 'Cargo', id: 1, name: 'Plank Package', tier: 2, rarity: 'Common' };
const goal = (item: Item, quantity: number, finished = false): Goal => ({ ...item, quantity, finished });
const place = (id: string, items: [Item, number][]): Place => ({ id, group: 'bank', name: id, region: 4, items: items.map(([i, quantity]) => ({ type: i.type, id: i.id, name: i.name, quantity })) });
const own = (n: number) => countAll([place('a', [[plank, n]])]);

test('what you own is added up across places, with items and cargo apart', () => {
  const owned = countAll([place('a', [[plank, 3], [plank, 1]]), place('b', [[plank, 2], [pack, 5]])]);
  assert.deepEqual(progress([goal(plank, 10), goal(pack, 2)], owned).map((g) => g.have), [6, 2]);
  assert.deepEqual(progress([goal(plank, 10)], countAll([])).map((g) => g.have), [0]);
});

test('a batch that makes more than you need is known before you craft it', () => {
  const make = (quantity: number, more: Partial<Step> = {}) => ({ kind: 'make', stage: 1, key: 'Item:1', quantity, skill: '', level: 1, uses: [], about: false, recipe: 1, ...more }) as Step;
  const extra = (have: number, steps: Step[], finished = false) => progress([goal(plank, 5, finished)], own(have), steps)[0].extra;
  assert.deepEqual(extra(4, [make(5)]), { quantity: 4, about: false });
  assert.deepEqual(extra(0, [make(7, { about: true })]), { quantity: 2, about: true });
  assert.equal(extra(0, [make(5)]), null);
  // Two are already on their way.
  assert.deepEqual(extra(0, [make(5), { ...make(2), kind: 'wait', from: 'Kiln', until: null, queued: false } as Step]), { quantity: 2, about: false });
  // Something else on the list uses the rest.
  assert.equal(extra(4, [make(5), make(1, { key: 'Item:2', uses: [['Item:1', 4]] })]), null);
  assert.equal(extra(9, [], true), null);
});

test('amounts that are not known are not shown as none', () => {
  assert.equal(progress([goal(plank, 10)], null)[0].have, null);
});

test('a goal finishes when you have enough, and using the items does not bring it back', () => {
  assert.equal(settle([goal(plank, 4)], own(3))[0].finished, false);
  const done = settle([goal(plank, 4)], own(4));
  assert.equal(done[0].finished, true);
  assert.equal(settle(done, own(0))[0].finished, true);
});

test('adding a goal you already have raises the amount', () => {
  assert.deepEqual(addGoal([goal(plank, 4)], plank, 3, own(1)), [goal(plank, 7)]);
  assert.equal(addGoal([goal(plank, 4)], pack, 3, own(1)).length, 2);
});

test('adding a finished goal again starts from what is left', () => {
  assert.deepEqual(addGoal([goal(plank, 4, true)], plank, 3, own(0)), [goal(plank, 3)]);
  assert.deepEqual(addGoal([goal(plank, 4, true)], plank, 3, own(50)), [goal(plank, 7)]);
});

test('goals can be reordered, changed and removed', () => {
  const goals = [goal(plank, 4), goal(pack, 1)];
  const swapped = [goal(pack, 1), goal(plank, 4)];
  assert.deepEqual([moveGoal(goals, pack, -1), moveGoal(goals, plank, 1)], [swapped, swapped]);
  assert.deepEqual([moveGoal(goals, plank, -1), moveGoal(goals, pack, 1), moveGoal([goal(plank, 4)], pack, 1)], [goals, goals, [goal(plank, 4)]]);
  assert.deepEqual(setQuantity(goals, pack, 9)[1], goal(pack, 9));
  assert.deepEqual(removeGoal(goals, plank), [goal(pack, 1)]);
});

test('raising a finished goal starts it again, unless you already have enough', () => {
  const done = [goal(plank, 4, true)];
  assert.deepEqual(settle(setQuantity(done, plank, 9), own(4)), [goal(plank, 9)]);
  assert.deepEqual(settle(setQuantity(done, plank, 9), own(20)), [goal(plank, 9, true)]);
  assert.deepEqual(settle(setQuantity(done, plank, 2), own(0)), [goal(plank, 2, true)]);
});

test('something added first goes to the top, even when it was there and finished', () => {
  assert.deepEqual(addFirst([goal(pack, 4)], plank, 1, own(0)), [goal(plank, 1), goal(pack, 4)]);
  assert.deepEqual(addFirst([goal(pack, 4), goal(plank, 1, true)], plank, 1, own(0)), [goal(plank, 1), goal(pack, 4)]);
});
