import test from 'node:test';
import assert from 'node:assert/strict';
import type { Claim, Player } from '../shared/model.ts';
import { createFollow, type Extras, type News } from './follow.ts';
import { GLOBAL, type Row, type Tables, type Watch } from './mirror.ts';
import type { Facts } from './rows.ts';

// All made up.
const me = '9007199254740993001', mosswick: Player = { id: me, name: 'Mosswick', region: null, online: null, lastActive: 7 };
const maple: Claim = { id: '70', name: 'Mapleton', region: 4 }, oak: Claim = { id: '71', name: 'Oakrest', region: 9 };
const pocket = (...things: [number, number, number?][]) => things.map(([id, n, type = 0]) => [6000, [0, [id, n, [type, []], [1, []]]], false]).concat([[6000, [1, []], false]] as never);
const inv = (entity_id: string, owner: string | 0, pockets: unknown, more: Row = {}): Row => ({ entity_id, pockets, inventory_index: 0, cargo_index: 0, owner_entity_id: owner, player_owner_entity_id: 0, ...more });
const built = (entity_id: string, kind: number, claim: string | 0 = 0): Row => ({ entity_id, claim_entity_id: claim, building_description_id: kind });
const facts: Facts = {
  nameOf: (type, id) => `${type} ${id}`, skill: (id) => (id === 5 ? 'Mining' : null),
  building: (id) => ({ 1: { name: 'Chest', stores: true }, 2: { name: 'Settlement Stash', stores: false }, 3: { name: 'Kiln', stores: false } })[id] ?? null,
  craft: (id) => (id === 8 ? { actions: 50, gives: [{ type: 'Item', id: 5, name: 'Item 5', quantity: 2 }] } : null),
};
const region = (): Tables => ({
  equipment_state: [{ equipment_slots: [] }], experience_state: [{ entity_id: me, experience_stacks: [[5, 1300], [99, 800]] }], passive_craft_state: [], progressive_action_state: [], signed_in_player_state: [{ entity_id: me }],
  deployable_collectible_state: [], deployable_state_v2: [], building_state: [], building_nickname_state: [], claim_state: [],
  inventory_state: [inv('1', me, pocket([5, 3], [5, 4], [5, 1, 1])), inv('2', me, pocket([6, 1]), { inventory_index: 1 }), inv('3', me, pocket([7, 90]), { inventory_index: 2 }), inv('9', me, pocket([8, 1]), { inventory_index: -1 }), inv('4', 0, pocket([5, 20]), { player_owner_entity_id: me })],
});
const at = (region_id: number, home: number | null = null): Tables => ({
  user_region_state: [{ identity: 'x', region_id }], player_housing_state: home === null ? [] : [{ entity_id: me, region_index: home, network_entity_id: '60' }],
});

function rig(t: { after(f: () => void): void; mock: { method: typeof import('node:test').mock.method } }, claims: Claim[] = [], extras: Partial<Extras> = {}) {
  t.mock.method(console, 'warn', () => {});
  const open = new Map<number, { ask: (known: Tables) => string[]; report: (tables: Tables | null) => void }>(), log: string[] = [], heard: (News | null)[] = [];
  const watch: Watch = (region, ask, report) => {
    log.push(`+${region}`);
    open.set(region, { ask, report });
    return () => { log.push(`-${region}`); open.delete(region); };
  };
  const stop = createFollow(watch, { facts: async () => facts, gone: async (ids) => ids, ...extras })(mosswick, claims, (n) => heard.push(n));
  t.after(stop);
  const settle = async () => { for (let i = 0; i < 20; i++) await new Promise((r) => setImmediate(r)); await new Promise((r) => setTimeout(r, 5)); };
  const say = async (region: number, tables: Tables | null) => { open.get(region)!.report(tables); await settle(); };
  return { open, log, heard, say, stop, asks: (region: number, known: Tables = {}) => open.get(region)!.ask(known).join('\n') };
}
const shown = (n: News | null | undefined) => n?.snapshot.places.map((p) => [p.group, p.name, p.region, p.items.map((i) => `${i.quantity} ${i.name}`).join()]);

test('finds the region first, then everything in it', async (t) => {
  const r = rig(t);
  assert.deepEqual(r.log, ['+0']);
  await r.say(GLOBAL, at(4));
  assert.deepEqual([r.log, r.heard], [['+0', '+4'], []], "still waiting isn't the same as having nothing");
  await r.say(4, region());
  const [n] = r.heard;
  assert.deepEqual(shown(n), [['you', 'Pockets', 4, '7 Item 5,1 Cargo 5'], ['bank', 'Regional Bank', 4, '20 Item 5']]);
  const s = n!.snapshot;
  assert.deepEqual([s.toolbelt?.[0].id, s.wallet[0].quantity, s.player, s.skills, s.gone], [6, 90, { ...mosswick, region: 4, online: true }, { Mining: 3 }, []]);
});

test("a toolbelt that isn't there isn't an empty one", async (t) => {
  const r = rig(t), all = region();
  await r.say(GLOBAL, at(4));
  await r.say(4, { ...all, inventory_state: all.inventory_state!.filter((i) => i.inventory_index !== 1) });
  assert.equal(r.heard.at(-1)?.snapshot.toolbelt, null);
});

test('what you have out travels with you, and something put away is empty', async (t) => {
  const r = rig(t), tables = region();
  tables.deployable_collectible_state = [{ deployable_entity_id: '20' }, { deployable_entity_id: '21' }, { deployable_entity_id: '22' }];
  tables.deployable_state_v2 = [{ entity_id: '20', nickname: "Mosswick's Cart (I)" }, { entity_id: '21', nickname: 'Old Raft' }];
  tables.inventory_state!.push(inv('30', '20', pocket([5, 2])));
  await r.say(GLOBAL, at(4));
  await r.say(4, tables);
  assert.deepEqual(shown(r.heard[0])!.slice(1, 4), [['ride', 'Cart (I)', 4, '2 Item 5'], ['ride', 'Old Raft', 4, ''], ['ride', 'Deployable', 4, '']]);
  assert.deepEqual(r.heard[0]!.snapshot.places.slice(1, 3).map((p) => p.id), ['30', '21'], 'the same IDs as in a refresh');
});

test('a house in another region is followed there, and only its storage and bank are', async (t) => {
  const r = rig(t), rooms = { dimension_description_state: [{ dimension_id: 300 }] };
  await r.say(GLOBAL, at(4, 9));
  assert.deepEqual(r.log, ['+0', '+4', '+9']);
  assert.match(r.asks(9), /dimension_network_entity_id = 60$/);
  assert.equal(r.asks(9, rooms).match(/l\.dimension = 300/g)?.length, 3);
  assert.doesNotMatch(r.asks(4), /dimension/);
  await r.say(4, region());
  assert.deepEqual(r.heard, [], 'nothing until both have answered');
  await r.say(9, {
    ...rooms, building_state: [built('40', 1), built('41', 1), built('42', 3)], building_nickname_state: [{ entity_id: '41', nickname: 'Seeds' }],
    inventory_state: [inv('50', '40', pocket([5, 6])), inv('51', '41', pocket()), inv('52', '42', pocket([5, 1])), inv('53', 0, pocket([6, 2]), { player_owner_entity_id: me })],
  });
  assert.deepEqual(shown(r.heard[0])!.slice(2), [['bank', 'Regional Bank', 9, '2 Item 6'], ['house', 'Chest', 9, '6 Item 5'], ['house', 'Seeds', 9, '']]);
});

test('claims are only asked for where you are, and travelling switches by itself', async (t) => {
  const r = rig(t, [maple, oak]), here = region();
  here.claim_state = [{ entity_id: '70', name: 'New Mapleton' }];
  here.building_state = [built('40', 1, '70'), built('41', 2, '70'), built('43', 1)];
  here.inventory_state!.push(inv('50', '40', pocket([5, 6])), inv('51', '41', pocket([5, 9])));
  await r.say(GLOBAL, at(4));
  assert.match(r.asks(4), /claim_entity_id = 70 AND i\.player_owner_entity_id = 0/, "other members' stashes are never asked for");
  assert.doesNotMatch(r.asks(4), /= 71/);
  await r.say(4, here);
  const place = r.heard[0]!.snapshot.places.at(-1)!;
  assert.deepEqual([place.name, place.claim, r.heard[0]!.snapshot.places.length, r.heard[0]!.snapshot.gone], ['Chest', { id: '70', name: 'New Mapleton', region: 4 }, 3, []]);
  await r.say(GLOBAL, at(9));
  assert.deepEqual(r.log, ['+0', '+4', '-4', '+9']);
  assert.match(r.asks(9), /= 71/);
  assert.equal(r.heard.length, 1, 'the last set stays until the new region answers');
});

test('a claim that is gone is listed, and nothing is believed while its region loads', async (t) => {
  const r = rig(t, [maple]);
  await r.say(GLOBAL, at(4));
  await r.say(4, region());
  assert.deepEqual(r.heard[0]!.snapshot.gone, ['70']);
  const loading = rig(t, [maple], { gone: async () => { throw new Error('still loading'); } });
  await loading.say(GLOBAL, at(4));
  await loading.say(4, region());
  assert.deepEqual(loading.heard, [null]);
});

test('missing or strange answers are never mistaken for having nothing', async (t) => {
  const { inventory_state: all } = region();
  const broken: Tables[] = [
    { ...region(), inventory_state: all!.slice(1) }, { ...region(), inventory_state: undefined }, { ...region(), building_state: undefined },
    { ...region(), inventory_state: [inv('1', me, [[6000, [0, [5, 3, [9, []]]], false]])] }, { ...region(), inventory_state: [inv('1', me, 'none')] },
  ];
  await Promise.all(broken.map(async (tables, i) => {
    const r = rig(t);
    await r.say(GLOBAL, at(4));
    await r.say(4, tables);
    assert.deepEqual(r.heard, [null], `broken ${i}`);
  }));
});

test('says when a connection is lost, but not hearing about travelling stops nothing', async (t) => {
  const r = rig(t);
  await r.say(GLOBAL, null);
  assert.deepEqual(r.heard, [null], "without a region there's nothing to follow");
  await r.say(GLOBAL, at(4));
  await r.say(4, region());
  await r.say(GLOBAL, null);
  assert.equal(r.heard.length, 2);
  await r.say(4, null);
  assert.equal(r.heard.at(-1), null);
  const unknown = rig(t);
  await unknown.say(GLOBAL, { user_region_state: [], player_housing_state: [] });
  assert.deepEqual(unknown.heard, [null]);
});

test('however much happens, it is only shown once a second', async (t) => {
  const r = rig(t), many = (n: number) => ({ ...region(), inventory_state: [inv('1', me, pocket([5, n]))] });
  await r.say(GLOBAL, at(4));
  await r.say(4, many(1));
  for (let n = 2; n < 30; n++) r.open.get(4)!.report(many(n));
  await new Promise((done) => setTimeout(done, 500));
  assert.equal(r.heard.length, 1);
  await new Promise((done) => setTimeout(done, 700));
  assert.deepEqual(r.heard.map((n) => shown(n)![0][3]), ['1 Item 5', '29 Item 5'], 'the newest is never lost');
});

test('something slow to look up never brings two updates close together', async (t) => {
  const times: number[] = [], r = rig(t, [maple], { gone: async (ids) => { await new Promise((done) => setTimeout(done, 400)); return ids; } }), push = r.heard.push.bind(r.heard);
  r.heard.push = (n) => { times.push(Date.now()); return push(n); };
  await r.say(GLOBAL, at(4));
  for (let i = 0; i < 8; i++) { r.open.get(4)!.report(region()); await new Promise((done) => setTimeout(done, 200)); }
  await new Promise((done) => setTimeout(done, 400));
  assert.ok(times.length > 1);
  assert.ok(times.slice(1).every((at, i) => at - times[i] >= 995), times.join());
});

test('crafts say where they are and how far along', async (t) => {
  const r = rig(t), tables = region(), time = { __timestamp_micros_since_unix_epoch__: 5_000_000 };
  tables.building_state = [built('40', 3)];
  tables.passive_craft_state = [0, 2].map((status, i) => ({ entity_id: `${i}`, recipe_id: 8, building_entity_id: '40', status: [status, {}], timestamp: time }));
  tables.progressive_action_state = [[30, 8], [200, 8], [5, 99]].map(([progress, recipe_id], i) => ({ entity_id: `1${i}`, recipe_id, building_entity_id: i ? '40' : '77', craft_count: 4, progress }));
  await r.say(GLOBAL, at(4));
  await r.say(4, tables);
  const { snapshot: { crafts }, live } = r.heard[0]!;
  assert.deepEqual(crafts.map((c) => [c.place, c.passive, c.finished, c.done, c.gives[0]?.quantity]), [['Kiln', true, false, 0, 2], ['Kiln', true, true, 1, 2], ['station', false, false, 0.15, 8], ['Kiln', false, true, 1, 8], ['Kiln', false, false, 0, undefined]]);
  assert.deepEqual(live.crafts['1'], { state: 'done', at: 5000 });
});

test("without a region from the relay, it's the last one they were in, even after travelling", async (t) => {
  const r = rig(t);
  await r.say(GLOBAL, at(4));
  await r.say(GLOBAL, at(9));
  await r.say(GLOBAL, { ...at(9), user_region_state: [] });
  assert.deepEqual(r.log, ['+0', '+4', '-4', '+9']);
});

test("a connection lost while something is looked up isn't reported as working", async (t) => {
  let finish = () => {};
  const r = rig(t, [maple], { gone: (ids) => new Promise((done) => { finish = () => done(ids); }) });
  await r.say(GLOBAL, at(4));
  await r.say(4, region());
  await r.say(4, null);
  finish();
  await new Promise((done) => setTimeout(done, 20));
  assert.deepEqual(r.heard, [null]);
});

test('a clock that is put back holds nothing up', async (t) => {
  const r = rig(t), now = Date.now();
  await r.say(GLOBAL, at(4));
  await r.say(4, region());
  t.mock.method(Date, 'now', () => now - 3_600_000);
  await r.say(4, region());
  await new Promise((done) => setTimeout(done, 1100));
  assert.equal(r.heard.length, 2);
});

test("a house that can't be read is never mistaken for having none", async (t) => {
  for (const home of [undefined, [{ entity_id: me, region_index: 'x', network_entity_id: '60' }], [{ entity_id: me, region_index: 4, network_entity_id: 'x' }]]) {
    const r = rig(t);
    await r.say(GLOBAL, { ...at(4), player_housing_state: home });
    assert.deepEqual([r.log, r.heard], [['+0'], [null]]);
  }
  const r = rig(t);
  await r.say(GLOBAL, at(4, 4));
  await r.say(4, region());
  assert.deepEqual(r.heard, [null], "the rooms weren't in the answer");
});

test('a claim saved without a region is only looked for, never called gone', async (t) => {
  const r = rig(t, [{ ...maple, region: null }]);
  await r.say(GLOBAL, at(4));
  await r.say(4, region());
  assert.deepEqual(r.heard[0]!.snapshot.gone, []);
});

test('levels come with everything else, or are left out until the skills have names', async (t) => {
  const r = rig(t, [], { facts: async () => ({ ...facts, skill: () => null }) });
  await r.say(GLOBAL, at(4));
  assert.match(r.asks(4), /FROM experience_state WHERE entity_id = 9007199254740993001/);
  await r.say(4, region());
  assert.equal('skills' in r.heard[0]!.snapshot, false);
});

test("your stash in a claim is listed once, even when nobody knows what the building is", async (t) => {
  const r = rig(t, [maple], { facts: async () => ({ ...facts, building: () => null }) }), here = region();
  here.claim_state = [{ entity_id: '70', name: 'Mapleton' }];
  here.building_state = [built('41', 2, '70')];
  here.inventory_state!.push(inv('51', '41', pocket([5, 9]), { player_owner_entity_id: me }));
  await r.say(GLOBAL, at(4));
  await r.say(4, here);
  assert.deepEqual(shown(r.heard[0])!.filter(([, , , items]) => items === '9 Item 5'), [['bank', 'Settlement Stash', 4, '9 Item 5']]);
});
