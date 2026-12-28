import test from 'node:test';
import assert from 'node:assert/strict';
import { catalogue, slim } from './items.ts';

const row = (id: number, name: string, tier: number, rarity: string, compendium_entry?: boolean) => ({ id, name, tier, rarity, ...(compendium_entry === undefined ? {} : { compendium_entry }) });
const items = catalogue({
  Item: slim([
    row(1, 'Rough Axe', 1, 'Rare', true), row(2, 'Rough Axe', 1, 'Common', true), row(3, 'Rough Axe Output', 1, 'Common', false),
    row(4, 'Handle for an axe', -1, 'Default', true), row(5, ' Axe Head', 2, 'Common', true),
  ]),
  Cargo: slim([row(1, 'Axe Package', 3, 'Common')]),
});

test('search puts names that start with the text first, and leaves out internal items', () => {
  assert.deepEqual(items.search(' AXE ').map((i) => i.name), ['Axe Head', 'Axe Package', 'Handle for an axe', 'Rough Axe', 'Rough Axe']);
  assert.deepEqual(items.search('rough').map((i) => i.rarity), ['Common', 'Rare']);
  assert.equal(items.search('axe', 2).length, 2);
  assert.deepEqual([items.search(' '), items.search('sword')], [[], []]);
});

test('items and cargo with the same number stay apart', () => {
  assert.equal(items.find('Item', 1)?.name, 'Rough Axe');
  assert.equal(items.find('Cargo', 1)?.name, 'Axe Package');
  assert.equal(items.find('Cargo', 2), null);
  assert.equal(items.find('Item', 4)?.rarity, 'Common');
});

test("internal items can't be goals, but still have a name", () => {
  assert.equal(items.find('Item', 3), null);
  assert.equal(items.nameOf('Item', 3), 'Rough Axe Output');
  assert.equal(items.nameOf('Cargo', 99), 'Unknown cargo 99');
});

test('game data in a shape we do not know is refused', () => {
  assert.throws(() => slim([]));
  assert.throws(() => slim([{ id: 1, name: 'Axe' }]));
});
