import test from 'node:test';
import assert from 'node:assert/strict';
import { toBook } from './recipes.ts';

const item = (id: number, name: string, more = {}) => ({ id, name, tier: 1, rarity: 'Common', tag: '', item_list_id: 0, ...more });
const stack = (item_id: number, quantity: number, item_type = 'Item') => ({ item_id, quantity, item_type });
const craft = (id: number, uses: object[], gives: object[], more = {}) => ({ id, name: 'Craft {0}', consumed_item_stacks: uses, crafted_item_stacks: gives, level_requirements: [{ skill_id: 6, level: 20 }], required_knowledges: [], experience_per_progress: [{ skill_id: 6, quantity: 1 }], ...more });
const book = toBook({
  items: [item(1, 'Ore'), item(2, 'Ingot Output', { item_list_id: 7 }), item(3, 'Ingot'), item(4, 'Scrap'), item(5, 'Gloves'), item(6, 'Gloves', { rarity: 'Rare' }), item(7, 'Gloves Output', { item_list_id: 8 }), item(8, 'Coin', { tag: 'Currency' }), item(9, 'Goat', { tag: 'Animal' })],
  cargo: [item(1, 'Ore Package', { tier: -1 })],
  lists: [
    // Shares don't always add up to 1.
    { id: 7, possibilities: [{ probability: 75, items: [stack(3, 1)] }, { probability: 25, items: [stack(3, 1), stack(4, 2)] }] },
    { id: 8, possibilities: [{ probability: 0.7, items: [stack(5, 1)] }, { probability: 0.3, items: [stack(6, 1)] }] },
  ],
  crafting: [
    craft(1, [stack(1, 2)], [stack(2, 1)], { building_requirement: { building_type: 21, tier: 1 } }), craft(2, [stack(3, 1)], [stack(7, 1)], { is_passive: true, time_requirement: 300, building_requirement: { building_type: 21, tier: 2 } }),
    craft(3, [stack(5, 1), stack(4, 1)], [stack(5, 1)]), craft(4, [stack(1, 1, 'Cargo')], [stack(1, 100)], { name: 'Unpack {1}', experience_per_progress: [{ skill_id: 6, quantity: 0 }], level_requirements: [{ skill_id: 1, level: 1 }], required_knowledges: [9] }),
    craft(5, [stack(4, 1)], [stack(9, 1)], { required_knowledges: [12345] }),
  ],
  extraction: [{ id: 1, experience_per_progress: [{ skill_id: 5, quantity: 0.4 }], level_requirements: [{ skill_id: 5, level: 3 }], extracted_item_stacks: [{ item_stack: stack(1, 2), probability: 0.05 }, { item_stack: stack(4, 1), probability: 0.001 }] }],
  skills: [{ id: 1, name: 'ANY' }, { id: 5, name: 'Mining' }, { id: 6, name: 'Smithing' }],
  stations: [{ id: 21, name: 'Kiln' }],
  knowledge: [{ id: 9, name: 'Tool Bundle' }, { id: 10, name: 'A Good Story' }],
});

test('random outputs are opened up, with their averages', () => {
  assert.deepEqual(book.recipes[1].gives, { 'Item:3': { average: 1, sure: true }, 'Item:4': { average: 0.5, sure: false } });
  assert.deepEqual([book.recipes[1].skill, book.recipes[1].level], ['Smithing', 20]);
});

test('only crafts that run by themselves have a time', () => {
  assert.deepEqual([book.recipes[1].seconds, book.recipes[2].seconds], [undefined, 300]);
});

test('crafts say which station they need, and its tier when a basic one is too low', () => {
  assert.deepEqual([1, 2, 4].map((id) => book.recipes[id].station), ['Kiln', 'tier 2 Kiln', undefined]);
});

test('a better rarity is as good as the plain one, but not the other way round', () => {
  assert.deepEqual(book.recipes[2].gives['Item:5'], { average: 1, sure: true });
  assert.equal(book.recipes[2].gives['Item:6'].average, 0.3);
});

test('recipes that use up what they make are left out', () => {
  assert.equal(book.recipes[3], undefined);
  assert.deepEqual(book.makes['Item:5'], [2]);
});

test('recipes say what has to be learned, and only those names are kept', () => {
  assert.deepEqual([book.recipes[1].learn, book.recipes[4].learn, book.knowledge], [[], [9], { 9: 'Tool Bundle' }]);
  assert.deepEqual([book.recipes[5].learn, book.recipes[5].never, book.recipes[4].never], [[], true, undefined], "the developers' own aren't something to learn");
});

test('packages, tokens and tiers are recognised', () => {
  assert.deepEqual([book.recipes[4].unpacks, book.recipes[4].skill], [true, '']);
  assert.deepEqual([book.currency, book.tiers['Cargo:1']], [['Item:8'], 0]);
});

test("lucky extras aren't what a place is for", () => {
  assert.deepEqual([book.sources['Item:1'].main, book.sources['Item:1'].level], [true, 3]);
  assert.equal(book.sources['Item:4'].main, false);
  assert.equal(book.sources['Item:9'].skill, 'Hunting');
});

test("a skill only counts as improved when there's experience in it, which there never is for crafts that run by themselves", () => {
  assert.deepEqual([1, 2, 4].map((id) => book.recipes[id].trains), ['Smithing', '', '']);
  assert.deepEqual([book.sources['Item:1'].trains, book.sources['Item:9'].trains], ['Mining', 'Hunting']);
});
