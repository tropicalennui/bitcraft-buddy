import test from 'node:test';
import assert from 'node:assert/strict';
import type { Tables } from './mirror.ts';
import { createRelay } from './relay.ts';

// All made up.
const me = '9007199254740993001';
const pockets = { category: 'pockets', name: 'Pockets', entity_id: '9007199254740993003', items: [] };
const answers: Record<string, unknown> = {
  [`/player/${me}/inventory`]: { player: { entity_id: me, username: 'Mosswick', region: 4 }, inventories: [pockets] },
  [`/player/${me}/housing`]: { status: 'noHouse' },
  [`/player/${me}/crafts`]: { crafts: [{ entity_id: '9007199254740993009', recipe_id: 3, craft_count: 2, building_name: 'Kiln', is_passive: false, completed: false, progress: 30, total_actions_required: 120, crafted_item: [{ item_id: 1, item_type: 'Item', quantity: 5 }] }] },
};
const facts = async () => ({ nameOf: () => 'Stick', building: () => null, skill: () => null, craft: () => null });
const claim = { id: '77', name: 'Mapleton', region: 4 };
const relay = (claimStatus: number, health: unknown = { ready: true, regions: [{ region: 4, ready: true }] }) => createRelay({
  facts,
  get: (async (url: string) => {
    const { pathname } = new URL(url), body = pathname === '/cache-health' ? health : answers[pathname];
    return new Response(JSON.stringify(body ?? {}), { status: body ? 200 : claimStatus });
  }) as typeof fetch,
});

test('only players whose names start with what you typed are found, closest first', async () => {
  // The relay sends every name with the text anywhere in it, in no order.
  const names = ['Old Mossy', 'Mosswick', 'Mossbramble', 'mossfoot', 'Peatmoss', 'MOSS'];
  const sent = names.map((username, i) => ({ entity_id: `900719925474099400${i}`, username, region: 4 }));
  const { findPlayers } = createRelay({ facts, get: (async () => new Response(JSON.stringify(sent))) });
  assert.deepEqual((await findPlayers('Moss')).map((p) => p.name), ['MOSS', 'mossfoot', 'Mosswick', 'Mossbramble']);
  assert.deepEqual(await findPlayers('wick'), []);
});

test('claims that start with what you typed come first, then the ones that only contain it', async () => {
  // The game's own places can't be followed, so they're left out.
  const names = ['The Old Maple', 'Mapleton', 'Greenmaple', 'Maple Cave', 'Maple Hollow', 'maple'];
  const sent = names.map((name, i) => ({ entity_id: `900719925474099500${i}`, name, region: 4, neutral: name === 'Maple Cave' }));
  const { findClaims } = createRelay({ facts, get: (async () => new Response(JSON.stringify(sent))) });
  assert.deepEqual((await findClaims('Maple')).map((c) => c.name), ['maple', 'Mapleton', 'Maple Hollow', 'Greenmaple', 'The Old Maple']);
});

test('typing more of a name reuses the answer for a minute, and anything else asks again', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: 1_000_000 });
  const asked: (string | null)[] = [], names = ['Mosswick', 'Mossfoot', 'Old Mossy', 'Quillwort'];
  const { findPlayers } = createRelay({ facts, get: (async (url: string) => {
    const name = new URL(url).searchParams.get('name');
    asked.push(name);
    if (name === 'zz') return new Response('', { status: 500 });
    return new Response(JSON.stringify(names.filter((n) => n.toLowerCase().includes(name!.toLowerCase())).map((username, i) => ({ entity_id: `${i + 1}`, username, region: 4 }))));
  }) as typeof fetch });
  const find = async (name: string) => { t.mock.timers.tick(1000); return (await findPlayers(name)).map((p) => p.name).join(); };
  assert.deepEqual([await find('mo'), await find('MOSSW'), await find('mossf'), await find('mo')], ['Mossfoot,Mosswick', 'Mosswick', 'Mossfoot', 'Mossfoot,Mosswick']);
  assert.deepEqual(asked, ['mo']);
  // A failed search is forgotten.
  await assert.rejects(findPlayers('zz'));
  assert.equal(await find('mossw'), 'Mosswick');
  assert.equal(await find('quill'), 'Quillwort');
  assert.deepEqual(asked, ['mo', 'zz', 'quill']);
  t.mock.timers.tick(60_000);
  await find('quillw');
  assert.deepEqual(asked, ['mo', 'zz', 'quill', 'quillw']);
});

test('a deleted claim is only listed, but a failed one fails the whole refresh', async () => {
  const [snapshot] = await Promise.all([relay(404).load(me, [claim]), assert.rejects(relay(500).load(me, [claim]))]);
  assert.deepEqual([snapshot.gone, snapshot.places.map((p) => p.name)], [['77'], ['Pockets']]);
});

test("a claim isn't called deleted while its region is loading", async () => {
  const unready = [
    { ready: true, regions: [{ region: 4, ready: false }, { region: 5, ready: true }] },
    { ready: true, regions: [{ region: 5, ready: true }] },
    { ready: false, regions: [] },
    {},
  ];
  await Promise.all([
    ...unready.map((health) => assert.rejects(relay(404, health).load(me, [claim]), /still loading/)),
    // Without knowing its region, every region has to be ready.
    assert.rejects(relay(404, unready[0]).load(me, [{ ...claim, region: null }]), /still loading/),
    relay(404).load(me, [{ ...claim, region: null }]).then((s) => assert.deepEqual(s.gone, ['77'])),
  ]);
});

test('skill levels are asked for once, and failing to get them stops nothing', async () => {
  let asked = 0;
  const withSkills = (status: number) => createRelay({
    facts,
    get: (async (url: string) => {
      const { pathname } = new URL(url), skills = pathname.endsWith('/skills');
      if (skills) asked++;
      return new Response(JSON.stringify(skills ? { skills: [{ name: 'Mining', level: 12, xp: 900 }] } : answers[pathname]), { status: skills ? status : 200 });
    }) as typeof fetch,
  });
  const good = withSkills(200);
  await good.load(me, []);
  assert.deepEqual((await good.load(me, [])).skills, { Mining: 12 });
  assert.equal(asked, 1);
  assert.equal('skills' in (await withSkills(500).load(me, [])), false);
});

test('crafts under way come with everything else, and the whole refresh fails without them', async () => {
  const [craft] = (await relay(404).load(me, [])).crafts;
  assert.deepEqual([craft.recipe, craft.place, craft.done, craft.gives[0].quantity], [3, 'Kiln', 0.25, 10]);
  const broken = createRelay({ facts, get: (async (url: string) => {
    const { pathname } = new URL(url);
    return new Response(JSON.stringify(answers[pathname] ?? {}), { status: pathname.endsWith('/crafts') ? 500 : 200 });
  }) as typeof fetch });
  await assert.rejects(broken.load(me, []));
});

test('one failed check holds up the live connection for seconds, not minutes, and levels need no request', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 1_000_000 });
  t.mock.method(console, 'warn', () => {});
  const pass = async (ms: number) => { for (let i = 0; i < ms; i += 1000) { t.mock.timers.tick(1000); for (let n = 0; n < 10; n++) await new Promise((r) => setImmediate(r)); } };
  const asked: string[] = [], heard: unknown[] = [], tell = new Map<number, (tables: Tables) => void>();
  let well = false;
  const { follow } = createRelay({
    facts, watch: (region, _ask, report) => { tell.set(region, report); return () => {}; },
    get: (async (url: string) => {
      const { pathname } = new URL(url);
      asked.push(pathname);
      if (pathname !== '/cache-health') return new Response('{}', { status: 500 });
      return well ? new Response('{"ready":true,"regions":[{"region":4,"ready":true}]}') : new Response('', { status: 500 });
    }) as typeof fetch,
  });
  t.after(follow({ id: me, name: 'Mosswick', region: 4, online: null, lastActive: null }, [claim], (n) => heard.push(n && n.snapshot.gone)));
  const empty = Object.fromEntries(['experience_state', 'passive_craft_state', 'progressive_action_state', 'deployable_collectible_state', 'deployable_state_v2', 'building_state', 'building_nickname_state', 'claim_state'].map((name) => [name, []]));
  tell.get(0)!({ user_region_state: [{ region_id: 4 }], player_housing_state: [] });
  tell.get(4)!({ ...empty, equipment_state: [{ equipment_slots: [] }], inventory_state: [{ entity_id: 1, owner_entity_id: me, player_owner_entity_id: 0, inventory_index: 0, pockets: [] }] });
  await pass(3000);
  assert.equal(heard[0], null);
  well = true;
  await pass(40_000);
  assert.deepEqual(heard.at(-1), ['77']);
  assert.equal(asked.filter((p) => p === '/cache-health').length, 2);
  assert.equal(asked.filter((p) => p.endsWith('/skills')).length, 0);
});

test("when a refresh doesn't say where you are, nothing is left out", async (t) => {
  const known = { ...answers }, path = `/player/${me}/inventory`;
  t.after(() => { Object.assign(answers, known); });
  const bank = { category: 'bank', name: 'Regional Bank (9)', entity_id: '9007199254740993004', items: [] };
  const groups = async (region: number | null) => {
    answers[path] = { player: { entity_id: me, username: 'Mosswick', region }, inventories: [pockets, bank] };
    return (await relay(404).load(me, [])).places.map((p) => p.group);
  };
  assert.deepEqual(await groups(4), ['you']);
  assert.deepEqual(await groups(null), ['you', 'bank']);
});

test("a stash in another region's claim isn't taken as being where you are", async (t) => {
  const known = { ...answers };
  t.after(() => { Object.assign(answers, known); });
  // The region is at the top of a claim's ID.
  const stash = (region: number | null, n: number) => ({ category: 'bank', name: 'Settlement Stash', entity_id: `900719925474099301${n}`, items: [], ...(region !== null && { claim_entity_id: String((BigInt(region) << 56n) + 7n) }) });
  answers[`/player/${me}/inventory`] = { player: { entity_id: me, username: 'Mosswick', region: 4 }, inventories: [pockets, stash(4, 1), stash(9, 2), stash(null, 3)] };
  assert.deepEqual((await relay(404).load(me, [])).places.map((p) => [p.name, p.region, p.id.at(-1)]), [['Pockets', 4, '3'], ['Settlement Stash', 4, '1']]);
});

test('your bank where your house is shows, even with nothing stored in the house', async (t) => {
  const known = { ...answers };
  t.after(() => { Object.assign(answers, known); });
  const bank = (region: number) => ({ category: 'bank', name: `Regional Bank (${region})`, entity_id: `900719925474099302${region}`, items: [] });
  answers[`/player/${me}/inventory`] = { player: { entity_id: me, username: 'Mosswick', region: 4 }, inventories: [pockets, bank(7), bank(9)] };
  answers[`/player/${me}/housing`] = { status: 'ok', house: { entity_id: '9007199254740995001', name: 'Home', region: 7 }, buildings: [] };
  assert.deepEqual((await relay(404).load(me, [])).places.map((p) => p.region), [4, 7]);
});
