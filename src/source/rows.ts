// Turns the live connection's rows into places, crafts and claims. Anything unexpected throws, so it's never mistaken for "you have none".
import type { Claim, Craft, Place, Stack } from '../shared/model.ts';
import { isExact, isWhole, list } from '../shared/unchecked.ts';
import { levelOf } from './levels.ts';
import type { Row, Tables } from './mirror.ts';
import { entityId, type NameOf } from './shape.ts';

/** What the game data knows that the rows don't say. Null for anything newer than the game data. */
export interface Facts {
  nameOf: NameOf;
  building: (id: number) => { name: string; stores: boolean } | null;
  /** A skill's name. */
  skill: (id: number) => string | null;
  /** `actions` is how much work one takes, and `gives` is what one makes. */
  craft: (id: number) => { actions: number; gives: Stack[] } | null;
}

const idOf = (x: unknown): string => entityId(typeof x === 'number' && Number.isSafeInteger(x) ? String(x) : x);
const whole = (x: unknown, what: string): number => {
  if (!isExact(x) || x < 0) throw new Error(`Live connection sent an unexpected ${what}`);
  return x;
};
/** A table that wasn't sent isn't known, which is never the same as empty. */
export function rowsOf(tables: Tables, name: keyof Tables): Row[] {
  const rows = tables[name];
  if (!rows) throw new Error(`Live connection left out ${name}`);
  return rows;
}
const byId = (rows: Row[], key = 'entity_id') => new Map(rows.map((r) => [idOf(r[key]), r]));

const TYPES = ['Item', 'Cargo'] as const;
/** Each pocket is [size, item, locked], and an item is [0, [id, amount, [type, []], ...]] or [1, []] when empty. */
function toItems(pockets: unknown, nameOf: NameOf): Stack[] {
  if (!Array.isArray(pockets)) throw new Error('Live connection sent an unexpected inventory');
  const items = new Map<string, Stack>();
  for (const pocket of pockets) {
    const [kind, stack] = list(list(pocket)[1]);
    if (kind === 1) continue;
    const [id, quantity, sort] = list(stack), type = TYPES[list(sort)[0] as number];
    if (kind !== 0 || !type) throw new Error('Live connection sent an unexpected item');
    const key = `${type}:${whole(id, 'item ID')}`, same = items.get(key), amount = whole(quantity, 'quantity');
    if (same) same.quantity += amount;
    else items.set(key, { type, id: id as number, name: nameOf(type, id as number), quantity: amount });
  }
  return [...items.values()];
}

/** Several inventories can belong to one owner, so they're put together. */
function inventoriesOf(tables: Tables): Map<string, Row[]> {
  const all = new Map<string, Row[]>();
  for (const r of rowsOf(tables, 'inventory_state')) {
    const owner = idOf(r.owner_entity_id);
    all.set(owner, [...all.get(owner) ?? [], r]);
  }
  return all;
}
const pocketsOf = (rows: Row[]): unknown[] => rows.flatMap((r) => { if (!Array.isArray(r.pockets)) throw new Error('Live connection sent an unexpected inventory'); return r.pockets as unknown[]; });

/** A player's own inventories are told apart by number. */
const POCKETS = 0, TOOLBELT = 1, WALLET = 2;
/** What's on you, and what's out in the world with you. The wallet and toolbelt belong to the profile, and never count as ingredients. */
export function toCarried(tables: Tables, player: { id: string; name: string }, region: number, { nameOf }: Facts): { places: Place[]; wallet: Stack[]; toolbelt: Stack[] | null } {
  const all = inventoriesOf(tables), mine = all.get(player.id) ?? [];
  const numbered = (index: number) => toItems(pocketsOf(mine.filter((r) => r.inventory_index === index)), nameOf);
  const pockets = mine.find((r) => r.inventory_index === POCKETS);
  // Every player has pockets, even empty ones. Without them the answer isn't complete.
  if (!pockets) throw new Error('Live connection sent no pockets');
  const names = byId(rowsOf(tables, 'deployable_state_v2')), prefix = `${player.name}'s `;
  const rides = rowsOf(tables, 'deployable_collectible_state').map((d): Place => {
    const id = idOf(d.deployable_entity_id), inside = all.get(id) ?? [], called = names.get(id)?.nickname;
    const name = typeof called === 'string' && called ? called : 'Deployable';
    // One that's put away is always empty, because putting it away drops what's inside.
    return { id: inside[0] ? idOf(inside[0].entity_id) : id, group: 'ride', name: name.startsWith(prefix) && name.length > prefix.length ? name.slice(prefix.length) : name, region, items: toItems(pocketsOf(inside), nameOf) };
  });
  return { places: [{ id: idOf(pockets.entity_id), group: 'you', name: 'Pockets', region, items: numbered(POCKETS) }, ...rides], toolbelt: mine.some((r) => r.inventory_index === TOOLBELT) ? numbered(TOOLBELT) : null, wallet: numbered(WALLET) };
}

/** Town banks don't belong to a building. Everything else you can bank in is a claim's stash. */
export const toBanks = (tables: Tables, playerId: string, region: number, { nameOf }: Facts): Place[] => rowsOf(tables, 'inventory_state')
  .filter((r) => idOf(r.player_owner_entity_id) === playerId)
  .map((r) => ({ id: idOf(r.entity_id), group: 'bank', name: r.owner_entity_id === 0 ? 'Regional Bank' : 'Settlement Stash', region, items: toItems(pocketsOf([r]), nameOf) }));

/** Storage in one house or claim. */
function toStores(tables: Tables, buildings: Row[], where: Pick<Place, 'group' | 'region' | 'claim'>, { nameOf, building }: Facts): Place[] {
  // Your own stashes in a claim are already listed with your banks.
  const shared = rowsOf(tables, 'inventory_state').filter((r) => idOf(r.player_owner_entity_id) === '0');
  const all = inventoriesOf({ ...tables, inventory_state: shared }), nicknames = byId(rowsOf(tables, 'building_nickname_state'));
  return buildings.flatMap((b): Place[] => {
    const id = idOf(b.entity_id), inside = all.get(id), kind = building(whole(b.building_description_id, 'building')), nickname = nicknames.get(id)?.nickname;
    if (!inside || kind?.stores === false) return [];
    return [{ ...where, id, name: typeof nickname === 'string' && nickname ? nickname : kind?.name ?? 'Storage', items: toItems(pocketsOf(inside), nameOf) }];
  });
}

/** Buildings in a house aren't in a claim. A craft at a station outside any claim isn't either, but that has nothing to store. */
export function toHouse(tables: Tables, region: number, facts: Facts): Place[] {
  rowsOf(tables, 'dimension_description_state');
  return toStores(tables, rowsOf(tables, 'building_state').filter((b) => b.claim_entity_id === 0), { group: 'house', region }, facts);
}

/** The claims you follow here. `missing` are the ones that should be there and aren't. */
export function toClaimStores(tables: Tables, claims: Claim[], region: number, facts: Facts): { places: Place[]; missing: string[] } {
  if (!claims.length) return { places: [], missing: [] };
  const found = byId(rowsOf(tables, 'claim_state')), buildings = rowsOf(tables, 'building_state'), missing: string[] = [];
  const places = claims.flatMap((c) => {
    const name = found.get(c.id)?.name;
    if (!found.has(c.id)) { if (c.region === region) missing.push(c.id); return []; }
    const claim: Claim = { id: c.id, name: typeof name === 'string' && name ? name : c.name, region };
    return toStores(tables, buildings.filter((b) => idOf(b.claim_entity_id) === c.id), { group: 'claim', region, claim }, facts);
  });
  return { places, missing };
}

/** Levels by skill name. Nothing until the skills' names are known: without them, Grind just can't say which skills are too low. */
export function toLevels(tables: Tables, { skill }: Facts): Record<string, number> | undefined {
  const levels = list(rowsOf(tables, 'experience_state')[0]?.experience_stacks).flatMap((stack): [string, number][] => {
    const [id, points] = list(stack), name = skill(whole(id, 'skill'));
    return name ? [[name, levelOf(whole(points, 'skill'))]] : [];
  });
  return levels.length ? Object.fromEntries(levels) : undefined;
}

const DONE = 2;
/** Crafts you've started and haven't collected. */
export function toStarted(tables: Tables, { building, craft }: Facts): Craft[] {
  const stations = byId(rowsOf(tables, 'building_state'));
  const common = (r: Row, count: number) => {
    const recipe = whole(r.recipe_id, 'recipe'), at = stations.get(idOf(r.building_entity_id))?.building_description_id;
    return { id: idOf(r.entity_id), recipe, count, place: (isWhole(at) && building(at)?.name) || 'station', gives: (craft(recipe)?.gives ?? []).map((i) => ({ ...i, quantity: i.quantity * count })) };
  };
  return [
    ...rowsOf(tables, 'passive_craft_state').map((r): Craft => ({ ...common(r, 1), passive: true, finished: list(r.status)[0] === DONE, done: list(r.status)[0] === DONE ? 1 : 0 })),
    ...rowsOf(tables, 'progressive_action_state').map((r): Craft => {
      const count = whole(r.craft_count, 'craft'), total = (craft(whole(r.recipe_id, 'recipe'))?.actions ?? 0) * count, progress = whole(r.progress, 'craft');
      return { ...common(r, count), passive: false, finished: total > 0 && progress >= total, done: total ? Math.min(1, progress / total) : 0 };
    }),
  ];
}
