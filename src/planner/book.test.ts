import test from 'node:test';
import assert from 'node:assert/strict';
import { simplest, type Able, type Book, type Key, type Recipe, type Source } from './book.ts';

const k = (id: number): Key => `Item:${id}`;
const recipe = (id: number, gives: [number, number][], uses: [number, number][], more: Partial<Recipe> = {}): Recipe =>
  ({ id, word: 'Craft', skill: '', level: 1, trains: '', uses: uses.map(([i, n]) => [k(i), n]), gives: Object.fromEntries(gives.map(([i, n]) => [k(i), { average: n, sure: true }])), unpacks: false, learn: [], ...more });
const source = (average: number, main = true): Source => ({ word: 'Gather', skill: '', level: 1, trains: '', main, average });
/** Things 1 to 6. Thing 1 can always be gathered, one at a time. */
function bookOf(recipes: Recipe[], more: Partial<Book> = {}): Book {
  const makes: Book['makes'] = {};
  for (const r of recipes) for (const g of Object.keys(r.gives) as Key[]) (makes[g] ??= []).push(r.id);
  return { recipes: Object.fromEntries(recipes.map((r) => [r.id, r])), makes, crafts: {}, skills: {}, tools: [], sources: { [k(1)]: source(1) }, tiers: Object.fromEntries([1, 2, 3, 4, 5, 6].map((i) => [k(i), 0])), currency: [], knowledge: {}, patches: {}, ...more };
}
const chosen = (book: Book, able?: Able) => Object.fromEntries([...simplest(book, able).recipe].map(([key, id]) => [key.slice(5), id]));

test('how hard things are to get starts with gathering, hunting, tokens and the unknown', () => {
  const { effort, recipe: none } = simplest(bookOf([], { sources: { [k(1)]: source(2), [k(2)]: source(0, false), [k(3)]: source(1) }, currency: [k(3)], tiers: { [k(1)]: 0, [k(2)]: 1, [k(3)]: 2, [k(4)]: 1 } }));
  assert.deepEqual([...effort], [[k(1), 0.5], [k(2), 600], [k(3), 5000], [k(4), 300_000]]);
  assert.equal(none.size, 0);
});

test('the recipe that takes the least wins, counting how many it makes', () => {
  assert.deepEqual(chosen(bookOf([recipe(1, [[2, 1]], [[1, 9]]), recipe(2, [[2, 1]], [[1, 2]])])), { 2: 2 });
  assert.deepEqual(chosen(bookOf([recipe(1, [[2, 10]], [[1, 9]]), recipe(2, [[2, 1]], [[1, 2]])])), { 2: 1 });
  assert.equal(simplest(bookOf([recipe(1, [[2, 10]], [[1, 5]])])).effort.get(k(2)), 1);
});

test('things made in several steps are worked out whatever order the recipes are in', () => {
  assert.deepEqual(chosen(bookOf([recipe(1, [[4, 1]], [[3, 1]]), recipe(2, [[3, 1]], [[2, 1]]), recipe(3, [[2, 1]], [[1, 1]])])), { 2: 3, 3: 2, 4: 1 });
});

test('what a place is for is gathered, but a lucky extra is made when that is simpler', () => {
  const recipes = [recipe(1, [[2, 1]], [[1, 1]])];
  assert.deepEqual(chosen(bookOf(recipes, { sources: { [k(1)]: source(1), [k(2)]: source(0.001) } })), {});
  assert.deepEqual(chosen(bookOf(recipes, { sources: { [k(1)]: source(1), [k(2)]: source(0.001, false) } })), { 2: 1 });
});

test('opening packages is never the simplest way', () => {
  assert.deepEqual(chosen(bookOf([recipe(1, [[2, 100]], [[1, 1]], { unpacks: true }), recipe(2, [[2, 1]], [[1, 50]])])), { 2: 2 });
});

test("recipes you can't make come after ones you can, and the developers' own after both", () => {
  const book = bookOf([recipe(1, [[2, 1]], [[1, 1]], { never: true }), recipe(2, [[2, 1]], [[1, 5]]), recipe(3, [[2, 1]], [[1, 90]])]);
  const able = (...cannot: number[]): Able => ({ last: () => false, can: (r) => !cannot.includes(r.id) });
  assert.deepEqual([chosen(book), chosen(book, able(2)), chosen(book, able(2, 3))], [{ 2: 2 }, { 2: 3 }, { 2: 2 }]);
  assert.deepEqual(chosen(bookOf([recipe(1, [[2, 1]], [[1, 1]], { never: true })])), { 2: 1 }, 'but one is used when there is nothing else');
});

test('following the recipes never goes round in a circle', () => {
  // 2 and 3 make each other, and more comes back each time. Only 1 gets you started.
  const book = bookOf([recipe(1, [[2, 1]], [[1, 50]]), recipe(2, [[3, 9]], [[2, 1]]), recipe(3, [[2, 9]], [[3, 1]])]);
  assert.deepEqual(chosen(book), { 2: 1, 3: 2 });
});
