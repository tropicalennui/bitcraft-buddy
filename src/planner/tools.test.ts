import test from 'node:test';
import assert from 'node:assert/strict';
import type { Key, Recipe, Tool } from './book.ts';
import { bestOf, madeFrom, takesOff, toolFor, type Kit } from './tools.ts';

// Demo tools: three axes, and a saw.
const axe = (id: number, level: number, needs: number): Tool => ({ key: `Item:${id}`, kind: 1, level, skill: 'Forestry', needs });
const tools = [axe(1, 1, 1), axe(3, 3, 20), axe(4, 4, 30), { ...axe(9, 1, 1), kind: 2, skill: 'Carpentry' }];
const kit = (belt: Key[], rest: Kit['rest'] = []): Kit => ({ belt, rest });
const get = (k: Kit, Forestry = 50) => toolFor([1, 3], tools, k, { Forestry })?.tool;

test('the one on your toolbelt has to be good enough', () => {
  assert.deepEqual([get(kit(['Item:3'])), get(kit(['Item:4']))], [null, null]);
  assert.deepEqual([get(kit([])), get(kit(['Item:1', 'Item:9']))], [{ key: 'Item:3' }, { key: 'Item:3' }], 'the lowest that will do');
  assert.equal(toolFor([7, 1], tools, kit([]), {}), null, 'a kind nobody has is left alone');
});

test('a good enough one somewhere else says where, nearest first', () => {
  const bank = { key: 'Item:3' as const, at: 'Bank' }, cart = { key: 'Item:4' as const, at: 'Cart' };
  assert.deepEqual([get(kit(['Item:1'], [cart, bank])), get(kit([], [{ key: 'Item:1', at: 'Pockets' }, bank]))], [cart, bank]);
});

test("one your skill is too low for doesn't count", () => {
  assert.deepEqual(get(kit(['Item:4'], [{ key: 'Item:4', at: 'Bank' }]), 25), { key: 'Item:3' });
  // Too low for any of them: the skill is what's missing, not a tool that's there already.
  assert.deepEqual(toolFor([1, 3], tools, kit(['Item:3']), { Forestry: 12 }), { skill: ['Forestry', 20], tool: null });
  assert.equal(toolFor([1, 3], tools, kit(['Item:4']), undefined)?.tool, null, "levels that aren't known stop nothing");
});

test('the best of each kind counts wherever it is', () => {
  const all = kit(['Item:1', 'Item:9'], [{ key: 'Item:4', at: 'Bank' }, { key: 'Item:3', at: 'Bank' }]);
  assert.deepEqual([...bestOf(tools, all, { Forestry: 50 })].sort(), [[1, 4], [2, 1]]);
  assert.deepEqual([...bestOf(tools, all, { Forestry: 25 })].sort(), [[1, 3], [2, 1]]);
});

test('a better tool is made from the one on your toolbelt, unless the craft needs that there', () => {
  const from = (id: number, used: number, made: number, tool?: [number, number]): Recipe => ({
    id, word: 'Craft', skill: '', level: 0, trains: '', uses: [[`Item:${used}`, 1]], gives: { [`Item:${made}`]: { average: 1, sure: true } }, unpacks: false, learn: [], ...(tool && { tool }),
  });
  const all = [...tools, axe(13, 3, 20), axe(14, 4, 30)], up = from(1, 3, 4, [2, 1]);
  assert.deepEqual([takesOff(up, 'Item:3', all), takesOff({ ...up, tool: [1, 3] }, 'Item:3', all), takesOff(from(2, 3, 50), 'Item:3', all), takesOff(from(2, 50, 4), 'Item:50', all)], [true, false, false, false]);
  // 13 and 14 are the same axes in a better rarity, and 24 is better still. Making one sometimes gives the next rarity, but nobody can count on that.
  const lucky = (r: Recipe, key: Key): Recipe => ({ ...r, gives: { ...r.gives, [key]: { average: 0.3, sure: false } } }), better = [axe(24, 4, 30), ...all].reverse();
  better.unshift(better.pop()!);
  const recipes = { 1: lucky(up, 'Item:14'), 2: lucky(from(2, 13, 14), 'Item:24'), 3: from(3, 1, 3), 4: from(4, 1, 13) }, makes = { 'Item:4': [1], 'Item:14': [1, 2], 'Item:24': [2], 'Item:3': [3], 'Item:13': [4] };
  const start = (...belt: Key[]) => madeFrom(belt, 'Item:4', { recipes, makes, tools: better });
  assert.deepEqual([start('Item:3'), start('Item:13'), start('Item:1'), start()], ['Item:4', 'Item:14', 'Item:4', 'Item:4']);
});
