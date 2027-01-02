import test from 'node:test';
import assert from 'node:assert/strict';
import type { Goal } from '../shared/model.ts';
import type { Able, Book, Key, Recipe, Source } from './book.ts';
import { createPlanner, type Coming, type Pile, type Step } from './plan.ts';

// Made-up things: trunk 1, log 2, plank 3, bucket 4, plank package 5, plant 6, seeds 7, fibre 8, token 9, chair 10
const k = (id: number): Key => `Item:${id}`;
const trunks: Source = { word: 'Chop', skill: 'Forestry', level: 1, trains: 'Forestry', main: true, average: 1 };
const recipe = (id: number, gives: [number, number][], uses: [number, number][], more: Partial<Recipe> = {}): Recipe =>
  ({ id, word: 'Craft', skill: 'Carpentry', level: 1, trains: 'Carpentry', uses: uses.map(([i, n]) => [k(i), n]), gives: Object.fromEntries(gives.map(([i, n]) => [k(i), { average: n, sure: true }])), unpacks: false, learn: [], ...more });
function bookOf(recipes: Recipe[], more: Partial<Book> = {}): Book {
  const makes: Book['makes'] = {};
  for (const r of recipes) for (const g of Object.keys(r.gives) as Key[]) (makes[g] ??= []).push(r.id);
  return { recipes: Object.fromEntries(recipes.map((r) => [r.id, r])), makes, crafts: {}, skills: {}, tools: [], sources: { [k(1)]: trunks, [k(7)]: { ...trunks, main: false, average: 0.01 } }, tiers: Object.fromEntries([1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((i) => [k(i), 1])), currency: [k(9)], knowledge: {}, patches: {}, ...more };
}
const usual = [
  recipe(1, [[2, 6]], [[1, 1]]), recipe(2, [[3, 1]], [[2, 3]]), recipe(3, [[4, 10]], [[3, 1]]),
  recipe(4, [[3, 100]], [[5, 1]], { unpacks: true }), recipe(5, [[5, 1]], [[3, 100]]),
  recipe(6, [[10, 1]], [[3, 4], [2, 1]]),
];
const goal = (id: number, quantity: number, finished = false): Goal => ({ type: 'Item', id, name: '', tier: 1, rarity: 'Common', quantity, finished });
const pile = (place: string, has: [number, number][]): Pile => ({ place, onYou: place === 'you', has: new Map(has.map(([i, n]) => [k(i), n])) });
const say = (s: Step) => `${s.stage} ${s.kind} ${s.key.slice(5)} x${s.quantity}${'from' in s ? ` from ${s.from}` : ''}`;
const run = (book: Book, goals: Goal[], piles: Pile[] = [], under: Coming[] = [], saved: Record<string, number> = {}, able?: Able) => createPlanner(book, able).plan(goals, piles, under, saved).map(say);
const coming = (state: Coming['state'], id: number, quantity: number, more: Partial<Coming> = {}): Coming => ({ state, place: 'Kiln', key: k(id), quantity, about: false, word: 'Craft', trains: '', until: null, queued: false, done: 0, ...more });

test('works down to what can be gathered, in whole crafts', () => {
  assert.deepEqual(run(bookOf(usual), [goal(4, 3)]), ['1 gather 1 x1', '2 make 2 x6', '3 make 3 x1', '4 make 4 x10']);
});

test('leftovers are used, and the same step for two goals is one line', () => {
  assert.deepEqual(run(bookOf(usual), [goal(3, 1), goal(4, 1)]), ['1 gather 1 x1', '2 make 2 x6', '3 make 3 x2', '4 make 4 x10']);
});

test('what you own is used first, and only once', () => {
  assert.deepEqual(run(bookOf(usual), [goal(4, 1), goal(3, 2)], [pile('Bank', [[3, 2]])]),
    ['1 gather 1 x1', '1 collect 3 x1 from Bank', '2 make 4 x10', '2 make 2 x6', '3 make 3 x1']);
});

test("nothing is collected from what's on you, and the biggest pile comes first", () => {
  assert.deepEqual(run(bookOf(usual), [goal(10, 1)], [pile('Chest', [[3, 1]]), pile('Bank', [[3, 2], [2, 1]]), pile('you', [[3, 1]])]),
    ['1 collect 3 x2 from Bank', '1 collect 2 x1 from Bank', '1 collect 3 x1 from Chest', '2 make 10 x1']);
  assert.deepEqual(run(bookOf(usual), [goal(4, 1)], [pile('you', [[3, 1]])]), ['1 make 4 x10']);
});

test('the tool on your toolbelt only goes into a better one, and comes off as late as it can', () => {
  // Axe 20 and bolts go into axe 21, and axe 20 can also be scrapped. Hammer 30 makes hammer 31.
  const axe = (id: number, kind: number, level: number) => ({ key: k(id), kind, level, skill: '', needs: 0 });
  const book = bookOf([...usual, recipe(20, [[20, 1]], [[1, 5]]), recipe(21, [[21, 1]], [[20, 1], [4, 1]]), recipe(22, [[8, 1]], [[20, 1]]), recipe(30, [[30, 1]], [[1, 2]]), recipe(31, [[31, 1]], [[30, 1]], { tool: [2, 1] })],
    { tools: [axe(20, 1, 1), axe(21, 1, 2), axe(30, 2, 1), axe(31, 2, 2)] });
  const see = (id: number, piles: Pile[] = [], many = 1) => createPlanner(book).plan([goal(id, many)], piles, [], {}, pile('Toolbelt', [[20, 1], [30, 1]])).map(say);
  assert.deepEqual(see(21), ['1 gather 1 x1', '2 make 2 x6', '3 make 3 x1', '4 make 4 x10', '5 collect 20 x1 from Toolbelt', '5 make 21 x1']);
  assert.ok(!see(21, [pile('Bank', [[20, 1]])]).some((l) => l.includes('Toolbelt')), 'another one goes first');
  assert.deepEqual(see(21, [], 2).filter((l) => / 20 /.test(l)), ['2 make 20 x1', '5 collect 20 x1 from Toolbelt'], 'there is only one to take off');
  assert.deepEqual([see(8), see(31)].map((all) => all.filter((l) => l.includes('Toolbelt'))), [[], []], 'not for scrap, or when the craft needs it there');
});

test('collecting is always in the first stage, however late the craft', () => {
  assert.deepEqual(run(bookOf(usual), [goal(10, 1)], [pile('Bank', [[2, 1]])]), ['1 gather 1 x2', '1 collect 2 x1 from Bank', '2 make 2 x12', '3 make 3 x4', '4 make 10 x1']);
});

test("a finished goal's items stay aside", () => {
  assert.deepEqual(run(bookOf(usual), [goal(3, 1, true), goal(4, 1)], [pile('Bank', [[3, 1]])]), ['1 gather 1 x1', '2 make 2 x6', '3 make 3 x1', '4 make 4 x10']);
  assert.deepEqual(run(bookOf(usual), [goal(3, 1, true)]), []);
});

test('packages are only opened when you have one', () => {
  assert.deepEqual(run(bookOf(usual), [goal(3, 5)], [pile('Bank', [[5, 1]])]), ['1 collect 5 x1 from Bank', '2 make 3 x100']);
  assert.ok(!run(bookOf(usual), [goal(3, 5)]).some((s) => s.includes(' 5 x')));
});

test('a recipe you own the ingredients for wins, but not by using up another goal', () => {
  const book = bookOf([...usual, recipe(7, [[4, 10]], [[8, 5]])], { sources: { [k(1)]: trunks, [k(8)]: { ...trunks, average: 0.001 } } });
  assert.deepEqual(run(book, [goal(4, 1)], [pile('Bank', [[8, 5]])]), ['1 collect 8 x5 from Bank', '2 make 4 x10']);
  assert.ok(!run(book, [goal(4, 1), goal(8, 5)], [pile('Bank', [[8, 5]])]).some((s) => s.includes('collect')));
});

test('plants that give back their own seeds never go round in a circle', () => {
  const farm = [recipe(1, [[6, 1]], [[7, 1]]), recipe(2, [[8, 4], [7, 2]], [[6, 1]])];
  farm[1].gives[k(8)].sure = false;
  const steps = createPlanner(bookOf(farm)).plan([goal(8, 6)], []);
  assert.deepEqual(steps.map(say), ['1 gather 7 x2', '2 make 6 x2', '3 make 8 x8']);
  assert.deepEqual(steps.map((s) => s.kind === 'make' && s.about), [false, false, true]);
});

test('tokens and recipes you have to learn are a last resort', () => {
  const book = bookOf([recipe(1, [[3, 9]], [[9, 1]]), recipe(2, [[3, 9]], [[1, 1]], { learn: [7] }), recipe(3, [[3, 1]], [[1, 5]])]);
  assert.deepEqual(run(book, [goal(3, 1)]), ['1 gather 1 x5', '2 make 3 x1']);
  assert.deepEqual(run(book, [goal(3, 1)], [], [], {}, { last: () => false, can: () => true }), ['1 gather 1 x1', '2 make 3 x9'], 'but not once you have learned them');
});

test("recipes you can't make are only used when there's no other way", () => {
  // The first way to make planks is simpler, and what the others need is there already.
  const book = bookOf([recipe(1, [[3, 1]], [[1, 1]]), recipe(2, [[3, 1]], [[1, 90]]), recipe(3, [[4, 1]], [[3, 1]])]);
  const without = (...ids: number[]): Able => ({ last: () => false, can: (r) => !ids.includes(r.id) });
  const makes = (able: Able, saved = {}, piles: Pile[] = []) => createPlanner(book, able).plan([goal(4, 1)], piles, [], saved).flatMap((s) => (s.kind === 'make' ? [s.recipe] : []));
  assert.deepEqual([makes(without()), makes(without(1))], [[1, 3], [2, 3]]);
  assert.deepEqual(makes(without(1), {}, [pile('you', [[1, 1]])]), [2, 3], 'even with everything for one of them');
  assert.deepEqual([makes(without(1, 2)), makes(without(3))], [[1, 3], [1, 3]], 'a step is never left out');
  assert.deepEqual(makes(without(1), { [k(3)]: 1 }), [1, 3], 'your own choice stays');
  const own = (...more: Recipe[]) => run(bookOf([recipe(1, [[3, 1]], [[1, 1]], { never: true }), ...more]), [goal(3, 1)]).at(-1);
  assert.deepEqual([own(recipe(2, [[3, 2]], [[1, 90]])), own()], ['2 make 3 x2', '2 make 3 x1'], "the same goes for the developers' own");
  assert.equal(run(bookOf([recipe(1, [[3, 1]], [[1, 1]], { never: true }), recipe(2, [[3, 2]], [[1, 90]])]), [goal(3, 1)], [], [], {}, without(2)).at(-1), '2 make 3 x2', "and they come after ones you can't make yet");
});

test("avoiding a recipe never sends you round in a circle", () => {
  // Plants only come from seeds. The only seeds you could make come from plants.
  const book = bookOf([recipe(1, [[6, 1]], [[7, 1]]), recipe(2, [[7, 2]], [[6, 1]]), recipe(3, [[7, 1]], [[1, 1]])], { sources: { [k(1)]: trunks } });
  assert.deepEqual(run(book, [goal(6, 1)], [], [], {}, { last: () => false, can: (r) => r.id !== 3 }), ['1 gather 1 x1', '2 make 7 x1', '3 make 6 x1']);
});

test("what's under way counts, so you aren't sent for more", () => {
  const book = bookOf(usual);
  assert.deepEqual(run(book, [goal(3, 2)], [], [coming('wait', 3, 2)]), ['1 wait 3 x2 from Kiln']);
  assert.deepEqual(run(book, [goal(3, 2)], [], [coming('ready', 3, 2)]), ['1 collect 3 x2 from Kiln']);
  assert.deepEqual(run(book, [goal(3, 2)], [], [coming('started', 3, 2)]), ['1 finish 3 x2 from Kiln']);
  assert.deepEqual(run(book, [goal(3, 4)], [], [coming('wait', 3, 2)]), ['1 wait 3 x2 from Kiln', '1 gather 1 x1', '2 make 2 x6', '3 make 3 x2']);
  // Nothing on the list needs it, so it isn't mentioned.
  assert.deepEqual(run(book, [goal(1, 1)], [], [coming('wait', 3, 2)]), ['1 gather 1 x1']);
});

test('something under way is only promised once, and what uses it comes in the next stage', () => {
  const steps = run(bookOf(usual), [goal(4, 1), goal(3, 1)], [], [coming('wait', 3, 1)]);
  assert.deepEqual(steps, ['1 wait 3 x1 from Kiln', '1 gather 1 x1', '2 make 4 x10', '2 make 2 x6', '3 make 3 x1']);
});

test('things you own come first, then what is ready, then the shortest wait', () => {
  const steps = run(bookOf(usual), [goal(10, 1)], [pile('Bank', [[3, 1], [2, 1]])], [coming('wait', 3, 5, { place: 'Slow', until: 900 }), coming('wait', 3, 1, { place: 'Fast', until: 100 }), coming('ready', 3, 1)]);
  assert.deepEqual(steps.sort(), ['1 collect 2 x1 from Bank', '1 collect 3 x1 from Bank', '1 collect 3 x1 from Kiln', '1 wait 3 x1 from Fast', '1 wait 3 x1 from Slow', '2 make 10 x1']);
});

test('several at one station are one line, done when the last one is', () => {
  const [step, ...rest] = createPlanner(bookOf(usual)).plan([goal(3, 3)], [], [coming('wait', 3, 1, { until: 100 }), coming('wait', 3, 1, { until: 300 }), coming('wait', 3, 1, { until: 200 })]);
  assert.ok(step.kind === 'wait');
  assert.deepEqual([step.quantity, step.until, rest.length], [3, 300, 0]);
});

test('only steps that improve a skill name one', () => {
  const steps = createPlanner(bookOf(usual)).plan([goal(4, 5), goal(3, 2)], [pile('Bank', [[2, 1]])], [coming('ready', 3, 1), coming('started', 4, 1, { trains: 'Carpentry' }), coming('wait', 4, 1)]);
  const kinds = new Map(steps.map((s) => [s.kind, s.trains]));
  assert.deepEqual([...kinds].sort(), [['collect', ''], ['finish', 'Carpentry'], ['gather', 'Forestry'], ['make', 'Carpentry'], ['wait', '']]);
});

test('a recipe you chose always comes first, even when you have the things for another', () => {
  const book = bookOf([...usual, recipe(7, [[4, 10]], [[8, 5]])]);
  assert.deepEqual(run(book, [goal(4, 1)], [pile('Bank', [[3, 1]])], [], { [k(4)]: 7 }), ['1 gather 8 x5', '2 make 4 x10']);
  assert.deepEqual(run(book, [goal(4, 1)], [pile('Bank', [[3, 1]])], [], { [k(4)]: 99 }), ['1 collect 3 x1 from Bank', '2 make 4 x10'], 'one that no longer exists is ignored');
  const never = bookOf([...usual, recipe(7, [[4, 10]], [[8, 5]], { never: true })]);
  assert.deepEqual(run(never, [goal(4, 1)], [pile('Bank', [[3, 1]])], [], { [k(4)]: 7 }), ['1 collect 3 x1 from Bank', '2 make 4 x10'], 'so is one players cannot use');
  // Something that's usually gathered is made instead, if you chose a recipe for it.
  assert.deepEqual(run(bookOf([...usual, recipe(8, [[1, 1]], [[8, 2]])]), [goal(1, 1)], [], [], { [k(1)]: 8 }), ['1 gather 8 x2', '2 make 1 x1']);
});

test('choosing to open a package only counts while you have enough of them', () => {
  const saved = { [k(3)]: 4 };
  assert.deepEqual(run(bookOf(usual), [goal(3, 5)], [pile('Bank', [[5, 1], [2, 90]])], [], saved), ['1 collect 5 x1 from Bank', '2 make 3 x100']);
  assert.deepEqual(run(bookOf(usual), [goal(3, 5)], [pile('Bank', [[2, 90]])], [], saved), ['1 collect 2 x15 from Bank', '2 make 3 x5']);
});

test("chosen recipes that go round in a circle stop, and two recipes for one item stay two lines", () => {
  // Plants come from seeds, and the seeds you chose to get come from plants. Seeds can also be bought.
  const book = bookOf([recipe(1, [[6, 1]], [[7, 1]]), recipe(2, [[7, 2]], [[6, 1]]), recipe(3, [[7, 1]], [[1, 1], [8, 1]])], { sources: { [k(1)]: trunks } });
  const steps = createPlanner(book).plan([goal(6, 1), goal(7, 2)], [], [], { [k(6)]: 1, [k(7)]: 2 });
  assert.deepEqual([...new Set(steps.flatMap((s) => (s.kind === 'make' && s.key === k(7) ? [s.recipe] : [])))].sort(), [2, 3]);
  const lines = steps.map((s) => [s.stage, s.kind, s.key, 'from' in s ? s.from : '', s.kind === 'make' ? s.recipe : ''].join());
  assert.equal(new Set(lines).size, lines.length);
});

const sharesOf = (goals: Goal[], piles: Pile[] = [], book = bookOf(usual)) => createPlanner(book).plan(goals, piles).map((s) => [say(s), Object.fromEntries(s.shares.map((o) => [o.goal.slice(5), o.quantity]))]);

test('each step says how much of it each goal needs', () => {
  assert.deepEqual(sharesOf([goal(3, 4), goal(2, 6)], [pile('Bank', [[2, 13]])]),
    [['1 gather 1 x1', { 2: 1 }], ['1 collect 2 x12 from Bank', { 3: 12 }], ['2 make 3 x4', { 3: 4 }], ['2 make 2 x6', { 2: 6 }]]);
  const make = createPlanner(bookOf(usual)).plan([goal(10, 1), goal(4, 1)], [pile('you', [[2, 90]])]).find((s) => s.kind === 'make' && s.key === k(3))!;
  assert.deepEqual([make.quantity, make.shares], [5, [{ goal: k(10), quantity: 4, uses: [[k(2), 12]] }, { goal: k(4), quantity: 1, uses: [[k(2), 3]] }]]);
});

test("leftovers only need one craft's worth of the steps behind them", () => {
  assert.deepEqual(sharesOf([goal(2, 200), goal(3, 1)]), [['1 gather 1 x34', { 2: 34, 3: 1 }], ['2 make 2 x204', { 2: 204, 3: 6 }], ['3 make 3 x1', { 3: 1 }]]);
  // One log is left over, and two more have to be made.
  assert.deepEqual(sharesOf([goal(2, 5), goal(3, 1)]), [['1 gather 1 x2', { 2: 1, 3: 2 }], ['2 make 2 x12', { 2: 6, 3: 12 }], ['3 make 3 x1', { 3: 1 }]]);
});

test("what's under way is shared out too", () => {
  for (const state of ['ready', 'wait', 'started'] as const) {
    const [step] = createPlanner(bookOf(usual)).plan([goal(3, 1), goal(4, 1)], [], [coming(state, 3, 5)]);
    assert.deepEqual([step.quantity, step.shares.map((s) => [s.goal, s.quantity])], [2, [[k(3), 1], [k(4), 1]]]);
  }
});

test("a goal that uses another's leftovers needs the steps behind them too", () => {
  // The first plank takes half of the six logs, and the second takes the rest.
  assert.deepEqual(sharesOf([goal(3, 1), goal(4, 1)]), [['1 gather 1 x1', { 3: 1, 4: 1 }], ['2 make 2 x6', { 3: 6, 4: 6 }], ['3 make 3 x2', { 3: 1, 4: 1 }], ['4 make 4 x10', { 4: 10 }]]);
  // Fibre uses a leftover bucket, made with a plank from leftover logs. It all goes back to the trunk.
  const deep = sharesOf([goal(3, 1), goal(4, 1), goal(8, 1)], [], bookOf([...usual, recipe(9, [[8, 1]], [[4, 1]])]));
  assert.deepEqual(deep.map(([line, shares]) => [line, '8' in (shares as object)]), [['1 gather 1 x1', true], ['2 make 2 x6', true], ['3 make 3 x2', true], ['4 make 4 x10', true], ['5 make 8 x1', true]]);
});

test('a goal never needs more of the ingredients than the whole step uses', () => {
  // Fibre takes a bucket and a log, and both are leftovers that go back to the same six logs.
  const book = bookOf([...usual, recipe(9, [[8, 1]], [[4, 1], [2, 1]])]);
  const logs = createPlanner(book).plan([goal(2, 1), goal(4, 1), goal(8, 1)], []).find((step) => step.key === k(2) && step.kind === 'make')!;
  assert.deepEqual([logs.quantity, logs.shares.map((o) => [o.goal, o.quantity, o.uses])], [6, [2, 4, 8].map((id) => [k(id), 6, [[k(1), 1]]])]);
});

test('joined steps keep the least certain of what each one says', () => {
  const join = (state: Coming['state'], ...some: Partial<Coming>[]) => {
    const [step, ...rest] = createPlanner(bookOf(usual)).plan([goal(3, some.length)], [], some.map((s) => coming(state, 3, 1, s)));
    assert.deepEqual([step.quantity, rest.length], [some.length, 0]);
    return step;
  };
  const wait = join('wait', { until: 100 }, { until: null, about: true, queued: true });
  assert.ok(wait.kind === 'wait');
  assert.deepEqual([wait.until, wait.queued, wait.about], [null, true, true]);
  const finish = join('started', { done: 0.7 }, { done: 0.2 }, { done: 0.5 });
  assert.ok(finish.kind === 'finish');
  assert.deepEqual([finish.done, finish.about], [0.2, false]);
});

test('joined crafts add up what they use', () => {
  const make = createPlanner(bookOf(usual)).plan([goal(10, 1), goal(4, 1)], [pile('you', [[2, 90]])]).find((s) => s.kind === 'make' && s.key === k(3));
  assert.ok(make?.kind === 'make');
  assert.deepEqual([make.quantity, make.uses], [5, [[k(2), 15]]]);
});

test('a recipe that is missing, or does not make what it is listed for, is left out', () => {
  const book = bookOf(usual);
  book.makes[k(4)] = [99, 1, 3];
  assert.deepEqual(createPlanner(book).waysOf(k(4)).map((r) => r.id), [3]);
  book.makes[k(4)] = [99];
  assert.deepEqual(run(book, [goal(4, 1)]), ['1 gather 4 x1']);
});

test('the same thing is gathered in one go, in the first stage that needs any', () => {
  // A chair needs planks, which take trunks two stages earlier, and a trunk of its own.
  const book = bookOf([recipe(1, [[2, 1]], [[1, 41]]), recipe(2, [[3, 1]], [[2, 1]]), recipe(3, [[10, 1]], [[3, 1], [1, 9]])]);
  assert.deepEqual(run(book, [goal(10, 1)]), ['1 gather 1 x50', '2 make 2 x1', '3 make 3 x1', '4 make 10 x1']);
  const [wood] = createPlanner(book).plan([goal(10, 1), goal(2, 1)], []);
  assert.deepEqual([wood?.quantity, wood?.shares.map((o) => [o.goal, o.quantity])], [91, [[k(10), 50], [k(2), 41]]]);
});

// Fish 8 need 10 bait 4 in each school. Bait is made from a log.
const fish: Source = { word: 'Fish', skill: 'Fishing', level: 1, trains: 'Fishing', main: true, average: 1, first: { how: 'bait', place: 'school', uses: [[k(4), 10]] } };
const pond = (...more: Recipe[]) => bookOf([recipe(1, [[4, 1]], [[2, 1]]), ...more], { sources: { [k(2)]: trunks, [k(8)]: fish } });

test('bait comes before the fish, and only ever enough for one school', () => {
  assert.deepEqual(run(pond(), [goal(8, 500)]), ['1 gather 2 x10', '2 make 4 x10', '3 gather 8 x500']);
  assert.deepEqual(run(pond(), [goal(8, 5)], [pile('you', [[4, 10]])]), ['1 gather 8 x5']);
  assert.deepEqual(run(pond(), [goal(8, 5)], [pile('Bank', [[4, 10]])]), ['1 collect 4 x10 from Bank', '2 gather 8 x5']);
  const meals = pond(recipe(2, [[3, 1]], [[8, 2]]), recipe(3, [[10, 1]], [[3, 1], [8, 1]]));
  assert.deepEqual(run(meals, [goal(10, 1)]), ['1 gather 2 x10', '2 make 4 x10', '3 gather 8 x3', '4 make 3 x1', '5 make 10 x1'], 'not again for a second craft');
  assert.deepEqual(run(pond(), [goal(8, 5)], [pile('you', [[8, 5]])]), [], 'and none when you have the fish');
});

test('every goal that needs the fish needs the bait too', () => {
  const steps = createPlanner(pond(recipe(2, [[3, 1]], [[8, 2]]))).plan([goal(8, 5), goal(3, 1)], []);
  assert.deepEqual(steps.map((s) => [say(s), s.shares.map((o) => o.quantity)]), [['1 gather 2 x10', [10, 10]], ['2 make 4 x10', [10, 10]], ['3 gather 8 x7', [5, 2]], ['4 make 3 x1', [1]]]);
});

test('bait made from the same fish does not go round in a circle', () => {
  const book = bookOf([recipe(1, [[4, 1]], [[8, 1]])], { sources: { [k(8)]: fish } });
  assert.deepEqual(run(book, [goal(8, 1)]), ['1 gather 4 x10', '2 gather 8 x1']);
  assert.deepEqual(run(book, [goal(4, 1)]), ['1 gather 8 x1', '2 make 4 x1']);
});

test("leftovers from a fish need a whole school's bait, not a share of it", () => {
  // Two fish make three meals. 29 meals leaves one over, which the chair uses.
  const steps = createPlanner(pond(recipe(2, [[3, 3]], [[8, 2]]), recipe(3, [[10, 1]], [[3, 1]]))).plan([goal(3, 29), goal(10, 1)], []);
  assert.deepEqual(steps.map((s) => [say(s), s.shares.find((o) => o.goal === k(10))?.quantity]), [['1 gather 2 x10', 10], ['2 make 4 x10', 10], ['3 gather 8 x20', 2], ['4 make 3 x30', 3], ['5 make 10 x1', 1]]);
});

test('having some of the bait only means getting the rest', () => {
  assert.deepEqual(run(pond(), [goal(8, 5)], [pile('you', [[4, 4]])]), ['1 gather 2 x6', '2 make 4 x6', '3 gather 8 x5']);
});

// Bulbs 11 give oil 12. They grow from wild seeds 13 or their own 14, with fertiliser 15 and water 16. Water is a bucket 17, filled.
// Big bulbs 21 only grow from their own seeds 24, and five bulb seeds make one of those. Each patch gives 7.5 seeds back.
const some = (average: number) => ({ average, sure: false });
const crop = (id: number, start: number, own: number, gives: Recipe['gives'], more: Partial<Recipe> = {}): Recipe =>
  ({ ...recipe(id, [], [[start, 5], [15, 3], [16, 1]]), word: 'Plant', skill: 'Farming', trains: 'Farming', gives, grow: { crop: k(own - 3), own: [k(own), 5], returns: 7.5, how: ['fertilise', 'water'] }, ...more });
const bulbs = crop(-1, 13, 14, { [k(14)]: some(7.5), [k(11)]: some(37.5), [k(12)]: some(1) }), bigBulbs = crop(-2, 24, 24, { [k(21)]: some(37.5), [k(22)]: some(1) });
const wildSeeds: Source = { ...trunks, word: 'Dig', found: { place: 'Wild Bulb', each: 5, sure: true } };
const farmOf = (...more: Recipe[]) => bookOf([bulbs, bigBulbs, recipe(20, [[24, 1]], [[14, 5]]), recipe(21, [[16, 1]], [[17, 1]], { word: 'Fill' }), recipe(22, [[17, 1]], [[3, 1]]), ...more],
  { sources: { [k(3)]: trunks, [k(13)]: wildSeeds, [k(15)]: trunks }, tiers: Object.fromEntries([3, 11, 12, 13, 14, 15, 16, 17, 21, 22, 24].map((i) => [k(i), 1])) });
const supplies: [number, number][] = [[15, 5000], [16, 5000]];
/** Like `say`, with the patches, rounds and seeds of each planting. */
const sayField = (s: Step) => [say(s), ...(s.field ? [`${s.field.count} patches`, ...(s.field.rounds > 1 ? [`${s.field.rounds} rounds`] : []), ...(s.kind === 'make' ? [s.uses.map(([u, n]) => `${u.slice(5)}x${n}`).join(' ')] : [])] : [])].join(', ');
const farmed = (goals: Goal[], has: [number, number][] = [], under: Coming[] = [], book = farmOf()) => createPlanner(book).plan(goals, [pile('you', has)], under).map(sayField);
const farmedSteps = (book: Book) => createPlanner(book).plan([goal(24, 25)], [pile('you', supplies)]);
/** A patch in the ground gives the crop and its seeds. */
const patch = (id: string, state: Coming['state'], uses: Recipe['uses'] = [], until: number | null = null): Coming[] =>
  [[11, 37.5], [14, 7.5]].map(([i, quantity]) => coming(state, i, quantity, { place: '', about: true, trains: 'Farming', until, patch: { id, recipe: -1, uses } }));

test('with nothing, wild seeds are gathered first, and everything else is ready before planting', () => {
  assert.deepEqual(farmed([goal(11, 300)]), ['1 gather 13 x40', '1 gather 3 x8', '2 make 17 x8', '3 make 16 x8', '3 gather 15 x24', '4 make 11 x300, 8 patches, 13x40 15x24 16x8']);
});

test('filling is sorted with gathering, and empty buckets are used before making more', () => {
  const steps = createPlanner(farmOf()).plan([goal(11, 300)], [pile('you', [[13, 40], [15, 24], [17, 5]])]);
  assert.deepEqual(steps.map(say), ['1 gather 3 x3', '2 make 17 x3', '3 make 16 x8', '4 make 11 x300']);
  const both = createPlanner(farmOf()).plan([goal(4, 1), goal(16, 1)], [pile('you', [[17, 1], [3, 1]])]);
  assert.deepEqual(both.map(say), ['1 gather 4 x1', '1 make 16 x1']);
});

test("the crop's own seeds are planted first, and wild seeds are gathered for the rest", () => {
  assert.deepEqual(farmed([goal(11, 300)], [...supplies, [14, 13]]), ['1 gather 13 x30', '1 make 11 x75, 2 patches, 14x10 15x6 16x2', '2 make 11 x225, 6 patches, 13x30 15x18 16x6']);
  assert.deepEqual(farmed([goal(11, 75)], [...supplies, [14, 5], [13, 5]]), ['1 make 11 x37, 1 patches, 14x5 15x3 16x1', '1 make 11 x37, 1 patches, 13x5 15x3 16x1'], 'two kinds of seed are two lines');
});

test('a crop without wild seeds is planted again, with fertiliser and water for every round', () => {
  assert.deepEqual(farmed([goal(21, 375)], [...supplies, [24, 5]]), ['1 make 21 x375, 10 patches, 5 rounds, 24x5 15x30 16x10']);
  assert.deepEqual(farmed([goal(21, 375)], [...supplies, [24, 50]]), ['1 make 21 x375, 10 patches, 24x50 15x30 16x10'], 'enough seeds is one round');
  assert.deepEqual(farmed([goal(21, 375)], [...supplies, [14, 90]]), ['1 make 24 x5', '2 make 21 x375, 10 patches, 5 rounds, 24x5 15x30 16x10'], 'none means making enough for one patch');
  assert.deepEqual(farmed([goal(21, 37)], [...supplies, [24, 3], [14, 90]]), ['1 make 24 x2', '2 make 21 x37, 1 patches, 24x5 15x3 16x1'], 'so does having too few');
});

test('two goals that need the same crop share its seeds', () => {
  const book = farmOf(recipe(30, [[10, 1]], [[21, 75]]), recipe(31, [[3, 1]], [[21, 75], [22, 1]]));
  const steps = createPlanner(book).plan([goal(21, 75), goal(10, 1)], [pile('you', [...supplies, [24, 5]])]);
  assert.deepEqual(steps.map(sayField), ['1 make 21 x150, 4 patches, 3 rounds, 24x5 15x12 16x4', '2 make 10 x1']);
  assert.deepEqual(steps[0].shares.map((s) => [s.goal, s.quantity, s.field?.count, s.field?.rounds]), [[k(21), 75, 2, 2], [k(10), 75, 2, 2]]);
  assert.deepEqual(farmed([goal(21, 75), goal(22, 1)], [...supplies, [24, 5]], [], book), ['1 make 21 x75, 2 patches, 2 rounds, 24x5 15x6 16x2', '2 make 22 x1, 1 patches, 24x5 15x3 16x1'], 'something else from them waits for the harvest');
});

test('seeds for a higher tier are grown too, from just enough for one patch', () => {
  assert.deepEqual(farmed([goal(24, 25)], supplies), ['1 gather 13 x20', '2 make 14 x30, 4 patches, 13x20 15x12 16x4', '3 make 24 x5', '4 make 24 x25, 8 patches, 5 rounds, 24x5 15x24 16x8']);
  assert.deepEqual(farmed([goal(24, 6)], [...supplies, [14, 30]]), ['1 make 24 x6'], 'unless there is enough to make them all');
  assert.deepEqual(farmed([goal(24, 50)], [...supplies, [24, 12]]), ['1 make 24 x52, 16 patches, 5 rounds, 24x10 15x48 16x16'], 'what the goal has already is planted');
  const steps = createPlanner(farmOf()).plan([goal(24, 50)], [pile('you', supplies), pile('Bank', [[24, 12]])]);
  assert.equal(say(steps[0]), '1 collect 24 x12 from Bank');
});

test('patches in the ground count, and each only once', () => {
  const ground = [...patch('a', 'wait', [], 900), ...patch('b', 'wait', [], 500), ...patch('c', 'ready'), ...patch('d', 'started', [[k(16), 1]]), ...patch('e', 'started', [[k(15), 3], [k(16), 1]])];
  assert.deepEqual(farmed([goal(11, 180)], [[16, 2], [15, 3]], ground), ['1 wait 11 x75 from , 2 patches', '1 collect 11 x37 from , 1 patches', '1 make 11 x37, 1 patches, 16x1', '1 make 11 x30, 1 patches, 15x3 16x1']);
  const steps = createPlanner(farmOf()).plan([goal(11, 180)], [], ground), [wait] = steps;
  assert.ok(wait?.kind === 'wait');
  assert.deepEqual([wait.until, wait.trains], [900, 'Farming'], 'all done when the last one is');
  assert.deepEqual(farmed([goal(11, 50)], supplies, patch('a', 'wait')), ['1 wait 11 x37 from , 1 patches', '1 gather 13 x5', '2 make 11 x37, 1 patches, 13x5 15x3 16x1'], 'the rest is planted');
  const mash = farmOf(recipe(30, [[10, 1]], [[11, 20]]));
  const [one] = createPlanner(mash).plan([goal(11, 10), goal(10, 1)], [], patch('a', 'wait'));
  assert.deepEqual([one.quantity, one.field?.count, one.shares.map((s) => [s.quantity, s.field?.count])], [30, 1, [[10, 1], [20, 1]]]);
});

test('two goals with a share in one patch only look after it once', () => {
  const mash = farmOf(recipe(30, [[10, 1]], [[11, 20]]));
  const steps = createPlanner(mash).plan([goal(11, 10), goal(10, 1), goal(14, 2)], [pile('Bank', [[16, 9]])], patch('a', 'started', [[k(16), 1]]));
  assert.deepEqual(steps.map(say), ['1 collect 16 x1 from Bank', '2 make 11 x30', '3 make 10 x1']);
  assert.deepEqual(steps.map((s) => s.shares.length), [3, 3, 1]);
});

test('seeds from the harvest are planted again, without a second line for the same patch', () => {
  const big = patch('a', 'wait').map((c) => ({ ...c, key: c.key === k(11) ? k(21) : k(24), patch: { ...c.patch!, recipe: -2 } }));
  assert.deepEqual(farmed([goal(21, 300)], supplies, big), ['1 wait 21 x37 from , 1 patches', '2 make 21 x262, 7 patches, 4 rounds, 24x5 15x21 16x7']);
  assert.deepEqual(farmed([goal(22, 1)], supplies, big), ['1 wait 24 x5 from , 1 patches', '2 make 22 x1, 1 patches, 24x5 15x3 16x1'], 'but it says what to wait for when nothing else does');
});

test('patches are whole for each goal, with everything that goes on them', () => {
  const steps = createPlanner(farmOf()).plan([goal(22, 5), goal(21, 150)], [pile('you', [...supplies, [14, 90]])]);
  const filtered = steps.flatMap((s) => s.shares.filter((o) => o.goal === k(21)).map((o) => [o.field?.count, o.uses.map(([, n]) => n).join()]));
  assert.deepEqual(filtered, [[undefined, '25'], [1, '5,3,1'], [4, '5,12,4']], 'the seeds to start with are the same for any number of patches');
});

test('seeds from an earlier harvest are grown on, and ones that hardly multiply are made', () => {
  assert.deepEqual(farmed([goal(21, 37), goal(24, 25)], [...supplies, [14, 90]]), ['1 make 24 x5', '2 make 21 x37, 1 patches, 24x5 15x3 16x1', '3 make 24 x25, 8 patches, 5 rounds, 24x5 15x24 16x8']);
  const poor = { ...bigBulbs, grow: { ...bigBulbs.grow!, returns: 5.5 } };
  assert.equal(say(farmedSteps(bookOf([poor, recipe(20, [[24, 1]], [[14, 5]])], { sources: { [k(14)]: trunks } })).at(-1)!), '2 make 24 x25');
});
