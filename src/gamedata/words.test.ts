import test from 'node:test';
import assert from 'node:assert/strict';
import { craftWord, gatherWord } from './words.ts';

test("gathering only uses words we've chosen, and Gather for the rest", () => {
  assert.deepEqual(['Chop', 'Mine', 'Chip', 'Dig', 'Dig Up', 'Fish', 'Net Fish', 'Catch'].map(gatherWord), ['Chop', 'Mine', 'Mine', 'Dig', 'Dig', 'Fish', 'Fish', 'Catch']);
  assert.deepEqual(['Collect', 'Collect Fruit', 'Use Sawmill', 'Harvest', 'constructor', undefined].map(gatherWord), Array(6).fill('Gather'));
});

test('crafts by hand are Cook at a Cooking Station, Fill at a Well, and Craft anywhere else', () => {
  const byHand = { unpacks: false, passive: false };
  assert.deepEqual(['Cooking Station', 'Well', 'Smithing Station', 'Loom', undefined].map((s) => craftWord(s, byHand)), ['Cook', 'Fill', 'Craft', 'Craft', 'Craft']);
  assert.equal(craftWord('Cooking Station', { unpacks: true, passive: false }), 'Unpack');
});

test('crafts that run by themselves go by their station, and a new one says Craft', () => {
  const alone = { unpacks: false, passive: true };
  assert.deepEqual(['Smelter', 'Oven', 'Kiln', 'Loom', 'Tanning Tub', 'Animal Hutch', 'Farming Field', 'Cask'].map((s) => craftWord(s, alone)), ['Smelt', 'Bake', 'Fire', 'Weave', 'Tan', 'Breed', 'Grow', 'Brew']);
  assert.deepEqual(['Orchard', 'Maple Tree Orchard', 'Apiary', 'Moon Press', 'constructor', undefined].map((s) => craftWord(s, alone)), ['Fertilise', 'Fertilise', 'Smoke', 'Craft', 'Craft', 'Craft']);
});
