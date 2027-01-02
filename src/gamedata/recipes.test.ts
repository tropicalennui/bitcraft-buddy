import test from 'node:test';
import assert from 'node:assert/strict';
import { simplest } from '../planner/book.ts';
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
  resources: [],
  skills: [{ id: 1, name: 'ANY' }, { id: 5, name: 'Mining' }, { id: 6, name: 'Smithing' }],
  stations: [{ id: 21, name: 'Kiln' }],
  knowledge: [{ id: 9, name: 'Tool Bundle' }, { id: 10, name: 'A Good Story' }],
  tools: [], equipment: [], placing: [], tending: [], growing: [],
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

test('work says which tool it takes, unless it can be done by hand, and the developers keep theirs', () => {
  const takes = (tool_type: number, level: number, more = {}) => ({ tool_requirements: [{ tool_type, level, power: 1 }], ...more });
  const tool = (item_id: number, level: number) => ({ item_id, tool_type: 2, level }), use = (item_id: number, skill_id: number, level: number) => ({ item_id, level_requirement: { skill_id, level } });
  const { recipes, sources, tools } = toBook({
    ...nothing, skills: [{ id: 1, name: 'ANY' }, { id: 6, name: 'Smithing' }],
    items: [item(1, 'Ore'), item(2, 'Ingot'), item(11, 'Good Hammer', { rarity: 'Rare' }), item(12, 'Good Hammer'), item(13, 'Old Hammer'), item(14, 'Cheat Hammer', { tag: 'DEVELOPER ITEM' }), item(15, 'Stage Hammer')],
    crafting: [craft(1, [stack(1, 1)], [stack(2, 1)], takes(2, 3)), craft(2, [stack(1, 1)], [stack(2, 1)], takes(2, 3, { allow_use_hands: true })), craft(3, [stack(1, 1)], [stack(2, 1)])],
    extraction: [{ id: 1, extracted_item_stacks: [{ item_stack: stack(1, 1), probability: 1 }], ...takes(4, 1) }],
    tools: [tool(11, 3), tool(12, 3), tool(13, 1), tool(14, 9), tool(15, 2)], equipment: [use(11, 6, 20), use(12, 6, 20), use(13, 1, 1), use(14, 1, 1), { item_id: 15, level_requirement: null }],
  });
  assert.deepEqual([1, 2, 3].map((id) => recipes[id].tool), [[2, 3], undefined, undefined]);
  assert.deepEqual(sources['Item:1'].tool, [4, 1]);
  assert.deepEqual(tools, [
    { key: 'Item:13', kind: 2, level: 1, skill: '', needs: 0 }, { key: 'Item:12', kind: 2, level: 3, skill: 'Smithing', needs: 20 }, { key: 'Item:11', kind: 2, level: 3, skill: 'Smithing', needs: 20 },
  ], 'lowest first, then the plainest');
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

const nothing = { items: [], cargo: [], lists: [], crafting: [], extraction: [], resources: [], skills: [], stations: [], knowledge: [], tools: [], equipment: [], placing: [], tending: [], growing: [] };
const pick = (probability: number, ...items: object[]) => ({ probability, items });

test('a random reward can hold another one', () => {
  const { recipes } = toBook({
    ...nothing, items: [item(1, 'Ore'), item(2, 'Chest', { item_list_id: 1 }), item(3, 'Pouch', { item_list_id: 2 }), item(4, 'Gem'), item(5, 'Dust')],
    lists: [{ id: 1, possibilities: [pick(1, stack(3, 2)), pick(1, stack(5, 4))] }, { id: 2, possibilities: [pick(1, stack(4, 3)), pick(3, stack(5, 1))] }],
    crafting: [craft(1, [stack(1, 1)], [stack(2, 10)])],
  });
  // Half the chests hold two pouches, and a quarter of the pouches hold three gems.
  assert.deepEqual(recipes[1].gives, { 'Item:4': { average: 7.5, sure: false }, 'Item:5': { average: 27.5, sure: false } });
});

test('a reward that is the same whatever you get is sure, and one that holds itself stops', () => {
  const { recipes } = toBook({
    ...nothing, items: [item(1, 'Ore'), item(2, 'Bag', { item_list_id: 1 }), item(3, 'Loop', { item_list_id: 2 }), item(4, 'Gem'), item(6, 'Empty', { item_list_id: 3 })],
    lists: [{ id: 1, possibilities: [pick(1, stack(4, 2)), pick(1, stack(4, 2))] }, { id: 2, possibilities: [pick(1, stack(3, 1))] }, { id: 3, possibilities: [] }],
    crafting: [craft(1, [stack(1, 1)], [stack(2, 1), stack(4, 1)]), craft(2, [stack(1, 1)], [stack(3, 1)]), craft(3, [stack(1, 1)], [stack(6, 1)])],
  });
  assert.deepEqual([1, 2, 3].map((id) => recipes[id].gives), [{ 'Item:4': { average: 3, sure: true } }, { 'Item:3': { average: 1, sure: true } }, { 'Item:6': { average: 1, sure: true } }]);
});

test('the best place to gather something wins, whichever comes first', () => {
  const place = (level: number, quantity: number, probability = 1, ...more: object[]) => ({ id: 1, level_requirements: [{ skill_id: 5, level }], extracted_item_stacks: [{ item_stack: stack(1, quantity), probability }, ...more] });
  const best = (...extraction: ReturnType<typeof place>[]) => {
    const [one, other] = [extraction, extraction.toReversed()].map((rows) => toBook({ ...nothing, extraction: rows, skills: [{ id: 5, name: 'Mining' }] }).sources['Item:1']);
    assert.deepEqual(one, other);
    return one && [one.main, one.level, one.average];
  };
  const ore = { item_stack: stack(2, 1), probability: 1 };
  assert.deepEqual(best(place(9, 1), place(1, 50, 0.1, ore)), [true, 9, 1], 'what a place is for beats a lucky extra');
  assert.deepEqual(best(place(9, 5), place(3, 1)), [true, 3, 1], 'then the lowest level');
  assert.deepEqual(best(place(3, 1), place(3, 2)), [true, 3, 2], 'then the most');
  assert.deepEqual(best(place(1, 1, 0.1, ore), place(9, 2, 0.1, ore)), [false, 9, 0.2], 'between extras, only the most counts');
  assert.equal(best(place(1, 1, 0, ore)), undefined, 'something you never get has no place');
});

test("a reward isn't sure when the amount changes, or when only part of it is certain", () => {
  const { recipes } = toBook({
    ...nothing, items: [item(1, 'Ore'), item(2, 'Chest', { item_list_id: 1 }), item(3, 'Gem')],
    lists: [{ id: 1, possibilities: [pick(1, stack(3, 1)), pick(1, stack(3, 3))] }],
    crafting: [craft(1, [stack(1, 1)], [stack(2, 1)]), craft(2, [stack(1, 1)], [stack(2, 1), stack(3, 1)])],
  });
  assert.deepEqual([1, 2].map((id) => recipes[id].gives['Item:3']), [{ average: 2, sure: false }, { average: 3, sure: false }]);
});

test('two chances of the same thing are less likely than both added together', () => {
  // Each pouch has a gem half the time, so two have at least one 75% of the time.
  const { sources } = toBook({
    ...nothing, items: [item(1, 'Two Pouches', { item_list_id: 1 }), item(2, 'Pouch', { item_list_id: 2 }), item(3, 'Gem'), item(4, 'Dust'), item(5, 'Ore')],
    lists: [{ id: 1, possibilities: [pick(1, stack(2, 1), stack(2, 1))] }, { id: 2, possibilities: [pick(1, stack(3, 1)), pick(1, stack(4, 1))] }],
    extraction: [{ id: 1, extracted_item_stacks: [{ item_stack: stack(5, 1), probability: 1 }, { item_stack: stack(1, 1), probability: 0.3 }] }],
  });
  assert.equal(sources['Item:3'].main, false, '75% of 0.3 is under a quarter, but 100% of it would not be');
});

test('an animal that can be gathered is gathered, not hunted', () => {
  const { sources } = toBook({
    ...nothing, items: [item(1, 'Snail', { tag: 'Animal' }), item(2, 'Goat', { tag: 'Animal' })], skills: [{ id: 5, name: 'Foraging' }],
    extraction: [{ id: 1, level_requirements: [{ skill_id: 5, level: 2 }], extracted_item_stacks: [{ item_stack: stack(1, 1), probability: 1 }] }],
  });
  assert.deepEqual([sources['Item:1'].skill, sources['Item:2'].skill], ['Foraging', 'Hunting']);
});

test('fish that need bait or chum say so, and only for the place they come from', () => {
  const swim = (id: number, resource_id: number, verb_phrase: string, gives: object[], uses: object[] = [], level = 2) =>
    ({ id, resource_id, verb_phrase, experience_per_progress: [], level_requirements: [{ skill_id: 1, level }], consumed_item_stacks: uses, extracted_item_stacks: gives.map((item_stack) => ({ item_stack, probability: 1 })) });
  const water = (id: number, tag: string, on_destroy_yield_resource_id = 0) => ({ id, tag, on_destroy_yield_resource_id });
  const { sources } = toBook({
    ...nothing, items: [1, 2, 3, 4, 5, 6, 7].map((id) => item(id, `Thing ${id}`)),
    resources: [water(1, 'Lake Fish School', 2), water(2, 'Lake Fish School'), water(3, 'Lake Fish Spot', 4), water(4, 'Lake Fish Spot'), water(5, 'Tree', 6), water(6, 'Stump'), water(7, 'Pod', 8), water(8, 'Pod')],
    extraction: [swim(1, 1, 'Bait', [], [stack(5, 10)]), swim(2, 2, 'Fish', [stack(1, 1)]), swim(3, 3, 'Chum', [], [stack(5, 1)]), swim(4, 4, 'Net Fish', [stack(2, 1), stack(7, 1)]), swim(9, 4, 'Fish', [stack(1, 9)], [], 1), swim(7, 7, 'Chum', [], [stack(5, 1)]), swim(8, 8, 'Fish', [stack(6, 1)]), swim(5, 5, 'Chop', [stack(3, 1)]), swim(6, 6, 'Use Sawmill', [stack(4, 1)])],
  });
  assert.deepEqual([1, 2, 3, 4, 6].map((id) => [sources[`Item:${id}`]?.word, sources[`Item:${id}`]?.first]), [
    ['Fish', { how: 'bait', place: 'school', uses: [['Item:5', 10]] }], ['Fish', { how: 'chum', place: 'spot', uses: [['Item:5', 1]] }], ['Chop', undefined], ['Gather', undefined], ['Fish', undefined],
  ], 'a school wins over a spot, and nothing is said about other places');
});

test('recipes and animals say what to do', () => {
  assert.deepEqual([1, 2, 4].map((id) => book.recipes[id]?.word), ['Craft', 'Fire', 'Unpack'], 'a higher tier of station has the same word');
  assert.equal(book.sources['Item:9']?.word, 'Hunt');
});

test('the word and level are for the easiest place, whatever order the game lists them in', () => {
  const spot = (id: number, verb_phrase: string, level: number, probability: number) =>
    ({ id, resource_id: id, verb_phrase, experience_per_progress: [], level_requirements: [{ skill_id: 1, level }], consumed_item_stacks: [], extracted_item_stacks: [{ item_stack: stack(1, 1), probability }, { item_stack: stack(2, 1), probability: 1 }] });
  const pick = (one: ReturnType<typeof spot>, two: ReturnType<typeof spot>) => [[one, two], [two, one]].map((e) => toBook({ ...nothing, items: [item(1, 'Thing'), item(2, 'Usual Thing')], extraction: e }).sources['Item:1']).map((s) => [s?.word, s?.level]);
  assert.deepEqual(pick(spot(1, 'Mine', 20, 1), spot(2, 'Dig', 5, 1)), [['Dig', 5], ['Dig', 5]]);
  assert.deepEqual(pick(spot(1, 'Chop', 100, 0.01), spot(2, 'Catch', 37, 0.01)), [['Catch', 37], ['Catch', 37]], 'the same for extras that are just as likely');
});

test("merchants' things say Buy", () => {
  assert.equal(toBook({ ...nothing, items: [{ ...item(1, 'Salt'), tag: 'Trade Good' }] }).sources['Item:1']?.word, 'Buy');
});

/** Bulbs grow from wild seeds or their own, and give oil now and then. Each step turns the patch into the next number. */
const farm = () => {
  const sown = (id: number, seed: number, first: number) => ({ id, placed_placeable_id: first, input_item: stack(seed, 5), level_requirements: [{ skill_id: 5, level: 6 }] });
  const tend = (placeable_id: number, verb_phrase: string, used: object[], into: number, got: object[] = []) => ({ placeable_id, verb_phrase, consumed_item_stacks: used, on_destroy_outcomes: into ? [{ placeable_id: into }] : [], on_destroy_yield: got, experience_per_progress: [{ skill_id: 5, quantity: 1 }] });
  const patch = (first: number) => [tend(first, 'Fertilizer', [stack(3, 3)], first + 1), tend(first + 1, 'Water', [stack(4, 1)], first + 2, [stack(5, 1)]), tend(first + 3, 'Harvest', [], 0, [stack(6, 5)])];
  const grow = (first: number) => ({ placeable_id: first + 2, outcomes_v2: [{ placeable_id: first + 3 }] });
  return {
    ...nothing, skills: [{ id: 5, name: 'Farming' }, { id: 6, name: 'Foraging' }],
    items: [item(1, 'Wild Seeds'), item(2, 'Bulb Seeds'), item(3, 'Fertilizer'), item(4, 'Full Bucket'), item(5, 'Empty Bucket'), item(6, 'Bulb Products', { item_list_id: 1 }), item(7, 'Bulb'), item(8, 'Oil'), item(9, 'Whole Plant'), item(10, 'Rare Berry'), item(11, 'Berry'), item(12, 'Net')],
    lists: [{ id: 1, possibilities: [pick(1, stack(2, 2), stack(7, 8)), pick(1, stack(2, 1), stack(7, 6), stack(8, 1))] }],
    // Husking a whole plant, two of the developers' own, a real way to make seeds, and a real use for bulbs.
    crafting: [craft(1, [stack(9, 1)], [stack(6, 1)]), craft(2, [stack(1, 3)], [stack(9, 1)], { required_knowledges: [12345] }), craft(3, [stack(7, 15)], [stack(8, 1)], { required_knowledges: [12345] }), craft(4, [stack(10, 10)], [stack(2, 1)]), craft(5, [stack(7, 2)], [stack(11, 1)])],
    placing: [sown(70, 2, 100), sown(71, 1, 200), { id: 72, placed_placeable_id: 300, input_item: stack(12, 1), level_requirements: [] }],
    tending: [...patch(100), ...patch(200), tend(300, 'Collect', [], 0, [stack(12, 1)])], growing: [grow(100), grow(200), { placeable_id: 300, outcomes_v2: [{ placeable_id: 301 }] }],
    resources: [{ id: 1, name: 'Wild Bulb', max_health: 100, on_destroy_yield: [stack(1, 5)] }, { id: 2, name: 'Berry Bush', max_health: 400 }],
    extraction: [{ id: 1, resource_id: 1, verb_phrase: 'Dig Up', level_requirements: [{ skill_id: 6, level: 1 }], experience_per_progress: [{ skill_id: 6, quantity: 1 }], extracted_item_stacks: [] },
      { id: 2, resource_id: 2, verb_phrase: 'Gather', level_requirements: [{ skill_id: 6, level: 1 }], extracted_item_stacks: [{ item_stack: stack(11, 1), probability: 1 }, { item_stack: stack(10, 1), probability: 0.001 }] }],
  };
};

test('a crop is one recipe, which starts from wild seeds when there are any', () => {
  const { recipes, makes } = toBook(farm()), plant = recipes[-70];
  assert.deepEqual([plant.word, plant.skill, plant.level, plant.trains, plant.station], ['Plant', 'Farming', 6, 'Farming', 'Fertile Ground']);
  assert.deepEqual(plant.uses, [['Item:1', 5], ['Item:3', 3], ['Item:4', 1]]);
  assert.deepEqual(plant.grow, { crop: 'Item:7', own: ['Item:2', 5], returns: 7.5, how: ['fertilise', 'water'] });
  assert.deepEqual(plant.gives, { 'Item:2': { average: 7.5, sure: false }, 'Item:7': { average: 35, sure: false }, 'Item:8': { average: 2.5, sure: false } });
  assert.deepEqual([makes['Item:7'], makes['Item:8'], makes['Item:2']], [[-70], [-70], [4, -70]], "husking and the developers' own are gone, and real recipes stay");
  assert.deepEqual([recipes[5]?.uses, makes['Item:9']], [[['Item:7', 2]], undefined]);
});

test('without wild seeds, a crop starts from its own, and never counts as a way to make them', () => {
  const { recipes, makes } = toBook({ ...farm(), placing: farm().placing.slice(0, 1) });
  assert.deepEqual([recipes[-70]?.uses[0], recipes[-70]?.gives['Item:2'], makes['Item:2']], [['Item:2', 5], undefined, [4]]);
});

test('each stage of a planted crop is known, whichever seeds it came from, and other things put down are left out', () => {
  const { patches } = toBook(farm());
  assert.deepEqual(patches, Object.fromEntries([100, 200].flatMap((n) => [
    [n, { recipe: -70, state: 'started', done: 1 }], [n + 1, { recipe: -70, state: 'started', done: 2 }], [n + 2, { recipe: -70, state: 'wait', done: 3 }], [n + 3, { recipe: -70, state: 'ready', done: 4 }],
  ])));
});

test('wild seeds say which plant they come from, and so does a rare find that seeds are made with', () => {
  const { sources } = toBook(farm());
  assert.deepEqual([sources['Item:1']?.word, sources['Item:1']?.found], ['Dig', { place: 'Wild Bulb', each: 5, sure: true }]);
  assert.deepEqual([sources['Item:10']?.found, sources['Item:11']?.found], [{ place: 'Berry Bush', each: null, sure: false }, undefined]);
});

test('gathering that uses up something nobody can say how to get is hard, so another way is used', () => {
  const sew = (consumed_item_stacks: object[]) => toBook({ ...nothing, items: [item(1, 'Lost Thread'), item(2, 'Lost Cloth'), item(3, 'Cloth'), item(4, 'Fibre')],
    extraction: [{ id: 1, verb_phrase: 'Sew', consumed_item_stacks, extracted_item_stacks: [{ item_stack: stack(2, 1), probability: 1 }] }, { id: 2, verb_phrase: 'Gather', extracted_item_stacks: [{ item_stack: stack(4, 1), probability: 1 }] }],
    crafting: [craft(1, [stack(2, 1)], [stack(3, 1)]), craft(2, [stack(4, 20)], [stack(3, 1)])] });
  const way = (b: ReturnType<typeof sew>) => [b.sources['Item:2']?.hard, simplest(b).recipe.get('Item:3')];
  assert.deepEqual([way(sew([stack(1, 50)])), way(sew([stack(4, 2)])), way(sew([]))], [[true, 2], [undefined, 1], [undefined, 1]]);
});
