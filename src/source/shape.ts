// Turns relay responses into the app's own types. Anything unexpected throws, so a bad response
// counts as a failed refresh and is never mistaken for "you have none".
import type { Claim, Craft, Group, Place, Player, Snapshot, Stack } from '../shared/model.ts';

export type NameOf = (type: Stack['type'], id: number) => string;
type Obj = Record<string, unknown>;

const obj = (x: unknown, what: string): Obj => {
  if (typeof x !== 'object' || x === null || Array.isArray(x)) throw new Error(`Relay sent an unexpected ${what}`);
  return x as Obj;
};
const list = (x: unknown, what: string): unknown[] => {
  if (!Array.isArray(x)) throw new Error(`Relay sent an unexpected ${what}`);
  return x;
};
const text = (x: unknown, what: string): string => {
  if (typeof x !== 'string' || !x) throw new Error(`Relay sent an unexpected ${what}`);
  return x;
};
const wholeNumber = (x: unknown, what: string): number => {
  if (!Number.isSafeInteger(x) || (x as number) < 0) throw new Error(`Relay sent an unexpected ${what}`);
  return x as number;
};

/** 64-bit IDs must arrive as text. As a number they would already be corrupted. */
export const entityId = (x: unknown): string => {
  if (typeof x !== 'string' || !/^\d{1,20}$/.test(x)) throw new Error('Relay sent an unexpected ID');
  return x;
};

export function toPlayer(x: unknown): Player {
  const p = obj(x, 'player');
  return {
    id: entityId(p.entity_id),
    name: text(p.username, 'player name'),
    region: Number.isInteger(p.region) ? (p.region as number) : null,
    online: typeof p.signed_in === 'boolean' ? p.signed_in : null,
    lastActive: typeof p.last_active_timestamp === 'number' ? p.last_active_timestamp * 1000 : null,
  };
}

export const toSkills = (x: unknown): Record<string, number> => Object.fromEntries(list(obj(x, 'skills answer').skills, 'skill list').map((raw) => {
  const s = obj(raw, 'skill');
  return [text(s.name, 'skill name'), wholeNumber(s.level, 'skill level')];
}));

export const toPlayers = (x: unknown): Player[] => list(x, 'player list').map(toPlayer);

function toItems(x: unknown, nameOf: NameOf): Stack[] {
  const items = new Map<string, Stack>();
  for (const raw of list(x, 'item list')) {
    const i = obj(raw, 'item');
    if (i.item_type !== 'Item' && i.item_type !== 'Cargo') throw new Error('Relay sent an unexpected item type');
    const id = wholeNumber(i.item_id, 'item ID');
    const quantity = wholeNumber(i.quantity, 'quantity');
    const same = items.get(`${i.item_type}:${id}`);
    if (same) same.quantity += quantity;
    else items.set(`${i.item_type}:${id}`, { type: i.item_type, id, name: nameOf(i.item_type, id), quantity });
  }
  return [...items.values()];
}

/** The game puts the region something was made in at the top of its ID. Claims never move, so for them it's where they are. */
const madeIn = (id: string): number => Number(BigInt(id) >> 56n);

// A cart is never "on you", because the app can't tell whether it's close by.
const GROUP_OF: Record<string, Group> = { pockets: 'you', bank: 'bank' };

export function toPersonalPlaces(x: unknown, nameOf: NameOf): Pick<Snapshot, 'player' | 'places' | 'wallet' | 'toolbelt'> {
  const body = obj(x, 'inventory');
  const player = toPlayer(body.player);
  const places: Place[] = [];
  const kit: Pick<Snapshot, 'wallet' | 'toolbelt'> = { wallet: [], toolbelt: null };
  for (const raw of list(body.inventories, 'inventory list')) {
    const inv = obj(raw, 'inventory');
    const category = text(inv.category, 'inventory category');
    // These belong to the profile. They never count as ingredients.
    if (category === 'wallet' || category === 'toolbelt') {
      kit[category] = toItems(inv.items, nameOf);
      continue;
    }
    let name = text(inv.name, 'inventory name');
    let region = player.region;
    const [, bank, bankRegion] = /^(.*) \((\d+)\)$/.exec(name) ?? [];
    if (category === 'bank') {
      // A town bank says its region in its name. A claim's stash doesn't, and can be anywhere.
      if (bank !== undefined) [name, region] = [bank, Number(bankRegion)];
      else region = inv.claim_entity_id ? madeIn(entityId(inv.claim_entity_id)) : null;
    }
    const mine = `${player.name}'s `;
    if (name.startsWith(mine) && name.length > mine.length) name = name.slice(mine.length);
    places.push({ id: entityId(inv.entity_id), group: GROUP_OF[category] ?? 'ride', name, region, items: toItems(inv.items, nameOf) });
  }
  // Every player has pockets, even empty ones. Without them the answer isn't complete.
  if (!places.some((p) => p.group === 'you')) throw new Error('Relay sent an inventory without pockets');
  return { player, places, ...kit };
}

/** `region` is known even when there's nothing stored in the house. */
export function toHousePlaces(x: unknown, nameOf: NameOf): { region: number | null; places: Place[] } {
  const body = obj(x, 'house');
  if (body.status === 'noHouse') return { region: null, places: [] };
  if (body.status !== 'ok') throw new Error('Relay sent an unexpected house status');
  const house = obj(body.house, 'house');
  const region = Number.isInteger(house.region) ? (house.region as number) : null;
  const places = list(body.buildings, 'house storage list').map((raw) => {
    const b = obj(raw, 'house storage');
    const nickname = typeof b.nickname === 'string' && b.nickname ? b.nickname : null;
    return { id: entityId(b.entity_id), group: 'house' as const, name: nickname ?? text(b.name, 'storage name'), region, items: toItems(b.items, nameOf) };
  });
  return { region, places };
}

function toClaim(x: unknown): Claim {
  const c = obj(x, 'claim');
  return { id: entityId(c.entity_id), name: text(c.name, 'claim name'), region: Number.isInteger(c.region) ? (c.region as number) : null };
}

export const toClaims = (x: unknown): Claim[] => list(x, 'claim list').map(toClaim);

/** Leaves out the game's own places, such as caves. They have no storage, so there's nothing to follow. */
export const toPlayerClaims = (x: unknown): Claim[] => toClaims(list(x, 'claim list').filter((c) => (c as { neutral?: unknown } | null)?.neutral !== true));

export function toClaimPlaces(x: unknown, nameOf: NameOf): Place[] {
  const body = obj(x, 'claim storage');
  const claim = toClaim(body.claim);
  return list(body.dimensions, 'claim storage list').flatMap((d) => list(obj(d, 'claim storage').buildings, 'claim storage list').map((raw) => {
    const b = obj(raw, 'claim storage');
    const nickname = typeof b.nickname === 'string' && b.nickname ? b.nickname : null;
    return { id: entityId(b.entity_id), group: 'claim' as const, name: nickname ?? text(b.name, 'storage name'), region: claim.region, claim, items: toItems(b.items, nameOf) };
  }));
}

export const toCrafts = (x: unknown, nameOf: NameOf): Craft[] => list(obj(x, 'crafts answer').crafts, 'craft list').map((raw) => {
  const c = obj(raw, 'craft'), total = wholeNumber(c.total_actions_required, 'craft'), count = wholeNumber(c.craft_count, 'craft');
  if (typeof c.completed !== 'boolean' || typeof c.is_passive !== 'boolean') throw new Error('Relay sent an unexpected craft');
  return {
    id: entityId(c.entity_id), recipe: wholeNumber(c.recipe_id, 'recipe'), count, place: text(c.building_name, 'station name'),
    passive: c.is_passive, finished: c.completed, done: total ? Math.min(1, wholeNumber(c.progress, 'craft') / total) : 0,
    gives: toItems(c.crafted_item, nameOf).map((i) => ({ ...i, quantity: i.quantity * count })),
  };
});

/** The game's map counts in big tiles, each three small ones across. */
const BIG_TILE = 3;
const OUTDOORS = 1;

export function toLocation(x: unknown): { region: number; claim: string | null; north: number | null; east: number | null; movedAt: number | null } {
  const body = obj(x, 'location');
  const here = { region: wholeNumber(body.region, 'region'), claim: null as string | null, north: null as number | null, east: null as number | null, movedAt: null as number | null };
  if (body.claim !== null) here.claim = text(obj(body.claim, 'claim').name, 'claim name');
  if (body.position !== null) {
    const p = obj(body.position, 'position');
    here.movedAt = wholeNumber(p.timestamp_ms, 'time');
    if (p.dimension === OUTDOORS) {
      here.north = Math.floor(wholeNumber(p.tile_z, 'position') / BIG_TILE);
      here.east = Math.floor(wholeNumber(p.tile_x, 'position') / BIG_TILE);
    }
  }
  return here;
}
