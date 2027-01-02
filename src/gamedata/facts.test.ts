import test from 'node:test';
import assert from 'node:assert/strict';
import type { Book } from '../planner/book.ts';
import { slimBuildings } from './buildings.ts';
import { createFacts } from './facts.ts';
import type { Catalogue } from './items.ts';

const does = (...types: number[]) => types.map((function_type) => ({ function_type }));

test('buildings keep their name, and whether they store items or cargo', () => {
  const rows = [{ id: 1, name: 'Chest ', functions: does(3) }, { id: 2, name: 'Stockpile', functions: does(4) }, { id: 3, name: 'Kiln', functions: does(1) }, { id: 4, name: 'Stall', functions: does(30, 3) }, { id: 5, name: 'Wall' }];
  assert.deepEqual(slimBuildings(rows), { 1: ['Chest', true], 2: ['Stockpile', true], 3: ['Kiln', false], 4: ['Stall', true], 5: ['Wall', false] });
  assert.throws(() => slimBuildings([{ id: 'x', name: 'Chest' }]));
});

test('facts say what a craft takes and gives, and nothing for what the game data does not have', async () => {
  const book = { skills: { 5: 'Mining' }, crafts: { 7: { actions: 20, gives: [['Cargo:5', 3]] } } } as unknown as Book, items = { nameOf: (type: string, id: number) => `${type} ${id}` } as Catalogue;
  const get = createFacts(async () => items, async () => ({ 1: ['Chest', true] }), async () => book);
  await new Promise<void>((done) => { void get(done); });
  const facts = await get();
  assert.deepEqual(facts.craft(7), { actions: 20, gives: [{ type: 'Cargo', id: 5, name: 'Cargo 5', quantity: 3 }] });
  assert.deepEqual([facts.skill(5), facts.skill(6)], ['Mining', null]);
  assert.deepEqual([facts.craft(8), facts.building(1), facts.building(2)], [null, { name: 'Chest', stores: true }, null]);
});

test("your things don't wait for the recipes, or need them", async () => {
  const items = { nameOf: () => 'Stick' } as unknown as Catalogue, never = new Promise<never>(() => {}), fail = async () => { throw new Error('made-up failure'); };
  for (const facts of [await createFacts(async () => items, async () => ({}), () => never)(), await createFacts(async () => items, fail, fail)()]) {
    assert.deepEqual([facts.nameOf('Item', 1), facts.craft(7), facts.building(1)], ['Stick', null, null]);
  }
  await assert.rejects(createFacts(fail, async () => ({}), () => never)());
});
