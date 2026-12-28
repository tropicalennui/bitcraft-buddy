import test from 'node:test';
import assert from 'node:assert/strict';
import { createRelay } from './relay.ts';

// All made up.
const me = '9007199254740993001';
const pockets = { category: 'pockets', name: 'Pockets', entity_id: '9007199254740993003', items: [] };
const answers: Record<string, unknown> = {
  [`/player/${me}/inventory`]: { player: { entity_id: me, username: 'Mosswick', region: 4 }, inventories: [pockets] },
  [`/player/${me}/housing`]: { status: 'noHouse' },
  [`/player/${me}/crafts`]: { crafts: [{ entity_id: '9007199254740993009', recipe_id: 3, craft_count: 2, building_name: 'Kiln', is_passive: false, completed: false, progress: 30, total_actions_required: 120, crafted_item: [{ item_id: 1, item_type: 'Item', quantity: 5 }] }] },
};
const claim = { id: '77', name: 'Mapleton', region: 4 };
const relay = (claimStatus: number, health: unknown = { ready: true, regions: [{ region: 4, ready: true }] }) => createRelay({
  names: async () => () => 'Stick',
  get: (async (url: string) => {
    const { pathname } = new URL(url), body = pathname === '/cache-health' ? health : answers[pathname];
    return new Response(JSON.stringify(body ?? {}), { status: body ? 200 : claimStatus });
  }) as typeof fetch,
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
    names: async () => () => 'Stick',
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
  const broken = createRelay({ names: async () => () => 'Stick', get: (async (url: string) => {
    const { pathname } = new URL(url);
    return new Response(JSON.stringify(answers[pathname] ?? {}), { status: pathname.endsWith('/crafts') ? 500 : 200 });
  }) as typeof fetch });
  await assert.rejects(broken.load(me, []));
});
