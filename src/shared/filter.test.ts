import test from 'node:test';
import assert from 'node:assert/strict';
import { choices, isFiltered, narrow, noFilter, tidy } from './filter.ts';
import type { GoalNow, StepNow } from './model.ts';

const step = (kind: StepNow['kind'], name: string, trains: string, needed: Record<string, number>): StepNow => ({
  stage: 1, kind, word: 'Craft', first: null, found: null, patches: null, item: { type: 'Item', id: 1, name, tier: 1, rarity: 'Common' }, quantity: Object.values(needed).reduce((a, b) => a + b), trains, needs: [], from: null, station: null,
  uses: [{ name: 'Log', quantity: 9 }], about: false, until: null, queued: false, done: null, recipe: null, choice: false,
  shares: Object.entries(needed).map(([goal, quantity]) => ({ goal, quantity, uses: [{ name: 'Log', quantity }], patches: null })),
});
const steps = [step('wait', 'Ingot', '', { 'Item:4': 2 }), step('gather', 'Log', 'Forestry', { 'Item:4': 3, 'Item:5': 15 }), step('collect', 'Cloth', '', { 'Item:5': 1 }), step('make', 'Plank', 'Carpentry', { 'Item:5': 4 })];
const goal = (id: number, finished = false): GoalNow => ({ type: 'Item', id, name: '', tier: 1, rarity: 'Common', quantity: 1, finished, have: 0, extra: null });
const names = (f: object) => narrow(steps, { ...noFilter(), ...f }).map((s) => s.item.name);

test('nothing picked shows everything', () => {
  assert.deepEqual([narrow(steps, noFilter()), isFiltered(noFilter())], [steps, false]);
});

test('one To Do item shows only its steps, and only as much as it needs', () => {
  const [ingot, log, ...rest] = narrow(steps, { ...noFilter(), goal: 'Item:4' });
  assert.deepEqual([ingot.quantity, log.quantity, log.uses, rest], [2, 3, [{ name: 'Log', quantity: 3 }], []]);
  assert.equal(steps[1].quantity, 18, 'the full step is left alone');
});

test('several of a kind widen it, and different kinds narrow it', () => {
  assert.deepEqual(names({ kinds: ['gather', 'make'] }), ['Log', 'Plank']);
  assert.deepEqual(names({ kinds: ['gather', 'make'], skills: ['Carpentry'] }), ['Plank']);
  assert.deepEqual(names({ goal: 'Item:4', kinds: ['make'] }), []);
});

test("picking a skill hides collecting and waiting, which don't improve one", () => {
  assert.deepEqual(names({ skills: ['Forestry', 'Carpentry'] }), ['Log', 'Plank']);
});

test("picking a skill hides crafts that run by themselves, which don't improve one", () => {
  assert.deepEqual(narrow([step('make', 'Ingot', '', { 'Item:4': 1 }), step('make', 'Axe', 'Smithing', { 'Item:4': 1 })], { ...noFilter(), skills: ['Smithing'] }).map((s) => s.item.name), ['Axe']);
});

test('only what is there can be picked', () => {
  assert.deepEqual(choices(steps, noFilter()), { kinds: ['gather', 'collect', 'make', 'wait'], skills: ['Carpentry', 'Forestry'] });
  assert.deepEqual(choices(steps, { ...noFilter(), goal: 'Item:4' }), { kinds: ['gather', 'wait'], skills: ['Forestry'] });
});

test('what was picked goes once it has run out, but a finished goal stays until it is removed', () => {
  const picked = { goal: 'Item:4', kinds: ['wait' as const, 'make' as const], skills: ['Forestry', 'Carpentry'] };
  assert.deepEqual(tidy(picked, steps, [goal(4)]), { goal: 'Item:4', kinds: ['wait'], skills: ['Forestry'] });
  assert.deepEqual(tidy(picked, steps, [goal(5)]), { ...picked, goal: null });
  assert.equal(tidy(picked, [], [goal(4, true)]).goal, 'Item:4');
});
