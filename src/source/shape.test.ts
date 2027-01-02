import test from 'node:test';
import assert from 'node:assert/strict';
import { toClaimPlaces, toHousePlaces, toLocation, toPersonalPlaces, toPlayers } from './shape.ts';

// All made up. The IDs are deliberately too big for a normal JavaScript number.
const player = { entity_id: '9007199254740993001', username: 'Mosswick', region: 4, signed_in: true, last_active_timestamp: 1700000000 };
const bag = (category: string, name: string, items: unknown[] = [], n = 1) => ({ category, name, nickname: null, entity_id: `900719925474099400${n}`, items });
const nameOf = (type: string, id: number) => `${type} ${id}`;
const log = { item_id: 7, item_type: 'Item', quantity: 12 };

test('big IDs survive unchanged, and numeric ones are refused', () => {
  assert.equal(toPlayers([player])[0].id, '9007199254740993001');
  assert.throws(() => toPlayers([{ ...player, entity_id: 42 }]));
});

test('places are grouped and named', () => {
  const { places, wallet, toolbelt } = toPersonalPlaces({ player, inventories: [
    bag('pockets', 'Pockets', [log, { ...log, quantity: 0 }], 1), bag('bank', 'Regional Bank (9)', [], 2),
    bag('wagon', "Mosswick's Cart (I)", [], 3), bag('toolbelt', 'Toolbelt', [log], 4), bag('wallet', 'Wallet', [log], 5),
  ] }, nameOf);
  assert.deepEqual(places.map((p) => [p.group, p.name, p.region]), [['you', 'Pockets', 4], ['bank', 'Regional Bank', 9], ['ride', 'Cart (I)', 4]]);
  assert.deepEqual([wallet.length, toolbelt?.length], [1, 1]);
  assert.deepEqual(places[0].items, [{ type: 'Item', id: 7, name: 'Item 7', quantity: 12 }]);
});

test("a toolbelt that isn't there isn't an empty one", () => {
  const belt = (...more: object[]) => toPersonalPlaces({ player, inventories: [bag('pockets', 'Pockets', [], 1), ...more] }, nameOf).toolbelt;
  assert.deepEqual([belt(), belt(bag('toolbelt', 'Toolbelt', [], 2))], [null, []]);
});

test('an incomplete answer is an error, never an empty inventory', () => {
  assert.throws(() => toPersonalPlaces({ player }, nameOf));
  assert.throws(() => toPersonalPlaces({ player, inventories: [] }, nameOf), /without pockets/);
  assert.throws(() => toPersonalPlaces({ player, inventories: [bag('pockets', 'Pockets', [{ ...log, quantity: null }])] }, nameOf));
  assert.throws(() => toPersonalPlaces({ player, inventories: [bag('pockets', 'Pockets', [{ ...log, item_type: 'Mystery' }])] }, nameOf));
  assert.throws(() => toHousePlaces({ status: 'loading' }, nameOf));
});

test('house storage, and having no house', () => {
  assert.deepEqual(toHousePlaces({ status: 'noHouse', house: null, buildings: [] }, nameOf), { region: null, places: [] });
  const house = { entity_id: '9007199254740995001', name: 'Home', region: 4 };
  const buildings = [{ entity_id: '9007199254740995002', name: 'Chest', nickname: null, items: [log] }, { entity_id: '9007199254740995003', name: 'Chest', nickname: 'Gems', items: [] }];
  assert.deepEqual(toHousePlaces({ status: 'ok', house, buildings }, nameOf).places.map((p) => p.name), ['Chest', 'Gems']);
});

test('claim storage keeps the claim with each place', () => {
  const claim = { entity_id: '9007199254740998001', name: 'Maple Hollow', region: 4 };
  const building = { entity_id: '9007199254740998002', name: 'Chest', nickname: 'Ores', items: [log, log] };
  const [ores] = toClaimPlaces({ claim, dimensions: [{ kind: 'overworld', buildings: [building] }] }, nameOf);
  assert.deepEqual([ores.name, ores.claim?.name, ores.region, ores.items.length, ores.items[0].quantity], ['Ores', 'Maple Hollow', 4, 1, 24]);
  assert.throws(() => toClaimPlaces({ claim }, nameOf));
});

test('location, outdoors, indoors and unknown', () => {
  const position = { tile_x: 10032, tile_z: 15361, dimension: 1, timestamp_ms: 1700000000000 };
  assert.deepEqual(toLocation({ region: 4, claim: { name: 'Maple Hollow' }, position }), { region: 4, claim: 'Maple Hollow', north: 5120, east: 3344, movedAt: 1700000000000 });
  assert.equal(toLocation({ region: 4, claim: null, position: { ...position, dimension: 77 } }).north, null);
  assert.equal(toLocation({ region: 4, claim: null, position: null }).movedAt, null);
  assert.throws(() => toLocation({ region: 4, claim: null, position: {} }));
});
