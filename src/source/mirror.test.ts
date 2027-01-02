import test, { mock } from 'node:test';
import assert from 'node:assert/strict';
import { createWatch, GLOBAL, parseRow, type Row, type Tables } from './mirror.ts';

// All made up. The IDs are deliberately too big for a normal JavaScript number.
const me = '9007199254740993001', chest = '9007199254740993002';

test('big IDs survive, even beside names that look like numbers', () => {
  assert.deepEqual(parseRow(`{"entity_id":${me},"nickname":"a:9007199254740993009,","n":5}`), { entity_id: me, nickname: 'a:9007199254740993009,', n: 5 });
});

type Socket = ReturnType<NonNullable<Parameters<typeof createWatch>[0]>>;
type Part = { deletes?: string[]; inserts?: string[] };
const table = (table_name: string, ...updates: Part[]) => ({ table_name, updates });
const row = (id: string, index: number) => `{"entity_id":${id},"inventory_index":${index}}`, bare = (id: string, index: number) => `[${id},${index}]`;
function rig(t: { after(f: () => void): void }, ask: (known: Tables) => string[] = () => ['SELECT 1'], region = 14) {
  mock.timers.enable({ apis: ['setTimeout'] });
  mock.method(console, 'warn', () => {});
  t.after(() => { mock.timers.reset(); mock.restoreAll(); });
  const urls: string[] = [], sockets: Socket[] = [], sent: string[][] = [], got: (Tables | null)[] = [];
  let closed = 0;
  const stop = createWatch((url) => {
    const s: Socket = { send: (text) => { sent.push((JSON.parse(text as string) as { Subscribe: { query_strings: string[] } }).Subscribe.query_strings); }, close: () => { closed++; }, onmessage: null, onerror: null, onclose: null };
    urls.push(url);
    sockets.push(s);
    return s;
  })(region, ask, (tables) => got.push(tables));
  const say = (message: unknown) => { const s = sockets.at(-1)!; s.onmessage!.call(s as WebSocket, { data: JSON.stringify(message) } as MessageEvent); };
  const answer = (...tables: unknown[]) => say({ InitialSubscription: { database_update: { tables } } });
  const change = (...tables: unknown[]) => say({ TransactionUpdate: { status: { Committed: { tables } } } });
  return { urls, sockets, sent, got, stop, say, answer, change, closed: () => closed, last: () => got.at(-1) };
}

test("listens on the region's own port, and uses each change without asking again", (t) => {
  const r = rig(t), inv = (...parts: Part[]) => table('inventory_state', ...parts);
  assert.deepEqual(r.urls, ['wss://relay.bitcraftsync.app:3014/v1/database/idc-14/subscribe?compression=None']);
  assert.equal(r.sent.length, 0, 'the relay speaks first');
  r.say({ IdentityToken: {} });
  assert.deepEqual(r.sent, [['SELECT 1']]);
  r.answer(inv({ inserts: [row(me, 1)] }, { inserts: [row(chest, 2)] }));
  assert.deepEqual(r.last(), { inventory_state: [{ entity_id: me, inventory_index: 1 }, { entity_id: chest, inventory_index: 2 }] });
  r.change(inv({ deletes: [bare(me, 1)], inserts: [bare(me, 7)] }));
  r.change(inv({ deletes: [bare(chest, 2)] }));
  assert.deepEqual(r.last(), { inventory_state: [{ entity_id: me, inventory_index: 7 }] });
  r.change(inv({ deletes: [bare(me, 7)] }));
  assert.deepEqual(r.last(), { inventory_state: [] }, 'empty is known, not missing');
  r.change();
  r.change(table('made_up_state', { inserts: ['["?"]'] }));
  mock.timers.tick(60_000);
  assert.equal(r.sent.length, 1);
  r.stop();
  mock.timers.tick(60 * 60_000);
  assert.deepEqual([r.sent.length, r.urls.length, r.closed()], [1, 1, 1]);
});

test('a row that two questions find stays until neither does', (t) => {
  const r = rig(t), b = (...parts: Part[]) => table('building_state', ...parts), one = `{"entity_id":5,"claim_entity_id":1}`;
  r.say({ IdentityToken: {} });
  r.answer(b({ inserts: [one] }, { inserts: [one] }));
  r.change(b({ deletes: ['[5,1]'] }));
  assert.equal(r.last()?.building_state?.length, 1);
  r.change(b({ deletes: ['[5,1]'], inserts: ['[5,2]'] }));
  assert.deepEqual(r.last()?.building_state, [{ entity_id: 5, claim_entity_id: 2 }]);
  r.change(b({ deletes: ['[5,2]'] }));
  assert.equal(r.last()?.building_state?.length, 0);
});

test("a change that can't be read is never guessed at: it asks again, once for several", (t) => {
  const unreadable: [string, Part][] = [
    ['the first row of an empty table', { inserts: ['[1,2]'] }], ['more columns than before', { inserts: ['[5,1,9]'] }], ['something gone that was never there', { deletes: ['[9,1]'] }],
  ];
  for (const [what, part] of unreadable) {
    const r = rig({ after: () => {} });
    r.say({ IdentityToken: {} });
    r.answer(table('inventory_state', { inserts: what.startsWith('the first') ? [] : [row('5', 1)] }));
    for (let i = 0; i < 3; i++) r.change(table('inventory_state', part));
    assert.equal(r.got.length, 1, what);
    mock.timers.tick(300);
    assert.equal(r.sent.length, 2, what);
    r.answer(table('inventory_state', { inserts: [row('5', 3)] }));
    assert.deepEqual(r.last(), { inventory_state: [{ entity_id: 5, inventory_index: 3 }] }, what);
    r.stop();
    mock.timers.reset();
    mock.restoreAll();
  }
  t.after(() => {});
});

test('an answer can lead to more questions, and nothing is said until they are answered', (t) => {
  const r = rig(t, (known) => ['rooms', ...(known.dimension_description_state ?? []).map((d) => `in ${String(d.dimension_id)}`)]);
  const rooms = (...ids: number[]) => table('dimension_description_state', { inserts: ids.map((id) => `{"entity_id":${id},"dimension_id":${id}}`) });
  r.say({ IdentityToken: {} });
  r.answer(rooms(3));
  assert.deepEqual([r.sent, r.got.length], [[['rooms'], ['rooms', 'in 3']], 0]);
  // What changes meanwhile is in the answer too.
  r.change(table('dimension_description_state', { deletes: ['[8,8]'] }));
  r.answer(rooms(3));
  assert.equal(r.got.length, 1);
  // A new room is a new question.
  r.change(table('dimension_description_state', { inserts: ['[4,4]'] }));
  mock.timers.tick(300);
  assert.deepEqual(r.sent.at(-1), ['rooms', 'in 3', 'in 4']);
});

test('the global database has its own name, and values that come wrapped are still told apart', (t) => {
  const r = rig(t, undefined, GLOBAL);
  assert.match(r.urls[0], /:3000\/v1\/database\/idc-global\//);
  r.say({ IdentityToken: {} });
  r.answer(table('user_region_state', { inserts: ['{"identity":{"__identity__":"0xa"},"region_id":4}'] }));
  r.change(table('user_region_state', { deletes: ['[["0xa"],4]'], inserts: ['[["0xa"],9]'] }));
  assert.equal(r.last()?.user_region_state?.length, 1);
  assert.equal(r.last()?.user_region_state?.[0].region_id, 9);
});

test('a lost or silent connection says so, and is tried again less and less often', (t) => {
  const r = rig(t);
  r.sockets[0].onclose!.call(r.sockets[0] as WebSocket, {} as CloseEvent);
  assert.deepEqual(r.got, [null]);
  mock.timers.tick(29_999);
  assert.equal(r.urls.length, 1);
  mock.timers.tick(1);
  assert.equal(r.urls.length, 2);
  // This one never answers.
  mock.timers.tick(15_000);
  assert.deepEqual([r.closed(), r.got.length], [2, 2]);
  mock.timers.tick(30_000);
  assert.equal(r.urls.length, 2);
  mock.timers.tick(30_000);
  assert.equal(r.urls.length, 3);
  // Once it answers, it's asked again now and then, in case something was missed.
  r.say({ IdentityToken: {} });
  r.answer();
  const before = r.sent.length;
  mock.timers.tick(5 * 60_000);
  assert.equal(r.sent.length, before + 1);
  r.stop();
});

test('only the tables we ask for are read, whatever else is sent', (t) => {
  const r = rig(t);
  r.say({ IdentityToken: {} });
  // These names clash with ones built into JavaScript.
  r.answer(...['__proto__', 'constructor', 'toString', 'made_up_state'].map((name) => table(name, { inserts: ['{"entity_id":1}'] })), table('equipment_state', { inserts: ['{"entity_id":1}'] }), table('equipment_state', { inserts: ['{"entity_id":2}'] }));
  assert.deepEqual(r.got, [{ equipment_state: [{ entity_id: 1 }, { entity_id: 2 }] }], "one that wasn't sent stays missing, and the same one twice is joined");
  assert.equal(r.closed(), 0);
  assert.equal(({} as Row).entity_id, undefined);
});

test("once a change can't be read, nothing is said until everything has been asked for again", (t) => {
  const r = rig(t), crops = (...parts: Part[]) => table('placeable_state', ...parts), inv = (...parts: Part[]) => table('inventory_state', ...parts);
  r.say({ IdentityToken: {} });
  r.answer(inv({ inserts: [row(me, 5)] }), crops({ inserts: ['{"entity_id":1}'] }), table('placeable_growth_timer', { inserts: [] }));
  r.change(crops({ inserts: ['[2]'] }), table('placeable_growth_timer', { inserts: ['[2,9]'] }), inv({ deletes: [bare(me, 5)], inserts: [bare(me, 4)] }));
  r.change(inv({ inserts: [bare(chest, 1)] }));
  assert.equal(r.got.length, 1, 'half of a change is never shown');
});

test('a busy place never puts off asking about something new', (t) => {
  const r = rig(t, (known) => ['rooms', ...(known.dimension_description_state ?? []).map((d) => String(d.dimension_id))]), rooms = (part: Part) => table('dimension_description_state', part);
  const one = (id: number) => `{"entity_id":${id},"dimension_id":${id}}`, inv = (part: Part) => table('inventory_state', part);
  r.say({ IdentityToken: {} });
  for (let i = 0; i < 2; i++) r.answer(rooms({ inserts: [one(3)] }), inv({ inserts: [row(me, 0)] }));
  r.change(rooms({ inserts: ['[4,4]'] }));
  for (let i = 0; i < 4; i++) { mock.timers.tick(100); r.change(inv({ deletes: [bare(me, i)], inserts: [bare(me, i + 1)] })); }
  assert.deepEqual(r.sent.slice(2), [['rooms', '3', '4']]);
});

test("changes that keep being unreadable don't ask for everything over and over", (t) => {
  const r = rig(t), one = table('inventory_state', { inserts: [row('5', 1)] });
  r.say({ IdentityToken: {} });
  r.answer(one);
  for (let i = 0; i < 60; i++) {
    const before = r.sent.length;
    r.change(table('inventory_state', { inserts: ['[5,1,9]'] }));
    mock.timers.tick(1000);
    if (r.sent.length > before) r.answer(one);
  }
  assert.ok(r.sent.length > 3 && r.sent.length < 12, String(r.sent.length));
});
