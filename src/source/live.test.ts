import test, { mock } from 'node:test';
import assert from 'node:assert/strict';
import { createListen, liveQueries, parseRow, toGearSets, toLearned, toLiveCrafts, toPlanted, toProfessions, type Row, type Tables } from './live.ts';

// All made up. The IDs are deliberately too big for a normal JavaScript number.
const me = '9007199254740993001';

test('big IDs survive, even beside names that look like numbers', () => {
  assert.deepEqual(parseRow(`{"entity_id":${me},"nickname":"a:9007199254740993009,","n":5}`), { entity_id: me, nickname: 'a:9007199254740993009,', n: 5 });
});

test('equipment presets, and which one you are wearing', () => {
  const item = (id: number) => [[0, [id, 1, [0, []], [1, []]]], [2, []]], empty = [[1, []], [3, []]];
  const base = { entity_id: me, equipment_slots: [item(7), empty] };
  const preset = (index: number, active: boolean) => ({ entity_id: `${index}`, player_entity_id: me, index, active, equipment_slots: [empty, item(index)] });
  const read = (equipment_state: Row[], equipment_preset_state: Row[] = []) => toGearSets({ equipment_state, equipment_preset_state }, (t, id) => `${t} ${id}`);
  assert.deepEqual(read([base], [preset(2, true), preset(1, false)]).map((s) => [s.wearing, s.items.map((i) => i.name)]), [[false, ['Item 7']], [false, ['Item 1']], [true, ['Item 2']]]);
  assert.equal(read([base])[0].wearing, true);
  assert.throws(() => read([]));
  assert.throws(() => read([{ ...base, equipment_slots: [[['?'], 1]] }]));
});

test('things on the Professions tab are kept apart from the presets', () => {
  const at = (id: number, slot: number) => [[0, [id, 1, [0, []], [1, []]]], [slot, []]];
  const tables = { equipment_state: [{ entity_id: me, equipment_slots: [at(1, 0), at(2, 13), at(3, 14), at(4, 36)] }] }, nameOf = (_t: string, id: number) => `${id}`;
  assert.deepEqual(toGearSets(tables, nameOf)[0].items.map((i) => i.id), [1, 2]);
  assert.deepEqual(toProfessions(tables, nameOf).map((i) => i.id), [3, 4]);
});

test('crafts that run by themselves say when they started', () => {
  const row = (status: number) => ({ entity_id: me, status: [status, {}], timestamp: { __timestamp_micros_since_unix_epoch__: 5_000_000 } });
  assert.deepEqual([0, 1, 2].map((n) => toLiveCrafts([row(n)])[me]), [{ state: 'queued', at: 5000 }, { state: 'going', at: 5000 }, { state: 'done', at: 5000 }]);
  assert.throws(() => toLiveCrafts([row(9)]));
});

test("only what's been learned counts, and not knowing isn't the same as nothing", () => {
  const learned = (entries: unknown) => toLearned([{ entity_id: me, entries }]);
  assert.deepEqual([learned([[5, [2, []]], [6, [1, []]], [7, [0, []]], [8, [2, []]]]), learned([])], [[5, 8], []]);
  assert.deepEqual([toLearned(), toLearned([]), learned(undefined), learned([[5]]), learned([['5', [2, []]]])], [null, null, null, null, null]);
});

type Socket = ReturnType<NonNullable<Parameters<typeof createListen>[0]>>;
function rig(t: { after(f: () => void): void }) {
  mock.timers.enable({ apis: ['setTimeout'] });
  mock.method(console, 'warn', () => {});
  t.after(() => { mock.timers.reset(); mock.restoreAll(); });
  const urls: string[] = [], sockets: Socket[] = [], sent: string[] = [], got: Tables[] = [];
  let closed = 0;
  const stop = createListen((url) => {
    const s: Socket = { send: (text) => { sent.push(text as string); }, close: () => { closed++; }, onmessage: null, onerror: null, onclose: null };
    urls.push(url);
    sockets.push(s);
    return s;
  })(14, ['SELECT 1'], (tables) => got.push(tables));
  const say = (message: unknown, s = sockets.at(-1)!) => { s.onmessage!.call(s as WebSocket, { data: JSON.stringify(message) } as MessageEvent); };
  const answer = (id: string) => say({ InitialSubscription: { database_update: { tables: [{ table_name: 'equipment_state', updates: [{ inserts: [`{"entity_id":${id}}`] }] }] } } });
  return { urls, sockets, sent, got, stop, say, answer, closed: () => closed };
}

test("listens on the region's own port, and asks again after changes", (t) => {
  const r = rig(t);
  assert.deepEqual(r.urls, ['wss://relay.bitcraftsync.app:3014/v1/database/idc-14/subscribe?compression=None']);
  assert.equal(r.sent.length, 0, 'the relay speaks first');
  r.say({ IdentityToken: {} });
  assert.deepEqual((JSON.parse(r.sent[0]) as { Subscribe: { query_strings: string[] } }).Subscribe.query_strings, ['SELECT 1']);
  r.answer(me);
  assert.deepEqual(r.got, [{ equipment_state: [{ entity_id: me }] }]);
  // Several changes at once are one question.
  for (let i = 0; i < 3; i++) r.say({ TransactionUpdate: {} });
  mock.timers.tick(300);
  assert.equal(r.sent.length, 2);
  r.answer('5');
  assert.equal(r.got.length, 2);
  r.stop();
  mock.timers.tick(60 * 60_000);
  assert.deepEqual([r.sent.length, r.urls.length, r.closed()], [2, 1, 1]);
});

test('a lost or silent connection is tried again, less and less often', (t) => {
  const r = rig(t);
  r.sockets[0].onclose!.call(r.sockets[0] as WebSocket, {} as CloseEvent);
  mock.timers.tick(29_999);
  assert.equal(r.urls.length, 1);
  mock.timers.tick(1);
  assert.equal(r.urls.length, 2);
  // This one never answers.
  mock.timers.tick(8000);
  assert.equal(r.closed(), 2);
  mock.timers.tick(30_000);
  assert.equal(r.urls.length, 2);
  mock.timers.tick(30_000);
  assert.equal(r.urls.length, 3);
  r.stop();
});

test('only the tables we ask for are read, whatever else is sent', (t) => {
  const r = rig(t), table = (table_name: string, ...ids: string[]) => ({ table_name, updates: ids.map((id) => ({ inserts: [`{"entity_id":${id}}`] })) });
  const say = (...tables: unknown[]) => r.say({ InitialSubscription: { database_update: { tables } } });
  r.say({ IdentityToken: {} });
  const ours = liveQueries(me).map((q) => /FROM (\w+)/.exec(q)![1]);
  // These names clash with ones built into JavaScript.
  say(...['__proto__', 'constructor', 'toString', 'made_up_state'].map((name) => table(name, '1')), ...ours.map((name) => table(name, me, '5')));
  assert.deepEqual(r.got, [Object.fromEntries(ours.map((name) => [name, [{ entity_id: me }, { entity_id: 5 }]]))]);
  // The connection stays up, a table that wasn't sent stays missing, and the same one twice is joined.
  say(table('equipment_state', '1'), table('equipment_state', '2'));
  assert.deepEqual(r.got[1], { equipment_state: [{ entity_id: 1 }, { entity_id: 2 }] });
  assert.equal(r.closed(), 0);
  assert.equal(({} as Row).entity_id, undefined);
});

test("what's planted says when it's ready, and not knowing isn't the same as nothing", () => {
  const at = (micros: unknown) => [1, { __timestamp_micros_since_unix_epoch__: micros }], row = (entity_id: string, placeable_id: unknown = 5) => ({ entity_id, placeable_id });
  const timer = (entity_id: string, scheduled_at: unknown) => ({ entity_id, scheduled_at });
  assert.deepEqual(toPlanted({ placeable_state: [row(me), row('2'), row('3')], placeable_growth_timer: [timer(me, at(5_000_000)), timer('3', [0, {}])] }), [{ id: me, what: 5, until: 5000 }, { id: '2', what: 5, until: null }, { id: '3', what: 5, until: null }]);
  assert.deepEqual([toPlanted({}), toPlanted({ placeable_state: [] }), toPlanted({ placeable_state: [row(me, '?')] })], [null, [], []]);
});
