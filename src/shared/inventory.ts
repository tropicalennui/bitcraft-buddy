import type { Claim, Group, Need, Place, Snapshot, Stack } from './model.ts';
import { fields, isExact, isWhole, list } from './unchecked.ts';

export type Order = 'none' | 'az' | 'za' | 'most' | 'least';
/**
 * `regions` is empty until you choose, which means all of them. `skip` lists places that don't count towards crafting.
 * `recipes` holds the recipe you've chosen for an item, by keys like `Item:5`. `hide` leaves out the ones you can't make.
 */
export interface Prefs { sort: Order; own: Record<string, Order>; off: Group[]; textSize: number; regions: number[]; claims: Claim[]; skip: string[]; recipes: Record<string, number>; hide: boolean }

/** A tool you only have to go and get doesn't stop you. */
export const canMake = (needs: Need[]) => needs.every((n) => n.at);

export const GROUPS: Record<Group, string> = {
  you: 'On you', ride: 'Deployables', bank: 'Banks', house: 'Player Housing', claim: 'Claim storage',
};
export const ORDER_NAMES: Record<Order, string> = {
  none: 'off', az: 'A to Z', za: 'Z to A', most: 'most first', least: 'fewest first',
};
export const CYCLES = { name: ['az', 'za'], amount: ['most', 'least'] } as const;
export type Cycle = keyof typeof CYCLES;

export const TEXT_SIZE = { min: 14, max: 24, start: 17 };
export const defaultPrefs = (): Prefs => ({ sort: 'none', own: {}, off: [], textSize: TEXT_SIZE.start, regions: [], claims: [], skip: [], recipes: {}, hide: false });

export const MOST_CLAIMS = 10;
const isId = (x: unknown): x is string => typeof x === 'string' && /^\d{1,20}$/.test(x);
const isRegion = (x: unknown): x is number => Number.isInteger(x) && (x as number) >= 0 && (x as number) < 1000;

const isOrder = (x: unknown): x is Order => typeof x === 'string' && Object.hasOwn(ORDER_NAMES, x);

/** The parts of an object that have a good name and a good value. */
const keep = <T>(x: unknown, name: RegExp, isGood: (v: unknown) => v is T, most: number): Record<string, T> =>
  Object.fromEntries(Object.entries(fields(x)).filter((e): e is [string, T] => name.test(e[0]) && isGood(e[1])).slice(0, most));

function readClaims(x: unknown): Claim[] {
  const claims = new Map<string, Claim>();
  for (const c of list(x)) {
    const { id, name, region } = fields(c);
    if (isId(id) && typeof name === 'string' && name && name.length <= 100) claims.set(id, { id, name, region: isRegion(region) ? region : null });
  }
  return [...claims.values()].slice(0, MOST_CLAIMS);
}

/** Reads saved or submitted settings, dropping anything that isn't recognised. */
export function readPrefs(x: unknown): Prefs {
  const raw = fields(x), off = list(raw.off), usual = defaultPrefs();
  return {
    sort: isOrder(raw.sort) ? raw.sort : usual.sort,
    own: keep(raw.own, /^\w{1,40}$/, isOrder, 500),
    off: (Object.keys(GROUPS) as Group[]).filter((g) => g !== 'you' && off.includes(g)),
    textSize: isWhole(raw.textSize) ? Math.min(TEXT_SIZE.max, Math.max(TEXT_SIZE.min, raw.textSize)) : usual.textSize,
    regions: [...new Set(list(raw.regions).filter(isRegion))].sort((a, b) => a - b).slice(0, 50),
    claims: readClaims(raw.claims),
    skip: [...new Set(list(raw.skip).filter(isId))].slice(0, 1000),
    recipes: keep(raw.recipes, /^(Item|Cargo):\d{1,15}$/, isExact, 2000),
    hide: raw.hide === true,
  };
}

const REGIONAL = new Set<Group>(['bank', 'house', 'claim']);

/** The places you've chosen to follow. What's with you always shows, and so does everything in the region you're in. */
export const tracked = ({ places, player }: Pick<Snapshot, 'places' | 'player'>, { regions, claims }: Prefs): Place[] => places.filter((p) =>
  (!p.claim || claims.some((c) => c.id === p.claim!.id))
  && (!REGIONAL.has(p.group) || !regions.length || p.region === null || p.region === player.region || regions.includes(p.region)));

/** The places whose contents count towards crafting. */
export const counted = (snapshot: Pick<Snapshot, 'places' | 'player'>, prefs: Prefs): Place[] => tracked(snapshot, prefs).filter((p) => !prefs.skip.includes(p.id));

/** Regions where you keep things, and what's there. */
export function regionsOf(places: Place[]): { region: number; has: Group[] }[] {
  const all = new Map<number, Set<Group>>();
  for (const p of places) {
    if (!REGIONAL.has(p.group) || p.region === null || !p.items.length) continue;
    all.set(p.region, (all.get(p.region) ?? new Set()).add(p.group));
  }
  return [...all].map(([region, has]) => ({ region, has: [...has] })).sort((a, b) => a.region - b.region);
}

/** Splits claims into the ones in these regions and the rest. With no regions, or when a claim's isn't known, they're all near. */
export function byRegion(claims: Claim[], regions: number[]): { near: Claim[]; far: Claim[] } {
  const isNear = (c: Claim) => !regions.length || c.region === null || regions.includes(c.region);
  return { near: claims.filter(isNear), far: claims.filter((c) => !isNear(c)) };
}

/** Switches one on or off. At least one always stays on. */
export function setRegion(now: number[], region: number, on: boolean): number[] {
  const next = on ? [...new Set([...now, region])] : now.filter((r) => r !== region);
  return next.length ? next.sort((a, b) => a - b) : now;
}

/** Name and amount never sort together: starting one switches the other off. */
export function nextOrder(cycle: Cycle, now: Order): Order {
  const [first, second] = CYCLES[cycle];
  return now === first ? second : now === second ? 'none' : first;
}

type Sortable = { name: string; quantity: number };
const byName = (a: Sortable, b: Sortable) => a.name.localeCompare(b.name, 'en');
const compare: Record<Order, (a: Sortable, b: Sortable) => number> = {
  none: () => 0,
  az: byName,
  za: (a, b) => byName(b, a),
  most: (a, b) => b.quantity - a.quantity || byName(a, b),
  least: (a, b) => a.quantity - b.quantity || byName(a, b),
};
export const sorted = <T extends Sortable>(items: T[], order: Order): T[] => [...items].sort(compare[order]);

/** The region only matters when there are banks in more than one. */
export function placeLabel(place: Place, all: Place[]): string {
  if (place.claim) return `${place.name}, ${place.claim.name}`;
  const regions = new Set(all.filter((p) => p.group === 'bank').map((p) => p.region));
  return place.group === 'bank' && place.region !== null && regions.size > 1 ? `${place.name}, Region ${place.region}` : place.name;
}

export interface Hit extends Stack { at: { place: Place; quantity: number }[] }

/** Every matching item, with its total and each place it's in. */
export function findItems(places: Place[], text: string): Hit[] {
  const want = text.trim().toLowerCase();
  const hits = new Map<string, Hit>();
  for (const place of places) {
    for (const item of place.items) {
      if (!item.name.toLowerCase().includes(want)) continue;
      const key = `${item.type}:${item.id}`;
      const hit = hits.get(key) ?? { ...item, quantity: 0, at: [] };
      hit.quantity += item.quantity;
      hit.at.push({ place, quantity: item.quantity });
      hits.set(key, hit);
    }
  }
  return [...hits.values()];
}

/** A countdown in hours, minutes and seconds. */
export function timeLeft(ms: number): string {
  if (ms <= 0) return 'almost done';
  const s = Math.ceil(ms / 1000);
  return `${[Math.floor(s / 3600), Math.floor(s / 60) % 60, s % 60].map((n) => String(n).padStart(2, '0')).join(':')} left`;
}

/** When something was last up to date, like "at 17:45". It only names the day when that isn't today. */
export function clockTime(at: number, now: number): string {
  const then = new Date(at), time = then.toLocaleTimeString('en-AU', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
  return then.toDateString() === new Date(now).toDateString() ? `at ${time}` : `at ${time} on ${then.toLocaleDateString('en-AU', { day: 'numeric', month: 'long' })}`;
}

export function ago(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  const say = (n: number, unit: string) => `${n} ${unit}${n === 1 ? '' : 's'} ago`;
  if (s < 1) return 'just now';
  if (s < 60) return say(s, 'second');
  if (s < 3600) return say(Math.floor(s / 60), 'minute');
  if (s < 86400) return say(Math.floor(s / 3600), 'hour');
  return say(Math.floor(s / 86400), 'day');
}
