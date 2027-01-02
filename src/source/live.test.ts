import test from 'node:test';
import assert from 'node:assert/strict';
import { toGearSets, toLearned, toLiveCrafts, toPlanted, toProfessions } from './live.ts';
import type { Row } from './mirror.ts';

// All made up. The IDs are deliberately too big for a normal JavaScript number.
const me = '9007199254740993001';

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
  assert.equal(toLiveCrafts([{ ...row(1), timestamp: [7_000_000] }])[me].at, 7000, 'as it comes in a change');
  assert.throws(() => toLiveCrafts([{ ...row(1), timestamp: undefined }]));
});

test("only what's been learned counts, and not knowing isn't the same as nothing", () => {
  const learned = (entries: unknown) => toLearned([{ entity_id: me, entries }]);
  assert.deepEqual([learned([[5, [2, []]], [6, [1, []]], [7, [0, []]], [8, [2, []]]]), learned([])], [[5, 8], []]);
  assert.deepEqual([toLearned(), toLearned([]), learned(undefined), learned([[5]]), learned([['5', [2, []]]])], [null, null, null, null, null]);
});

test("what's planted says when it's ready, and not knowing isn't the same as nothing", () => {
  const at = (micros: unknown) => [1, { __timestamp_micros_since_unix_epoch__: micros }], row = (entity_id: string, placeable_id: unknown = 5) => ({ entity_id, placeable_id });
  const timer = (entity_id: string, scheduled_at: unknown) => ({ entity_id, scheduled_at });
  assert.deepEqual(toPlanted({ placeable_state: [row(me), row('2'), row('3')], placeable_growth_timer: [timer(me, at(5_000_000)), timer('3', [0, {}]), timer('2', [1, [6_000_000]])] }), [{ id: me, what: 5, until: 5000 }, { id: '2', what: 5, until: 6000 }, { id: '3', what: 5, until: null }]);
  assert.deepEqual([toPlanted({}), toPlanted({ placeable_state: [] }), toPlanted({ placeable_state: [row(me, '?')] })], [null, [], []]);
});
