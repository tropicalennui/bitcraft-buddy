import test from 'node:test';
import assert from 'node:assert/strict';
import type { Key, Recipe } from './book.ts';
import { createCrops, inFull, somePatches, type Needs } from './crops.ts';
import { newField, regrowing } from './field.ts';
import type { Coming, Part, Pile, Step } from './plan.ts';

// Demo crop: bulbs 1 grow from their own seeds 2, with fertiliser 3. Ten of something else, 4, make a seed. Each patch takes 5 seeds and gives 7.5 back.
const k = (id: number): Key => `Item:${id}`;
const bulbs: Recipe = {
  id: -1, word: 'Plant', skill: 'Farming', level: 1, trains: 'Farming', uses: [[k(2), 5], [k(3), 3]], unpacks: false, learn: [],
  gives: { [k(1)]: { average: 37.5, sure: false }, [k(2)]: { average: 7.5, sure: false } }, grow: { crop: k(1), own: [k(2), 5], returns: 7.5, how: ['fertilise'] },
};
const seed: Recipe = { ...bulbs, id: 1, word: 'Craft', uses: [[k(4), 10]], gives: { [k(2)]: { average: 1, sure: true } }, grow: undefined };
const pile = (place: string): Pile => ({ place, onYou: place === 'you', has: new Map() });

/** Crops with a pretend planner, which only writes down what it's asked for. Nothing it gets can be used before stage `soonest`, and `spare` is what's left over from other crafts. */
function farm(has: Record<Key, number> = {}, { spare = {}, soonest = 2 }: { spare?: Record<Key, number>; soonest?: number } = {}) {
  const asked: string[] = [], steps: Step[] = [], own = (key: Key) => has[key] ?? 0;
  const list = (uses: [Key, number][]) => uses.map(([u, n]) => `${u.slice(5)}x${n}`).join(' ');
  const needs: Needs = {
    inPlaces: own, left: own, spares: (key) => spare[key] ?? 0,
    getAll: (uses, _inside, from = 1) => { asked.push(`get ${list(uses)}`); return Math.max(from, soonest); },
    make: (key, crafts) => { asked.push(`make ${key.slice(5)}x${crafts}`); return 2; },
    add: (s) => { const step: Step = { ...s, shares: [] }; steps.push(step); return step; },
    follow: () => ({ behind: () => ({ behind: [], goals: new Set() }), keepWhole: () => { asked.push('keep whole'); } }),
    borrow: () => { asked.push('borrow'); },
    countAgain: (step, more) => { asked.push(`${step.key.slice(5)} again, ${more} more`); },
  };
  return { ...createCrops(regrowing([bulbs]), needs), asked, steps };
}
const path = new Set<Key>();

test('a patch is only looked after once, and only more of the same thing adds to it', () => {
  const { tend, asked, steps } = farm(), patch = { id: 'a', recipe: -1, uses: bulbs.uses.slice(1) };
  const coming = (id: number): Coming => ({ state: 'started', place: '', key: k(id), quantity: 9, about: true, word: 'Plant', trains: 'Farming', until: null, queued: false, done: 0, patch });
  assert.deepEqual([tend(coming(1), patch, 9, path), tend(coming(1), patch, 4, path), tend(coming(2), patch, 3, path)], [2, 2, 2]);
  assert.deepEqual(asked, ['get 3x3', 'borrow', '1 again, 4 more', 'borrow', '1 again, 0 more']);
  assert.equal(steps.length, 1);
});

test('a second planting uses the seeds from the first, and every plan starts with none planted', () => {
  const { plant, asked, steps } = farm();
  assert.equal(plant(k(1), 2, bulbs, bulbs.grow!, path), 2);
  assert.equal(plant(k(1), 1, bulbs, bulbs.grow!, path), 2);
  assert.deepEqual(asked, ['get 2x5 3x6', 'borrow', 'get 3x3'], 'the seeds are only fetched once');
  assert.deepEqual(steps.map((s) => s.field?.again), [false, true]);
  const next = farm();
  next.plant(k(1), 1, bulbs, bulbs.grow!, path);
  assert.deepEqual(next.asked, ['get 2x5 3x3']);
});

test('seeds left over from other crafts are planted too', () => {
  const { plant, asked } = farm({}, { spare: { [k(2)]: 10 } });
  plant(k(1), 2, bulbs, bulbs.grow!, path);
  assert.deepEqual(asked, ['get 2x10 3x6'], 'enough for both patches at once');
});

test('seeds that have to be fetched are planted a stage later than ones on you', () => {
  const stageWith = (place: string) => farm({}, { soonest: 1 }).growSeeds(k(2), { quantity: 10, rest: 10, held: [[pile(place), 6]], ready: 0, recipe: seed }, path)?.stage;
  assert.deepEqual([stageWith('you'), stageWith('Bank')], [1, 2]);
});

test('growing seeds says what has to be fetched, and leaves it to the planner', () => {
  const held: [Pile, number][] = [[pile('you'), 2], [pile('Bank'), 4]];
  const { growSeeds, asked } = farm();
  const made = growSeeds(k(2), { quantity: 10, rest: 10, held, ready: 0, recipe: seed }, path);
  assert.deepEqual(made, { stage: 2, crafts: 4, extra: 0, fetch: [held[1]] });
  assert.deepEqual(asked, ['get 3x12']);
  assert.equal(held.length, 2);
});

test('seeds are made for one patch when there are none, and not grown when that is no help', () => {
  const { growSeeds, asked } = farm(), missing = { quantity: 10, rest: 10, held: [], ready: 0, recipe: seed };
  assert.equal(growSeeds(k(2), missing, path)?.stage, 3);
  assert.deepEqual(asked, ['make 2x5', 'keep whole', 'get 3x6']);
  assert.equal(growSeeds(k(1), { ...missing, recipe: bulbs }, path), null, "it isn't a seed");
  assert.equal(growSeeds(k(2), { ...missing, quantity: 5, rest: 5 }, path), null, 'one patch is all it takes');
  assert.equal(farm({ [k(4)]: 100 }).growSeeds(k(2), missing, path), null, 'there is enough to make them all');
});

const planted = (count: number): Step & { kind: 'make' } =>
  ({ kind: 'make', stage: 1, key: k(1), quantity: count * 37.5, skill: '', level: 0, trains: '', shares: [], uses: [[k(2), 5], [k(3), count * 3]], about: true, recipe: -1, field: newField(count) });

test('part of a field is whole patches, and one in the ground stays as it is', () => {
  const step = planted(4), part: Part = { step, quantity: step.quantity, uses: step.uses, field: step.field };
  assert.deepEqual(somePatches(part, step.field!, 1, { [-1]: bulbs }), { step, quantity: 37.5, uses: [[k(2), 5], [k(3), 3]], field: newField(1) });
  const ground = { ...newField(1), ground: ['a'] };
  assert.equal(somePatches(part, ground, 1, { [-1]: bulbs }), part);
});

test('a harvest is made whole at the end, with how many rounds it takes', () => {
  const book = { recipes: { [-1]: bulbs }, makes: {}, sources: {}, patches: {}, tiers: {}, currency: [], knowledge: {}, skills: {}, crafts: {}, tools: [] };
  const full = inFull(planted(3), book);
  assert.deepEqual([full.quantity, full.field?.rounds], [112, 3]);
  const plain: Step = { kind: 'gather', stage: 1, key: k(4), quantity: 1.5, skill: '', level: 0, trains: '', shares: [] };
  assert.equal(inFull(plain, book), plain, 'anything else stays as it is');
});
