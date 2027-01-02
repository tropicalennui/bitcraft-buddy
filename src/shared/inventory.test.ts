import test from 'node:test';
import assert from 'node:assert/strict';
import type { Place } from './model.ts';
import { ago, byRegion, clockTime, findItems, nextOrder, placeLabel, readPrefs, regionsOf, setRegion, sorted, tracked, type Order, timeLeft } from './inventory.ts';

const stack = (name: string, quantity: number, id = 1, type: 'Item' | 'Cargo' = 'Item') => ({ type, id, name, quantity });
const place = (id: string, group: Place['group'], items = [stack('Rough Wood Log', 5)], region = 4): Place => ({ id, group, name: id, region, items });

test('each sort button goes through two orders, then off', () => {
  const run = (cycle: 'name' | 'amount', from: Order) => [1, 2, 3].reduce<Order[]>((all) => [...all, nextOrder(cycle, all.at(-1)!)], [from]).slice(1);
  assert.deepEqual(run('name', 'none'), ['az', 'za', 'none']);
  assert.deepEqual(run('amount', 'none'), ['most', 'least', 'none']);
  assert.equal(nextOrder('amount', 'za'), 'most');
  assert.equal(nextOrder('name', 'least'), 'az');
});

test('sorting leaves the original order alone', () => {
  const items = [stack('Stick', 3), stack('Pitch', 9), stack('Honey', 3)];
  const names = (o: Order) => sorted(items, o).map((i) => i.name).join();
  assert.equal(names('az'), 'Honey,Pitch,Stick');
  assert.equal(names('za'), 'Stick,Pitch,Honey');
  assert.equal(names('most'), 'Pitch,Honey,Stick');
  assert.equal(names('least'), 'Honey,Stick,Pitch');
  assert.equal(names('none'), 'Stick,Pitch,Honey');
});

test('search totals an item across places, and keeps items and cargo apart', () => {
  const hits = findItems([place('pockets', 'you'), place('bank', 'bank', [stack('Rough Wood Log', 30), stack('Rough Wood Log', 2, 1, 'Cargo')])], ' wood ');
  assert.deepEqual(hits.map((h) => [h.type, h.quantity, h.at.length]), [['Item', 35, 2], ['Cargo', 2, 1]]);
});

test('banks only show their region when there is more than one', () => {
  const [a, b] = [place('Bank', 'bank', [], 4), place('Bank', 'bank', [], 9)];
  assert.equal(placeLabel(a, [a]), 'Bank');
  assert.equal(placeLabel(a, [a, b]), 'Bank, Region 4');
});

test('damaged settings fall back to safe ones', () => {
  assert.deepEqual(readPrefs({ sort: 'constructor', own: { a: 'za', b: 'nope', '<x>': 'az' }, off: ['bank', 'you', 'moon'], textSize: 900, recipes: { 'Item:5': 7, 'Cargo:5': '7', 'Thing:5': 7, 'Item:x': 7 }, hide: 'yes' }),
    { sort: 'none', own: { a: 'za' }, off: ['bank'], textSize: 24, regions: [], claims: [], skip: [], recipes: { 'Item:5': 7 }, hide: false });
  assert.deepEqual([readPrefs(null).textSize, readPrefs({ hide: true }).hide], [17, true]);
});

test('ages read naturally', () => {
  assert.deepEqual([0, 1000, 59_000, 60_000, 7_200_000, 200_000_000].map(ago), ['just now', '1 second ago', '59 seconds ago', '1 minute ago', '2 hours ago', '2 days ago']);
});

test('a time says the day only when that was not today', () => {
  const at = new Date(2027, 2, 9, 17, 45, 30).getTime();
  assert.equal(clockTime(at, at + 60_000), 'at 17:45');
  assert.equal(clockTime(at, new Date(2027, 2, 9, 23, 59, 59).getTime()), 'at 17:45', 'the same words all day');
  assert.equal(clockTime(at, new Date(2027, 2, 10).getTime()), 'at 17:45 on 9 March');
  assert.equal(clockTime(at, new Date(2027, 3, 9, 17, 45).getTime()), 'at 17:45 on 9 March', 'the same day of another month');
  assert.equal(clockTime(new Date(2027, 2, 9, 0, 5).getTime(), at), 'at 00:05');
});

test('regions and claims decide what shows', () => {
  const hollow = { id: '8', name: 'Maple Hollow', region: 9 }, items = [{ type: 'Item' as const, id: 1, name: 'Stick', quantity: 1 }];
  const places: Place[] = [
    { id: '1', group: 'you', name: 'Pockets', region: 4, items },
    { id: '2', group: 'bank', name: 'Regional Bank', region: 4, items },
    { id: '3', group: 'bank', name: 'Regional Bank', region: 9, items },
    { id: '4', group: 'claim', name: 'Ores', region: 9, items, claim: hollow },
    { id: '5', group: 'ride', name: 'Cart (I)', region: 4, items },
    { id: '6', group: 'house', name: 'Chest', region: 12, items: [] },
  ];
  const ids = (prefs: object, here: number | null = null) => tracked({ places, player: { id: '1', name: 'Mosswick', region: here, online: null, lastActive: null } }, readPrefs(prefs)).map((p) => p.id).join('');
  assert.equal(ids({}), '12356');
  assert.equal(ids({ claims: [hollow] }), '123456');
  assert.equal(ids({ claims: [hollow], regions: [4] }), '125');
  assert.equal(ids({ claims: [hollow], regions: [9] }), '1345');
  assert.equal(ids({ claims: [hollow], regions: [4] }, 9), '12345', 'where you are always shows');
  assert.deepEqual(regionsOf(places).map((r) => [r.region, r.has.join()]), [[4, 'bank'], [9, 'bank,claim']]);
  assert.deepEqual([setRegion([4], 9, true), setRegion([4, 9], 4, false), setRegion([4], 4, false)], [[4, 9], [9], [4]]);
  assert.equal(placeLabel(places[3], places), 'Ores, Maple Hollow');
  assert.deepEqual(readPrefs({ claims: [hollow, hollow, { id: 'x', name: 'y' }, null], skip: ['5', 'no'], regions: [9, '4', 9] }), { ...readPrefs({}), claims: [hollow], skip: ['5'], regions: [9] });
});

test('claims are split by region, and nothing is hidden when the region is not known', () => {
  const [a, b, c] = [{ id: '1', name: 'Mapleton', region: 4 }, { id: '2', name: 'Maple Hollow', region: 9 }, { id: '3', name: 'Mapledale', region: null }];
  assert.deepEqual(byRegion([a, b, c], [4]), { near: [a, c], far: [b] });
  assert.deepEqual(byRegion([a, b, c], [4, 9]), { near: [a, b, c], far: [] });
  assert.deepEqual(byRegion([a, b, c], []), { near: [a, b, c], far: [] });
});

test('time left is rounded up, so nothing is ready later than it says', () => {
  assert.deepEqual([-5, 1, 30_000, 61_000, 3_600_000, 5_430_000, 360_000_000].map(timeLeft), ['almost done', '00:00:01 left', '00:00:30 left', '00:01:01 left', '01:00:00 left', '01:30:30 left', '100:00:00 left']);
});

test('settings that are far too long are cut short, and strange claims are left out', () => {
  const many = <T>(n: number, make: (i: number) => T) => Array.from({ length: n }, (_, i) => make(i));
  const p = readPrefs({
    own: Object.fromEntries(many(600, (i) => [`a${i}`, 'az'])), recipes: Object.fromEntries(many(2100, (i) => [`Item:${i}`, i])),
    regions: many(60, (i) => 59 - i), skip: many(1100, String), claims: many(12, (i) => ({ id: String(i), name: 'Hollow', region: 4 })),
  });
  assert.deepEqual([Object.keys(p.own).length, Object.keys(p.recipes).length, p.regions.length, p.skip.length, p.claims.length], [500, 2000, 50, 1000, 10]);
  assert.deepEqual([p.regions[0], p.regions[49]], [0, 49]);
  const claims = [{ id: '1', name: '' }, { id: '2', name: 'x'.repeat(101) }, { id: 3, name: 'Hollow' }, { id: '4', name: 'Old', region: 4 }, { id: '5', name: 'Far', region: 5000 }, { id: '4', name: 'New', region: 4 }];
  assert.deepEqual(readPrefs({ claims }).claims, [{ id: '4', name: 'New', region: 4 }, { id: '5', name: 'Far', region: null }]);
  assert.deepEqual(readPrefs({ own: 'az', off: 'bank', textSize: '20', regions: 4, skip: {}, recipes: null, claims: 'x' }), readPrefs({}));
  assert.equal(readPrefs({ textSize: 1 }).textSize, 14);
  assert.deepEqual(readPrefs({ recipes: { 'Item:5': 2 ** 53 } }).recipes, {}, 'a number too big to be exact');
});
