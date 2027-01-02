import test from 'node:test';
import assert from 'node:assert/strict';
import type { AppState, Started, StepNow } from './model.ts';
import { finishedWaits } from './waits.ts';

const OPENED = 1000;
const step = (word: 'Collect' | 'Harvest' | 'Fetch', id: number): StepNow => ({
  stage: 1, kind: 'collect', word, item: { type: 'Item', id, name: `Test Brick ${id}`, tier: 1, rarity: 'Common' }, quantity: 4, from: null, until: null,
  trains: '', needs: [], station: null, uses: [], about: false, first: null, found: null, patches: null, queued: false, done: null, recipe: null, choice: false, shares: [],
});
/** What's started is like "a:wait:1", for its ID, how far along it is and the item it gives. */
function seen(started: string, grind: AppState['grind'] = [], at = OPENED, player = '1') {
  const all = started.split(' ').filter(Boolean).map((s): Started => { const [id, state, item] = s.split(':'); return { id, state: state as Started['state'], gives: [`Item:${item}`] }; });
  return { started: all, grind, snapshot: { player: { id: player, name: 'Mosswick', region: 4, online: true, lastActive: null }, places: [], crafts: [], wallet: [], toolbelt: [], gone: [], at } };
}

test('something has finished once Grind says to collect or harvest it', () => {
  assert.deepEqual(finishedWaits(seen('a:wait:1'), seen('a:ready:1', [step('Collect', 1)]), OPENED), ['Test Brick 1']);
  assert.deepEqual(finishedWaits(seen('a:wait:1'), seen('a:ready:1', [step('Harvest', 1)]), OPENED), ['Test Brick 1']);
  assert.deepEqual(finishedWaits(seen('a:wait:1'), seen('a:wait:1'), OPENED), []);
});

test('each one counts when several give the same thing, and what finishes together is named once', () => {
  const both = seen('a:wait:1 b:wait:1'), one = seen('a:ready:1 b:wait:1', [step('Harvest', 1)]), all = seen('a:ready:1 b:ready:1', [step('Harvest', 1)]);
  assert.deepEqual([finishedWaits(both, one, OPENED), finishedWaits(one, all, OPENED), finishedWaits(both, all, OPENED)], [['Test Brick 1'], ['Test Brick 1'], ['Test Brick 1']]);
});

test("what Grind doesn't need isn't named", () => {
  assert.deepEqual(finishedWaits(seen('a:wait:1'), seen('a:ready:1', [step('Collect', 2), step('Fetch', 1)]), OPENED), []);
});

test('only a wait that ends counts, not a new craft, one you worked on or one that was removed', () => {
  for (const before of ['', 'a:started:1', 'a:ready:1']) assert.deepEqual(finishedWaits(seen(before), seen('a:ready:1', [step('Collect', 1)]), OPENED), [], before);
  assert.deepEqual(finishedWaits(seen('a:wait:1'), seen('', [step('Harvest', 1)]), OPENED), []);
});

test('nothing is said about an earlier visit, another player, or while loading', () => {
  const done = seen('a:ready:1', [step('Collect', 1)]);
  assert.deepEqual(finishedWaits(seen('a:wait:1', [], OPENED - 1), done, OPENED), []);
  assert.deepEqual(finishedWaits(seen('a:wait:1', [], OPENED, '2'), done, OPENED), []);
  assert.deepEqual([finishedWaits(null, done, OPENED), finishedWaits(seen('a:wait:1'), { ...done, grind: 'loading' }, OPENED)], [[], []]);
});
