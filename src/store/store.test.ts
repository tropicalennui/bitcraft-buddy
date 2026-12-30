import test from 'node:test';
import assert from 'node:assert/strict';
import type { Goal, Player } from '../shared/model.ts';
import { defaultPrefs } from '../shared/inventory.ts';
import { readBackup, writeBackup } from './backup.ts';
import { memory } from './memory.test-helper.ts';
import { openStore } from './store.ts';

const goal = (id: number, quantity: number, finished = false): Goal => ({ type: 'Item', id, name: `Thing ${id}`, tier: 1, rarity: 'Common', quantity, finished });
const big = '9007199254740993001', other = '9007199254740993002';
const mosswick: Player = { id: big, name: 'Mosswick', region: null, online: null, lastActive: null };

test('goals keep their order, each player has their own, and forgetting clears all of it', () => {
  const store = openStore(memory());
  store.savePlayer(mosswick);
  store.savePrefs({ ...defaultPrefs(), sort: 'az', textSize: 20, recipes: { 'Item:5': 7 } });
  store.saveGoals(big, [goal(2, 5), goal(1, 3, true)]);
  store.saveGoals(other, [goal(7, 1)]);
  store.follow({ ...mosswick, id: other });
  assert.deepEqual([store.goals(big), store.goals(other).length, store.prefs().textSize], [[goal(2, 5), goal(1, 3, true)], 1, 20]);
  store.saveGoals(big, []);
  assert.deepEqual([store.goals(big).length, store.goals(other).length], [0, 1]);
  store.forget();
  assert.deepEqual([store.player(), store.prefs(), store.goals(other)], [null, defaultPrefs(), []]);
});

test('damaged storage reads as empty, and other names at the same address are left alone', () => {
  const shelves = memory();
  for (const key of ['player', 'snapshot', 'prefs', `goals.${big}`]) shelves.setItem(`crafting.${key}`, '{oops');
  shelves.setItem('someone-else', 'theirs');
  const store = openStore(shelves);
  assert.deepEqual([store.player(), store.snapshot(), store.goals(big), store.prefs()], [null, null, [], defaultPrefs()]);
  store.forget();
  assert.deepEqual([shelves.length, shelves.getItem('someone-else')], [1, 'theirs']);
});

test("a backup brings your goals and settings back, and doesn't say who you are", () => {
  const store = openStore(memory());
  store.savePlayer({ ...mosswick, region: 4 });
  store.savePrefs({ ...defaultPrefs(), sort: 'za', skip: ['12'], recipes: { 'Item:5': 7 } });
  store.saveGoals(big, [goal(2, 5), goal(1, 3, true)]);
  store.saveGoals(other, [goal(7, 1)]);
  const text = writeBackup(store), { prefs, goals } = readBackup(text);
  assert.doesNotMatch(text, new RegExp(`${big}|${other}|Mosswick`));
  const fresh = openStore(memory());
  fresh.saveGoals('5', [goal(9, 9)]);
  fresh.saveGoals('6', [goal(8, 8)]);
  fresh.restore('5', prefs, goals);
  assert.deepEqual([fresh.goals('5'), fresh.goals('6'), fresh.prefs()], [store.goals(big), [goal(8, 8)], store.prefs()]);
});

test("files that aren't a good backup are refused, and say why", () => {
  const store = openStore(memory());
  assert.throws(() => writeBackup(store));
  store.savePlayer(mosswick);
  store.saveGoals(big, [goal(1, 3)]);
  const good = JSON.parse(writeBackup(store)) as Record<string, unknown>;
  assert.equal(readBackup(JSON.stringify(good)).goals.length, 1);
  const bad = [null, [], 5, { ...good, format: 'x' }, { ...good, version: '1' }, { ...good, goals: { [big]: [] } }, { ...good, goals: undefined },
    { ...good, goals: [{ ...goal(1, 3), quantity: 0 }] }, { ...good, goals: [goal(1, 3), goal(1, 4)] }];
  for (const x of bad) assert.throws(() => readBackup(JSON.stringify(x)), /isn't a backup/, JSON.stringify(x));
  assert.throws(() => readBackup('{'), /isn't a backup/);
  assert.throws(() => readBackup(JSON.stringify({ ...good, version: 2 })), /newer version/);
});

test('running out of room partway through an import changes nothing', () => {
  const shelves = memory(), store = openStore(shelves);
  store.savePrefs(defaultPrefs());
  store.saveGoals(big, [goal(1, 3)]);
  shelves.room = 600;
  assert.throws(() => store.restore(big, { ...defaultPrefs(), skip: Array.from({ length: 100 }, (_, i) => `${i}`) }, [goal(1, 5), goal(2, 5)]));
  assert.deepEqual([store.goals(big), store.prefs()], [[goal(1, 3)], defaultPrefs()]);
});
