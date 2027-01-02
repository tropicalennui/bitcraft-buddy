import test, { mock } from 'node:test';
import assert from 'node:assert/strict';
import { memory } from '../store/memory.test-helper.ts';
import { openStore, type Shelves } from '../store/store.ts';
import { catalogue, slim } from '../gamedata/items.ts';
import { defaultPrefs } from '../shared/inventory.ts';
import type { Book } from '../planner/book.ts';
import type { News as Heard } from '../source/follow.ts';
import type { AppState, Claim, Live, Need, Player, Snapshot, Stack, StepNow } from '../shared/model.ts';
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
  recipes: { 1: { id: 1, word: 'Fire', skill: 'Carpentry', level: 20, trains: 'Carpentry', uses: [['Cargo:5', 2]], gives: { 'Item:5': { average: 4, sure: true } }, unpacks: false, learn: [], station: 'Kiln', seconds: 60 } },
  skills: {}, makes: { 'Item:5': [1] }, sources: { 'Cargo:5': { word: 'Chop', skill: 'Forestry', level: 1, trains: 'Forestry', main: true, average: 1 } }, tiers: { 'Item:5': 2, 'Cargo:5': 2 }, currency: [], knowledge: { 7: 'Tool Bundle' }, patches: {}, crafts: {}, tools: [],
};
const lacks = ({ needs }: { needs: Need[] }) => needs.map((n) => [n.what, n.at].filter(Boolean).join(' in '));
const settle = () => new Promise((r) => setTimeout(r, 15));
const plank = { type: 'Item', id: 5 } as const, crate = { type: 'Cargo', id: 5 } as const;

/** Tabs of one browser. The first one opened leads until it's told not to. */
function browser(shelves: Shelves = memory(), recipes: Book = book) {
  const ears: ((m: Message<News>) => void)[] = [], asked: string[] = [], follows: string[] = [], reloads: number[] = [];
  const live: Live = { gear: [{ wearing: true, items: [] }], professions: [], crafts: {}, learned: null, planted: null };
  /** `live` is whether the live connection works, and `down` is whether a refresh fails too. */
  const relay = { live: true, down: false, answer: snapshot };
  const starts: (() => () => void)[] = [];
  const store = openStore(shelves);
  /** Lets a test say when the live connection has news, or is lost. */
  const ear: { tell: (news?: Heard | null) => void } = { tell: () => {} };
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
      store: openStore(shelves), items: async () => items, book: async () => recipes, tabs, reload: () => reloads.push(me),
      source: {
        findPlayers: async () => [mosswick], findClaims: async () => [maple],
        load: async (id, claims) => { asked.push([id, ...claims.map((c) => c.id)].join()); if (relay.down) throw new Error('down'); return relay.answer(); },
        follow: (p, claims, heard) => {
          const what = [p.name, ...claims.map((c) => c.name)].join();
          let on = true;
          follows.push(`+${what}`);
          ear.tell = (news = { snapshot: relay.answer(), live: { ...live } }) => { if (on) heard(news); };
          queueMicrotask(() => { if (on) heard(relay.live ? { snapshot: relay.answer(), live } : null); });
          return () => { on = false; follows.push(`-${what}`); };
        },
        location: async () => { throw new Error('made-up failure'); },
      },
    });
    app.follow((s) => { state = s; });
    return { app, now: () => state!, lead: () => starts[me]() };
  }
  return { ear, store, open, asked, follows, live, relay, reloads };
}
/** One tab, leading, with the refresh stopped at the end so the test can finish. */
async function start(t: { after(f: () => void): void }) {
  const b = browser(), tab = b.open(), stop = tab.lead();
  t.after(stop);
  tab.app.choosePlayer(mosswick);
  await settle();
  return { ...b, ...tab };
}

test('choosing a player shows their things, and being forgotten clears everything', async (t) => {
  const { app, store, now, asked, follows } = await start(t);
  assert.deepEqual([asked, now().snapshot?.places[0].name, now().gear?.length], [[], 'Pockets', 1], 'without a single refresh');
  app.savePrefs({ ...defaultPrefs(), sort: 'az', textSize: 20 });
  await app.addGoal(plank, 4);
  app.forget();
  await settle();
  assert.deepEqual([now().player, now().snapshot, now().gear, store.prefs(), store.goals(mosswick.id)], [null, null, null, defaultPrefs(), []]);
  assert.deepEqual([asked.length, follows], [0, ['+Mosswick', '-Mosswick']]);
  await assert.rejects(app.location());
});

test('adding a claim follows it straight away, and other settings change nothing', async (t) => {
  const { app, follows } = await start(t);
  app.savePrefs({ ...defaultPrefs(), sort: 'az' });
  await settle();
  assert.equal(follows.length, 1);
  app.savePrefs({ ...defaultPrefs(), claims: [maple] });
  await settle();
  assert.deepEqual(follows, ['+Mosswick', '-Mosswick', '+Mosswick,Maple Hollow']);
});

test('only the leading tab asks the relay, and every tab sees the answers', async () => {
  const b = browser(), first = b.open(), second = b.open(), rest = first.lead();
  second.app.choosePlayer(mosswick);
  await settle();
  assert.deepEqual([b.follows.length, first.now().player?.name, second.now().snapshot?.places[0].name, second.now().gear?.length], [1, 'Mosswick', 'Pockets', 1]);
  await second.app.addGoal(plank, 10);
  await settle();
  assert.equal(first.now().goals[0].quantity, 10);
  const third = b.open();
  await settle();
  assert.equal(third.now().gear?.length, 1, 'a new tab is told what the leader knows');
  rest();
  const stop = second.lead();
  await settle();
  assert.deepEqual([b.asked, b.follows], [[], ['+Mosswick', '-Mosswick', '+Mosswick']]);
  stop();
});

test('something you move shows by itself, and ticks off what it finishes', async (t) => {
  const { app, now, relay, asked, tell } = await start(t).then((s) => Object.assign(s, { tell: () => s.ear.tell() }));
  await app.addGoal(plank, 4);
  relay.answer = () => ({ ...snapshot(), places: [{ id: '1', group: 'you', name: 'Pockets', region: 4, items: [planks(4)] }] });
  tell();
  await settle();
  assert.deepEqual([now().goals[0].have, now().goals[0].finished, asked], [4, true, []]);
});

test('without the live connection it refreshes each minute, and stops once the connection is back', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 1_000_000 });
  const pass = async (ms: number) => { for (let i = 0; i <= ms; i += 1000) { t.mock.timers.tick(i ? 1000 : 0); for (let n = 0; n < 20; n++) await Promise.resolve(); } };
  const b = browser(), tab = b.open(), oak = { id: '9007199254740998002', name: 'Oakrest', region: 9 };
  t.after(tab.lead());
  tab.app.choosePlayer(mosswick);
  await pass(0);
  tab.app.savePrefs({ ...defaultPrefs(), claims: [maple, oak] });
  await pass(600_000);
  assert.deepEqual(b.asked, []);
  b.ear.tell(null);
  assert.equal(b.store.snapshot()?.at, Date.now(), 'what we had was right until now');
  await pass(0);
  assert.deepEqual(b.asked, [`${mosswick.id},${maple.id}`], 'claims in other regions wait');
  b.ear.tell(null);
  await pass(59_000);
  assert.equal(b.asked.length, 1, 'losing another connection changes nothing');
  await pass(1000);
  assert.equal(b.asked.length, 2);
  b.ear.tell();
  await pass(300_000);
  assert.equal(b.asked.length, 2);
});

test("after the computer sleeps, what it had isn't called up to date", async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 1_000_000 });
  /** Browsers only let a tab you can't see do something once a minute. */
  const pass = async (minutes: number) => { for (let i = 0; i <= minutes; i++) { t.mock.timers.tick(i ? 60_000 : 0); for (let n = 0; n < 20; n++) await Promise.resolve(); } };
  const b = browser(), tab = b.open(), at = () => b.store.snapshot()?.at;
  t.after(tab.lead());
  tab.app.choosePlayer(mosswick);
  await pass(10);
  const slept = Date.now();
  t.mock.timers.setTime(slept + 8 * 3_600_000);
  await pass(1);
  b.ear.tell(null);
  assert.equal(at(), slept, 'even when the page notices after waking up');
  b.ear.tell();
  await pass(10);
  b.ear.tell(null);
  assert.equal(at(), Date.now(), 'and once it has heard something, it is right again');
});

test('what has been started says how far along it is, until it has gone', async (t) => {
  const b = browser(memory(), garden), { app, now, lead } = b.open();
  const see = async (...what: number[]) => {
    b.live.planted = what.map((n, i) => ({ id: String(i), what: n, until: null }));
    b.ear.tell();
    await settle();
    return now().started.map((s) => [s.id, s.state, s.gives[0]]);
  };
  t.after(lead());
  app.choosePlayer(mosswick);
  await settle();
  assert.deepEqual(await see(51, 51), [['0', 'wait', 'Item:5'], ['1', 'wait', 'Item:5']]);
  assert.deepEqual(await see(52, 51), [['0', 'ready', 'Item:5'], ['1', 'wait', 'Item:5']]);
  assert.deepEqual(await see(52), [['0', 'ready', 'Item:5']], "one that's gone isn't ready, though it still counts for a moment");
  assert.equal(now().snapshot?.planted?.length, 2);
});

test('when nothing works, the last complete set stays, in every tab, until something does', async (t) => {
  mock.method(console, 'warn', () => {});
  t.after(() => mock.restoreAll());
  const s = await start(t), { now, relay, open, ear } = s, second = open();
  relay.down = true;
  ear.tell(null);
  await settle();
  for (const s of [now(), second.now()]) assert.deepEqual([s.failing, s.snapshot?.places.length], [true, 1]);
  ear.tell();
  await settle();
  for (const s of [now(), second.now()]) assert.equal(s.failing, false);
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
  store.follow(mosswick);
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
  assert.deepEqual(steps.map((s) => [s.stage, s.kind, s.item.name, s.quantity, s.from, lacks(s)]), [
    [1, 'gather', 'Plank Package', 1, null, []], [1, 'collect', 'Plank Package', 1, 'Regional Bank', []], [2, 'make', 'Simple Plank', 4, null, ['Carpentry 20']],
  ]);
  assert.deepEqual(steps[2].uses, [{ name: 'Plank Package', quantity: 2 }]);
  assert.deepEqual(steps[2].shares, [{ goal: 'Item:5', quantity: 4, uses: steps[2].uses, patches: null }]);
  assert.deepEqual(steps.map((s) => s.station), [null, null, 'Kiln']);
  assert.deepEqual(steps.map((s) => s.trains), ['Forestry', '', 'Carpentry'], 'collecting improves nothing');
  assert.deepEqual(steps.map((s) => s.word), ['Chop', 'Fetch', 'Fire']);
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
    return (now().grind as StepNow[]).map((s) => [s.kind, s.quantity, s.from, s.until, s.done, s.word]);
  };
  assert.deepEqual(await see({}), [['wait', 8, 'the Kiln', 1_060_000, null, 'Wait']]);
  assert.deepEqual(await see({ passive: false, done: 0.4 }), [['make', 8, 'the Kiln', null, 0.4, 'Fire']]);
  assert.deepEqual(await see({ finished: true }), [['collect', 8, 'the Kiln', null, null, 'Collect']]);
  // A recipe that isn't known still counts what the relay says it makes.
  assert.deepEqual((await see({ recipe: 99, id: '78', gives: [planks(8)] }))[0].slice(0, 2), ['wait', 8]);
});

test('recipes to choose from say what you have, and look different from each other', async (t) => {
  const from = (id: number, more: object = {}) => ({ ...book.recipes[1], id, station: 'Bench', uses: [['Item:7', 1]] as [`Item:${number}`, number][], ...more });
  const also = (id: number) => ({ 'Item:5': { average: 1.5, sure: false }, [`Item:${id}`]: { average: 1, sure: true } });
  const recipes: Book = {
    ...book, makes: { 'Item:5': [1, 2, 3, 4, 5, 6, 7] },
    // 3 and 4 only differ in what else they make, 5 is the same as 4, 6 opens a package, and players can't use 7.
    recipes: { ...book.recipes, 2: from(2, { level: 5 }), 3: from(3, { gives: also(8) }), 4: from(4, { gives: also(9) }), 5: from(5, { gives: also(9) }), 6: from(6, { unpacks: true, uses: [['Cargo:6', 1]] }), 7: from(7, { level: 9, never: true }) },
    tiers: { ...book.tiers, 'Item:7': 1, 'Item:8': 1, 'Item:9': 1, 'Cargo:6': 1 },
  };
  const { store, open } = browser(memory(), recipes), { app, now, lead } = open();
  assert.deepEqual([app.waysToMake(plank), app.findChoices('plank'), app.chosenRecipes({ 'Item:5': 2 })], [[], [], []], 'nothing until the recipes arrive');
  t.after(lead());
  app.choosePlayer(mosswick);
  await settle();
  const own = (...things: [Stack['type'], number, number][]) => store.saveSnapshot({ ...snapshot(), skills: { Carpentry: 12 }, places: [{ ...snapshot().places[0], items: things.map(([type, id, quantity]) => ({ type, id, name: '', quantity })) }] });
  own(['Cargo', 5, 2]);
  const ways = app.waysToMake(plank);
  assert.deepEqual([ways.slice(0, 2).map((w) => w.id), ways.map((w) => w.id).sort()], [[2, 1], [1, 2, 3, 4]], 'what you can make is first, then what you have everything for');
  assert.deepEqual([ways[1].uses, ways[1].makes, lacks(ways[1])], [[{ name: 'Plank Package', quantity: 2, have: 2 }], 4, ['Carpentry 20']]);
  assert.deepEqual(ways.filter((w) => w.id > 2).map((w) => [w.about, w.also]).sort(), [[true, 'Also makes Unknown item 8'], [true, 'Also makes Unknown item 9']]);
  own(['Cargo', 6, 1]);
  assert.ok(app.waysToMake(plank).some((w) => w.id === 6), 'opening a package is a choice once you have one');
  assert.deepEqual(app.findChoices('PLANK').map((i) => i.name), ['Simple Plank']);
  await app.addGoal(plank, 4);
  app.savePrefs({ ...defaultPrefs(), recipes: { 'Item:5': 2, 'Item:7': 99 } });
  await settle();
  const made = (now().grind as StepNow[]).find((s) => s.kind === 'make')!;
  assert.deepEqual([made.recipe, made.choice, made.uses[0].name], [2, true, 'Unknown item 7']);
  assert.deepEqual(app.chosenRecipes({ 'Item:5': 7 }), []);
  assert.deepEqual(app.chosenRecipes(store.prefs().recipes).map((c) => [c.item.name, c.recipe, c.uses]), [['Simple Plank', 2, ['Unknown item 7']]]);
});

test("what you haven't learned is marked, and hiding what you can't make changes the plan", async (t) => {
  const bench = { ...book.recipes[1], level: 1, station: 'Bench' };
  const recipes: Book = {
    ...book, makes: { 'Item:5': [1, 2, 3] },
    recipes: { 1: { ...bench, learn: [7] }, 2: { ...bench, id: 2, uses: [['Cargo:5', 9]] }, 3: { ...bench, id: 3, level: 20, learn: [7, 8], uses: [['Cargo:5', 1]] } },
  };
  const b = browser(memory(), recipes), { app, now, lead } = b.open(), { live, store } = b;
  live.learned = [];
  t.after(lead());
  app.choosePlayer(mosswick);
  await settle();
  store.saveSnapshot({ ...snapshot(), skills: { Carpentry: 12 }, places: [{ ...snapshot().places[0], items: [{ ...crate, name: '', quantity: 2 }] }] });
  await app.addGoal(plank, 4);
  const see = async (more: object) => {
    app.savePrefs({ ...defaultPrefs(), ...more });
    await settle();
    const made = (now().grind as StepNow[]).find((s) => s.kind === 'make')!;
    return [made.recipe, lacks(made), made.choice];
  };
  const needs = () => Object.fromEntries(app.waysToMake(plank).map((w) => [w.id, lacks(w)]));
  assert.deepEqual(await see({}), [3, ['Carpentry 20', 'Tool Bundle', 'something to learn'], true], 'the one there is everything for');
  assert.deepEqual([app.waysToMake(plank).map((w) => w.id), needs()], [[2, 3, 1], { 1: ['Tool Bundle'], 2: [], 3: ['Carpentry 20', 'Tool Bundle', 'something to learn'] }]);
  assert.deepEqual(await see({ hide: true }), [2, [], false], 'only one is left to choose');
  assert.deepEqual([app.findChoices('plank').length, app.findChoices('plank', true).length], [0, 1]);
  assert.deepEqual(await see({ hide: true, recipes: { 'Item:5': 1 } }), [1, ['Tool Bundle'], true], 'a saved choice stays');
  assert.deepEqual(app.chosenRecipes({ 'Item:5': 1 }).map(lacks), [['Tool Bundle']]);
  // Learning it takes the label away.
  live.learned.push(7);
  assert.deepEqual([await see({ hide: true, recipes: { 'Item:5': 1 } }), await see({ hide: true })], [[1, [], true], [1, [], true]]);
  live.learned = null;
  app.forget();
  app.choosePlayer(mosswick);
  await settle();
  store.saveSnapshot(snapshot());
  assert.deepEqual(needs(), { 1: [], 2: [], 3: [] }, "nothing is marked when it isn't known");
});

test("tools that aren't good enough are marked, and one you don't have can go to the top of To Do", async (t) => {
  const [axe, saw, mallet] = [41, 42, 43], spare = { ...book.recipes[1], skill: '', level: 0 };
  const recipes: Book = {
    ...book, makes: { 'Item:5': [1, 2], [`Item:${axe}`]: [3] }, sources: { 'Cargo:5': { ...book.sources['Cargo:5'], tool: [1, 3] } },
    recipes: { 1: { ...spare, tool: [2, 1] }, 2: { ...spare, id: 2, uses: [['Cargo:5', 3]], tool: [3, 1] }, 3: { ...spare, id: 3, uses: [['Cargo:5', 1]], gives: { [`Item:${axe}`]: { average: 1, sure: true } } } },
    tools: [[axe, 1, 3, 'Forestry', 20], [saw, 2, 1, '', 0], [mallet, 3, 1, '', 0]].map(([id, kind, level, skill, needs]) => ({ key: `Item:${id}`, kind, level, skill, needs }) as Book['tools'][number]),
  };
  const b = browser(memory(), recipes), { app, now, lead } = b.open(), { store } = b;
  t.after(lead());
  app.choosePlayer(mosswick);
  await settle();
  const thing = (id: number): Stack => ({ type: 'Item', id, name: '', quantity: 1 });
  const see = async (belt: number[] | null, banked: number[] = [], Forestry = 30, hide = false) => {
    store.saveSnapshot({ ...snapshot(), skills: { Forestry }, toolbelt: belt?.map(thing) ?? null, places: [...snapshot().places, { id: '2', group: 'bank', name: 'Town Bank', region: 4, items: banked.map(thing) }] });
    app.savePrefs({ ...defaultPrefs(), hide });
    await settle();
    return now().grind as StepNow[];
  };
  const marks = (steps: StepNow[]) => steps.map((s) => [s.item.id, lacks(s)]);
  await app.addGoal(plank, 4);
  const none = await see([]), name = (id: number) => `Unknown item ${id}`;
  assert.deepEqual(marks(none), [[5, [name(axe)]], [5, [name(saw)]]]);
  assert.deepEqual(none.map((s) => s.needs[0].add), [{ type: 'Item', id: axe }, undefined], 'nobody can make the saw');
  assert.deepEqual(marks(await see([saw], [axe])), [[5, [`${name(axe)} in Town Bank`]], [5, []]]);
  assert.deepEqual(marks(await see([saw, axe])), [[5, []], [5, []]]);
  assert.deepEqual(marks(await see([saw, axe], [], 12)), [[5, ['Forestry 20']], [5, []]], 'the skill is missing, not the tool');
  assert.deepEqual(marks(await see(null)), [[5, []], [5, []]], "nothing is marked when the toolbelt isn't known");
  // Hiding what you can't make. A tool in the bank only has to be fetched.
  const used = (steps: StepNow[]) => steps.find((s) => s.kind === 'make')?.recipe;
  assert.deepEqual([used(await see([mallet])), used(await see([mallet], [], 30, true)), used(await see([mallet], [saw], 30, true))], [1, 2, 1]);
  assert.deepEqual(app.waysToMake(plank).map((w) => w.id), [1, 2]);
  await see([mallet]);
  assert.deepEqual((await app.addGoal(crate, 1, true)).map((g) => [g.type, g.quantity]), [['Cargo', 1], ['Item', 4]]);
});

test('two started crafts of one thing stay apart when their recipes differ', async (t) => {
  const recipes = { ...book.recipes, 2: { ...book.recipes[1], id: 2 } }, b = browser(memory(), { ...book, recipes, makes: { 'Item:5': [1, 2] } }), { app, now, lead } = b.open();
  b.relay.answer = () => ({ ...snapshot(), crafts: [1, 2].map((recipe) => ({ id: `${recipe}`, recipe, count: 1, place: 'Kiln', passive: false, finished: false, done: 0.4, gives: [] })) });
  t.after(lead());
  app.choosePlayer(mosswick);
  await settle();
  await app.addGoal(plank, 8);
  // The screen tells rows apart by this, and fails when two are the same.
  assert.deepEqual((now().grind as StepNow[]).map((s) => [s.done, s.recipe]), [[0.4, 1], [0.4, 2]]);
});

test('a craft you have started, and a crop to harvest, need their tool too', async (t) => {
  const hoe = { key: 'Item:44' as const, kind: 9, level: 2, skill: '', needs: 0 }, tool: [number, number] = [9, 2];
  const b = browser(memory(), { ...garden, recipes: { ...book.recipes, 1: { ...book.recipes[1], gives: { 'Cargo:5': { average: 1, sure: true } }, tool }, [-1]: { ...garden.recipes[-1], tool } }, tools: [hoe] }), { app, now, lead } = b.open();
  b.live.planted = [{ id: '1', what: 50, until: null }, { id: '2', what: 52, until: null }];
  b.relay.answer = () => ({ ...snapshot(), crafts: [{ id: '77', recipe: 1, count: 2, place: 'Kiln', passive: false, finished: false, done: 0.4, gives: [] }] });
  t.after(lead());
  app.choosePlayer(mosswick);
  await settle();
  await app.addGoal(bulb, 200);
  await app.addGoal(crate, 2);
  await settle();
  const marked = (now().grind as StepNow[]).filter((s) => lacks(s).includes('Unknown item 44')).map((s) => [s.word, s.patches?.planted ?? null, s.done]);
  assert.deepEqual(marked.sort(), [['Fire', null, 0.4], ['Harvest', true, null], ['Plant', false, null], ['Plant', true, null]]);
});

test("what's in a cart counts as on you, and fish say what to do to each school", async (t) => {
  const source = book.sources['Cargo:5'], wild: Book = { ...book, sources: { 'Cargo:5': { ...source, word: 'Fish', first: { how: 'bait', place: 'school', uses: [['Item:5', 3]] } } } };
  const b = browser(memory(), { ...wild, recipes: {}, makes: {} }), tab = b.open();
  t.after(tab.lead());
  tab.app.choosePlayer(mosswick);
  await settle();
  const see = async (group: 'ride' | 'bank') => {
    b.store.saveSnapshot({ ...snapshot(), places: [...snapshot().places, { id: '2', group, name: 'Cart', region: 4, items: [planks(3)] }] });
    tab.app.savePrefs(defaultPrefs());
    await settle();
    return (tab.now().grind as StepNow[]).map((s) => [s.stage, s.word, s.item.name, s.first]);
  };
  await tab.app.addGoal(crate, 4);
  const first = { how: 'bait', place: 'school', uses: [{ name: 'Simple Plank', quantity: 3 }] };
  assert.deepEqual(await see('ride'), [[1, 'Fish', 'Plank Package', first]]);
  assert.deepEqual(await see('bank'), [[1, 'Fetch', 'Simple Plank', null], [2, 'Fish', 'Plank Package', first]]);
});

const bulb = { type: 'Item', id: 5 } as const;
/** Planks stand in for a crop: 10 seeds from crates, then water. */
const garden: Book = {
  ...book, makes: { 'Item:5': [-1] }, patches: { 50: { recipe: -1, state: 'started', done: 1 }, 51: { recipe: -1, state: 'wait', done: 2 }, 52: { recipe: -1, state: 'ready', done: 2 } },
  sources: { ...book.sources, 'Item:8': { word: 'Gather', skill: '', level: 0, trains: '', main: true, average: 1, found: { place: 'Wild Plank', each: 5, sure: true } } },
  recipes: { '-1': { id: -1, word: 'Plant', skill: 'Farming', level: 6, trains: 'Farming', uses: [['Item:8', 5], ['Cargo:5', 1]], gives: { 'Item:5': { average: 10, sure: false } }, unpacks: false, learn: [], station: 'Fertile Ground', grow: { crop: 'Item:5', own: ['Item:9', 5], returns: 7, how: ['water'] } } },
};

test('a crop is planted, grows and is harvested, and something else put down is ignored', async (t) => {
  const b = browser(memory(), garden), { app, now, lead } = b.open(), { live, store } = b;
  t.after(lead());
  app.choosePlayer(mosswick);
  await settle();
  store.saveSnapshot({ ...snapshot(), skills: { Farming: 1 } });
  await app.addGoal(bulb, 20);
  const see = async (...what: number[]) => {
    live.planted = what.map((n, i) => ({ id: String(i), what: n, until: 1_000_000 }));
    app.savePrefs(defaultPrefs());
    await settle();
    return (now().grind as StepNow[]).filter((s) => s.item.id === 5 && s.item.type === 'Item').map((s) => [s.kind, s.word, s.quantity, s.trains, s.patches, s.until, s.from]);
  };
  const patches = (count: number, planted = true) => ({ count, rounds: 1, planted });
  assert.deepEqual(await see(99), [['make', 'Plant', 20, 'Farming', patches(2, false), null, null]]);
  const plant = (now().grind as StepNow[]).at(-1)!, [seeds] = now().grind as StepNow[];
  assert.deepEqual([plant.uses.map((u) => [u.quantity, u.how]), lacks(plant), plant.choice], [[[10, undefined], [2, 'water']], ['Farming 6'], false]);
  assert.deepEqual(seeds.found, { place: 'Wild Plank', each: 5, sure: true });
  assert.deepEqual(await see(51, 52), [['wait', 'Wait', 10, 'Farming', patches(1), 1_000_000, null], ['collect', 'Harvest', 10, 'Farming', patches(1), null, null]].toSorted((x, y) => Number(x[0] === 'collect') - Number(y[0] === 'collect')));
  assert.deepEqual((await see(50, 50))[0], ['make', 'Plant', 20, 'Farming', patches(2), null, null]);
  assert.deepEqual((now().grind as StepNow[]).at(-1)!.uses.map((u) => u.how), ['water'], "only what's left to do");
});

test("what's planted is kept for the next visit, until the live connection says otherwise", async (t) => {
  const b = browser(memory(), garden), tab = b.open();
  b.live.planted = [{ id: '1', what: 51, until: 5 }];
  t.after(tab.lead());
  tab.app.choosePlayer(mosswick);
  await settle();
  tab.app.savePrefs({ ...defaultPrefs(), claims: [maple] });
  await settle();
  assert.deepEqual(b.store.snapshot()?.planted, b.live.planted);
  await tab.app.addGoal(bulb, 10);
  const next = b.open();
  await settle();
  assert.deepEqual((next.now().grind as StepNow[]).map((s) => s.word), ['Wait']);
});

test('a harvest keeps counting until what it gave arrives, or half a minute has passed', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 1_000_000 });
  const pass = async (ms: number) => { for (let i = 0; i <= ms; i += 500) { t.mock.timers.tick(i ? 500 : 0); for (let n = 0; n < 20; n++) await Promise.resolve(); } };
  const b = browser(memory(), garden), { app, now, lead } = b.open(), at = (what: number) => ({ id: '1', what, until: null });
  b.live.planted = [at(52)];
  t.after(lead());
  app.choosePlayer(mosswick);
  await pass(0);
  await app.addGoal(bulb, 10);
  const words = () => (now().grind as StepNow[]).map((s) => s.word);
  await pass(300_000);
  assert.deepEqual(words(), ['Harvest']);
  // Nothing was heard for minutes, but what we had was still true.
  const harvest = async () => { b.live.planted = []; b.ear.tell(); await pass(0); };
  await harvest();
  assert.deepEqual(words(), ['Harvest'], 'not there yet');
  b.relay.answer = () => ({ ...snapshot(), places: [{ id: '1', group: 'you', name: 'Pockets', region: 4, items: [planks(9)] }] });
  b.ear.tell();
  await pass(0);
  assert.deepEqual([now().snapshot?.planted?.length, now().goals[0].have], [0, 9]);
  b.live.planted = [at(52)];
  b.ear.tell();
  await pass(0);
  await harvest();
  assert.equal(now().snapshot?.planted?.length, 1);
  await pass(36_000);
  assert.equal(now().snapshot?.planted?.length, 0, 'it went somewhere the app cannot see');
  assert.deepEqual(b.asked, []);
});

test('a patch in the ground has no recipe to choose, and filling counts as gathering', async (t) => {
  const other = { ...garden.recipes[-1], id: 2, word: 'Craft' as const, grow: undefined, uses: [['Cargo:5', 1]] as [[`Cargo:${number}`, number]] };
  const { grow: _, ...craft } = other, water = { ...craft, id: 3, word: 'Fill' as const, gives: { 'Cargo:5': { average: 1, sure: true } }, uses: [['Item:8', 1]] as [[`Item:${number}`, number]] };
  const b = browser(memory(), { ...garden, makes: { 'Item:5': [-1, 2], 'Cargo:5': [3] }, sources: { 'Item:8': garden.sources['Item:8'] }, recipes: { ...garden.recipes, 2: craft, 3: water } }), { app, now, lead } = b.open();
  b.live.planted = [{ id: '1', what: 50, until: null }];
  t.after(lead());
  app.choosePlayer(mosswick);
  app.savePrefs({ ...defaultPrefs(), recipes: { 'Item:5': -1 } });
  await settle();
  await app.addGoal(bulb, 20);
  const lines = now().grind as StepNow[];
  assert.deepEqual(lines.filter((s) => s.word === 'Plant').map((s) => [s.patches?.planted, s.choice]).sort(), [[false, true], [true, false]]);
  assert.deepEqual([...new Set(lines.filter((s) => s.word === 'Fill').map((s) => s.kind))], ['gather']);
});

test('once a refresh finds the region, the live connection is tried with it', async (t) => {
  const b = browser(), tab = b.open();
  b.relay.live = false;
  t.after(tab.lead());
  tab.app.choosePlayer(mosswick);
  await settle();
  await settle();
  assert.deepEqual(b.follows, ['+Mosswick', '-Mosswick', '+Mosswick'], 'once, not each time');
  // A refresh that doesn't say where you are doesn't make it forget.
  b.relay.answer = () => ({ ...snapshot(), player: { ...mosswick, region: null } });
  b.ear.tell();
  await settle();
  assert.equal(b.store.player()?.region, 4);
});

test("a craft left behind in another region doesn't count as just collected", async (t) => {
  const { relay, ear, store } = await start(t);
  const craft = { id: '8', recipe: 1, count: 1, place: 'Kiln', passive: true, finished: true, done: 1, gives: [planks(2)] };
  relay.answer = () => ({ ...snapshot(), crafts: [craft] });
  ear.tell();
  relay.answer = () => ({ ...snapshot(), player: { ...mosswick, region: 9 } });
  ear.tell();
  assert.deepEqual(store.snapshot()?.crafts, []);
});
