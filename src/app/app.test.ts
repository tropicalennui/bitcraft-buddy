import test, { mock } from 'node:test';
import assert from 'node:assert/strict';
import { memory } from '../store/memory.test-helper.ts';
import { openStore, type Shelves } from '../store/store.ts';
import { catalogue, slim } from '../gamedata/items.ts';
import { defaultPrefs } from '../shared/inventory.ts';
import type { Book } from '../planner/book.ts';
import type { AppState, Claim, Live, Player, Snapshot, Stack, StepNow } from '../shared/model.ts';
import { createApp, type News } from './app.ts';
import type { Message, Tabs } from './tabs.ts';

const mosswick: Player = { id: '9007199254740993001', name: 'Mosswick', region: 4, online: true, lastActive: null };
const maple: Claim = { id: '9007199254740998001', name: 'Maple Hollow', region: 4 };
const planks = (quantity: number): Stack => ({ type: 'Item', id: 5, name: 'Simple Plank', quantity });
const items = catalogue({
  Item: slim([{ id: 5, name: 'Simple Plank', tier: 2, rarity: 'Common' }, { id: 6, name: 'Simple Plank Output', tier: 2, rarity: 'Common', compendium_entry: false }]),
  Cargo: slim([{ id: 5, name: 'Plank Package', tier: 2, rarity: 'Common' }]),
});
const snapshot = (): Snapshot => ({ player: mosswick, at: Date.now(), places: [{ id: '1', group: 'you', name: 'Pockets', region: 4, items: [] }], crafts: [], wallet: [], toolbelt: [], gone: [] });

const book: Book = {
  recipes: { 1: { id: 1, skill: 'Carpentry', level: 20, trains: 'Carpentry', uses: [['Cargo:5', 2]], gives: { 'Item:5': { average: 4, sure: true } }, unpacks: false, secret: false, station: 'Kiln', seconds: 60 } },
  makes: { 'Item:5': [1] }, sources: { 'Cargo:5': { skill: 'Forestry', level: 1, trains: 'Forestry', main: true, average: 1 } }, tiers: { 'Item:5': 2, 'Cargo:5': 2 }, currency: [],
};
const settle = () => new Promise((r) => setTimeout(r, 15));
const plank = { type: 'Item', id: 5 } as const, crate = { type: 'Cargo', id: 5 } as const;

/** Tabs of one browser. The first one opened leads until it's told not to. */
function browser(shelves: Shelves = memory()) {
  const ears: ((m: Message<News>) => void)[] = [], asked: string[] = [], follows: string[] = [], reloads: number[] = [];
  const live: Live = { gear: [{ wearing: true, items: [] }], professions: [], crafts: {} };
  const relay = { down: false, answer: snapshot };
  const starts: (() => () => void)[] = [];
  const store = openStore(shelves);
  function open() {
    const me = ears.length;
    let state: AppState | undefined;
    const tabs: Tabs<News> = {
      post: (m) => ears.forEach((hear, i) => { if (i !== me) queueMicrotask(() => hear(structuredClone(m))); }),
      listen: (hear) => { ears[me] = hear; },
      lead: (start) => { starts[me] = start; },
    };
    ears[me] = () => {};
    const app = createApp({
      store: openStore(shelves), items: async () => items, book: async () => book, tabs, reload: () => reloads.push(me),
      source: {
        findPlayers: async () => [mosswick], findClaims: async () => [maple],
        load: async (id, claims) => { asked.push([id, ...claims.map((c) => c.id)].join()); if (relay.down) throw new Error('down'); return relay.answer(); },
        follow: (p, changed) => { follows.push(`+${p.region}`); queueMicrotask(() => changed(live)); return () => { follows.push(`-${p.region}`); }; },
        location: async () => { throw new Error('made-up failure'); },
      },
    });
    app.follow((s) => { state = s; });
    return { app, now: () => state!, lead: () => starts[me]() };
  }
  return { store, open, asked, follows, live, relay, reloads };
}
/** One tab, leading, with the refresh stopped at the end so the test can finish. */
async function start(t: { after(f: () => void): void }) {
  const b = browser(), tab = b.open(), stop = tab.lead();
  t.after(stop);
  tab.app.choosePlayer(mosswick);
  await settle();
  return { ...b, ...tab };
}

test('choosing a player fetches their things, and logging out forgets them', async (t) => {
  const { app, store, now, asked, follows } = await start(t);
  assert.deepEqual([asked, now().snapshot?.places[0].name, now().gear?.length], [[mosswick.id], 'Pockets', 1]);
  app.savePrefs({ ...defaultPrefs(), sort: 'az', textSize: 20 });
  app.logOut();
  await settle();
  assert.deepEqual([now().player, now().snapshot, now().gear, store.prefs().sort, store.prefs().textSize], [null, null, null, 'none', 20]);
  assert.deepEqual([asked.length, follows], [1, ['+4', '-4']]);
  await assert.rejects(app.location());
});

test('adding a claim refreshes straight away, and other settings do not', async (t) => {
  const { app, asked } = await start(t);
  app.savePrefs({ ...defaultPrefs(), sort: 'az' });
  await settle();
  assert.equal(asked.length, 1);
  app.savePrefs({ ...defaultPrefs(), claims: [maple] });
  await settle();
  assert.deepEqual(asked, [mosswick.id, `${mosswick.id},${maple.id}`]);
});

test('only the leading tab asks the relay, and every tab sees the answers', async () => {
  const b = browser(), first = b.open(), second = b.open(), rest = first.lead();
  second.app.choosePlayer(mosswick);
  await settle();
  assert.deepEqual([b.asked.length, first.now().player?.name, second.now().snapshot?.places[0].name, second.now().gear?.length], [1, 'Mosswick', 'Pockets', 1]);
  await second.app.addGoal(plank, 10);
  await settle();
  assert.equal(first.now().goals[0].quantity, 10);
  const third = b.open();
  await settle();
  assert.equal(third.now().gear?.length, 1, 'a new tab is told what the leader knows');
  rest();
  const stop = second.lead();
  await settle();
  assert.deepEqual([b.asked.length, b.follows], [1, ['+4', '-4', '+4']], 'taking over carries on from the last refresh');
  stop();
});

test('failing to refresh keeps the last complete set, in every tab', async (t) => {
  mock.method(console, 'warn', () => {});
  t.after(() => mock.restoreAll());
  const { app, now, relay, open } = await start(t), second = open();
  relay.down = true;
  app.savePrefs({ ...defaultPrefs(), claims: [maple] });
  await settle();
  for (const s of [now(), second.now()]) assert.deepEqual([s.failing, s.snapshot?.places.length], [true, 1]);
});

test('no room to save is shown as not live, not as a crash', async (t) => {
  mock.method(console, 'warn', () => {});
  t.after(() => mock.restoreAll());
  const shelves = memory(), b = browser(shelves), tab = b.open();
  tab.app.choosePlayer(mosswick);
  shelves.room = 300;
  t.after(tab.lead());
  await settle();
  assert.deepEqual([tab.now().failing, tab.now().snapshot, tab.now().player?.name], [true, null, 'Mosswick']);
});

test('goals count what you own, stay finished, and leave out places that do not count', async (t) => {
  const { app, store } = await start(t);
  store.logOut();
  store.savePlayer(mosswick);
  assert.equal((await app.addGoal(plank, 10))[0].have, null);
  store.saveSnapshot({ ...snapshot(), places: [{ id: '1', group: 'you', name: 'Pockets', region: 4, items: [planks(4)] }, { id: '2', group: 'house', name: 'Chest', region: 4, items: [planks(3)] }] });
  assert.equal((await app.addGoal(crate, 1))[0].have, 7);
  app.savePrefs({ ...defaultPrefs(), skip: ['2'] });
  const [first, second] = app.changeGoal(plank, 5);
  assert.deepEqual([first.have, first.quantity, first.finished, second.have], [4, 5, false, 0]);
  assert.deepEqual(app.moveGoal(crate, 'up').map((g) => g.type), ['Cargo', 'Item']);
  assert.deepEqual(app.moveGoal(crate, 'down').map((g) => g.type), ['Item', 'Cargo']);
  app.savePrefs(defaultPrefs());
  store.saveSnapshot(snapshot());
  assert.deepEqual(app.removeGoal(crate).map((g) => [g.name, g.finished, g.have]), [['Simple Plank', true, 0]]);
  await assert.rejects(app.addGoal({ type: 'Item', id: 6 }, 1), /No such item/);
});

test('importing a backup starts every tab again', async () => {
  const b = browser(), first = b.open();
  b.open();
  assert.throws(() => first.app.restore({ prefs: defaultPrefs(), goals: [] }));
  first.app.choosePlayer(mosswick);
  first.app.restore({ prefs: defaultPrefs(), goals: [{ ...plank, name: 'Simple Plank', tier: 2, rarity: 'Common', quantity: 2, finished: false }] });
  await settle();
  assert.deepEqual([b.reloads.sort(), b.store.goals(mosswick.id).length], [[0, 1], 1]);
});

test('Grind lists the steps, says where things are, and marks skills that are too low', async (t) => {
  const { app, store, now } = await start(t);
  store.saveSnapshot({ ...snapshot(), skills: { Carpentry: 12, Forestry: 3 }, places: [...snapshot().places, { id: '2', group: 'bank', name: 'Regional Bank', region: 4, items: [{ ...crate, name: 'Plank Package', quantity: 1 }] }] });
  await app.addGoal(plank, 4);
  await settle();
  const steps = now().grind;
  assert.ok(Array.isArray(steps));
  assert.deepEqual(steps.map((s) => [s.stage, s.kind, s.item.name, s.quantity, s.from, s.needs]), [
    [1, 'gather', 'Plank Package', 1, null, null], [1, 'collect', 'Plank Package', 1, 'Regional Bank', null], [2, 'make', 'Simple Plank', 4, null, 20],
  ]);
  assert.deepEqual(steps[2].uses, [{ name: 'Plank Package', quantity: 2 }]);
  assert.deepEqual(steps.map((s) => s.station), [null, null, 'Kiln']);
  assert.deepEqual(steps.map((s) => s.trains), ['Forestry', '', 'Carpentry'], 'collecting improves nothing');
});

test('a craft under way counts as what it will make, and the live connection says how long is left', async (t) => {
  const { app, store, live, now } = await start(t);
  live.crafts['77'] = { state: 'going', at: 1_000_000 };
  await app.addGoal(plank, 8);
  const craft = { id: '77', recipe: 1, count: 2, place: 'Kiln', passive: true, finished: false, done: 0, gives: [] };
  const see = async (more: object) => {
    store.saveSnapshot({ ...snapshot(), crafts: [{ ...craft, ...more }] });
    app.savePrefs(defaultPrefs());
    await settle();
    return (now().grind as StepNow[]).map((s) => [s.kind, s.quantity, s.from, s.until, s.done]);
  };
  assert.deepEqual(await see({}), [['wait', 8, 'the Kiln', 1_060_000, null]]);
  assert.deepEqual(await see({ passive: false, done: 0.4 }), [['make', 8, 'the Kiln', null, 0.4]]);
  assert.deepEqual(await see({ finished: true }), [['collect', 8, 'the Kiln', null, null]]);
  // A recipe that isn't known still counts what the relay says it makes.
  assert.deepEqual((await see({ recipe: 99, id: '78', gives: [planks(8)] }))[0].slice(0, 2), ['wait', 8]);
});
