// Turns the live connection's rows into gear, crafts and crops. Its simple lookups leave these out.
import type { Gear, LiveCraft, Planted, Stack } from '../shared/model.ts';
import { isExact, isWhole, list } from '../shared/unchecked.ts';
import { unwrap, type Row, type Tables } from './mirror.ts';
import type { NameOf } from './shape.ts';

/** Tools and charms on the Professions tab share a list with the equipment, from this slot on. They aren't part of a preset. */
const PROFESSIONS = 14;

function toGear(slots: unknown, nameOf: NameOf, professions = false): Stack[] {
  if (!Array.isArray(slots)) throw new Error('Live connection sent unexpected equipment');
  // Each slot is [item, [slot number, []]], and an item is [0, [id, amount, ...]] or [1, []] when empty.
  return slots.flatMap((entry) => {
    const [item, slot] = list(entry), [at] = list(slot), [kind, stack] = list(item);
    if (!isWhole(at)) throw new Error('Live connection sent unexpected equipment');
    if (at >= PROFESSIONS !== professions) return [];
    if (kind === 1) return [];
    const [id, quantity] = list(stack);
    if (kind !== 0 || !isExact(id) || !isExact(quantity)) throw new Error('Live connection sent unexpected equipment');
    return [{ type: 'Item' as const, id, name: nameOf('Item', id), quantity }];
  });
}

/** The first set is what the game keeps outside its presets. You're wearing it when no preset is active. */
export function toGearSets(tables: Tables, nameOf: NameOf): Gear[] {
  const [base] = tables.equipment_state ?? [];
  if (!base) throw new Error('Live connection sent no equipment');
  const presets = [...(tables.equipment_preset_state ?? [])].sort((a, b) => Number(a.index) - Number(b.index));
  return [
    { wearing: !presets.some((p) => p.active === true), items: toGear(base.equipment_slots, nameOf) },
    ...presets.map((p) => ({ wearing: p.active === true, items: toGear(p.equipment_slots, nameOf) })),
  ];
}

/** These stay on whichever preset you're wearing. */
export const toProfessions = (tables: Tables, nameOf: NameOf): Stack[] => toGear(tables.equipment_state?.[0]?.equipment_slots, nameOf, true);

const STATES = ['queued', 'going', 'done'] as const;
/** Crafts that run by themselves, by ID. The simple lookup doesn't say when they started. */
export const toLiveCrafts = (rows: Row[]): Record<string, LiveCraft> => Object.fromEntries(rows.map((r) => {
  const state = STATES[(r.status as [number])?.[0]], micros = Number(unwrap(r.timestamp) ?? NaN);
  if (!state || !Number.isFinite(micros)) throw new Error('Live connection sent an unexpected craft');
  return [String(r.entity_id), { state, at: Math.round(micros / 1000) }];
}));

const LEARNED = 2;
/** What the player has learned, by number. Null when that isn't known, which never means they've learned nothing. */
export function toLearned([row]: Row[] = []): number[] | null {
  // Each entry is [number, [state, []]]. Things that have only been found have a lower state.
  const entries = row?.entries as [number, [number, unknown]][] | undefined;
  if (!Array.isArray(entries) || !entries.every((e) => Number.isInteger(e?.[0]) && Number.isInteger(e[1]?.[0]))) return null;
  return entries.filter(([, [state]]) => state === LEARNED).map(([id]) => id);
}

/** A time arrives as [1, …], where 1 means it's a moment and not a length of time. */
function momentOf(x: unknown): number | null {
  const [kind, at] = list(x), micros = Number(unwrap(at) ?? NaN);
  return kind === 1 && Number.isFinite(micros) ? Math.round(micros / 1000) : null;
}
/** Everything you've put down in the world. Only what's still growing has a timer. Null when it isn't known, which never means there's nothing. */
export function toPlanted({ placeable_state: placed, placeable_growth_timer: timers = [] }: Tables): Planted[] | null {
  if (!placed) return null;
  const until = new Map(timers.map((t) => [String(t.entity_id), momentOf(t.scheduled_at)]));
  return placed.flatMap((p) => (isExact(p.placeable_id) ? [{ id: String(p.entity_id), what: p.placeable_id, until: until.get(String(p.entity_id)) ?? null }] : []));
}

export const liveQueries = (playerId: string) => [
  `SELECT * FROM equipment_state WHERE entity_id = ${playerId}`,
  `SELECT * FROM equipment_preset_state WHERE player_entity_id = ${playerId}`,
  `SELECT * FROM passive_craft_state WHERE owner_entity_id = ${playerId}`,
  `SELECT * FROM knowledge_secondary_state WHERE entity_id = ${playerId}`,
  `SELECT * FROM placeable_state WHERE owner_entity_id = ${playerId}`,
  `SELECT t.* FROM placeable_growth_timer t JOIN placeable_state p ON t.entity_id = p.entity_id WHERE p.owner_entity_id = ${playerId}`,
];
