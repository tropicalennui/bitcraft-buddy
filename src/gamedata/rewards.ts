import type { ItemType } from '../shared/model.ts';
import type { Key } from '../planner/book.ts';
import type { Row } from './download.ts';

/** How many you get on average, how likely you are to get any, and whether it's always the same amount. */
export interface Yield { average: number; chance: number; sure: boolean }
export type Stack = { item_type: ItemType; item_id: number; quantity: number };
type Gives = Map<Key, Yield>;

export const key = (s: Stack): Key => `${s.item_type}:${s.item_id}`;
export const list = <T>(x: unknown): T[] => (Array.isArray(x) ? (x as T[]) : []);

const RARITIES = ['Default', 'Common', 'Uncommon', 'Rare', 'Epic', 'Legendary', 'Mythic'];

/** What to expect from one random pick. The shares add up to 1. */
function expected(picks: { share: number; gives: Gives }[]): Gives {
  const all: Gives = new Map();
  for (const k of new Set(picks.flatMap((p) => [...p.gives.keys()]))) {
    let average = 0, chance = 0;
    for (const p of picks) {
      average += p.share * (p.gives.get(k)?.average ?? 0);
      chance += p.share * (p.gives.get(k)?.chance ?? 0);
    }
    const first = picks[0]?.gives.get(k);
    const sure = !!first?.sure && picks.every((p) => p.gives.get(k)?.sure && p.gives.get(k)!.average === first.average);
    all.set(k, { average, chance, sure });
  }
  return all;
}

function add(all: Gives, k: Key, y: Yield): void {
  const old = all.get(k);
  all.set(k, old ? { average: old.average + y.average, chance: 1 - (1 - old.chance) * (1 - y.chance), sure: old.sure && y.sure } : y);
}

/** Some outputs stand for a random pick from a list, sometimes with more lists inside. This makes a function that says what's really in them. */
export function createOpener(items: Row[], lists: Row[]): (stacks: Stack[]) => Gives {
  const listOf = new Map(items.filter((i) => i.item_list_id).map((i): [Key, number] => [`Item:${Number(i.id)}`, Number(i.item_list_id)]));
  const chances = new Map(lists.map((l) => [Number(l.id), list<{ probability: number; items: Stack[] }>(l.possibilities)]));

  function open(stacks: Stack[], depth = 0): Gives {
    const all: Gives = new Map();
    for (const s of stacks) {
      const picks = chances.get(listOf.get(key(s)) ?? -1), total = picks?.reduce((sum, p) => sum + p.probability, 0) ?? 0;
      if (!picks || !total || depth > 4) { add(all, key(s), { average: s.quantity, chance: 1, sure: true }); continue; }
      const one = expected(picks.map((p) => ({ share: p.probability / total, gives: open(p.items, depth + 1) })));
      for (const [k, y] of one) add(all, k, { average: y.average * s.quantity, chance: Math.min(1, y.chance), sure: y.sure });
    }
    return all;
  }
  return (stacks) => open(stacks);
}

/** Crafts often have a chance of a better rarity. Wanting the plain one, a better one is as good. */
export function createOrBetter(items: Row[]): (gives: Gives) => Gives {
  const family = new Map(items.map((i): [Key, { name: string; rank: number }] => [`Item:${Number(i.id)}`, { name: `${String(i.name)}|${Number(i.tier)}`, rank: RARITIES.indexOf(String(i.rarity)) }]));
  return (gives) => new Map([...gives].map(([k, y]) => {
    const me = family.get(k);
    const kin = me ? [...gives].filter(([o]) => family.get(o)?.name === me.name && family.get(o)!.rank >= me.rank).map(([, v]) => v) : [y];
    if (kin.length < 2) return [k, y];
    const average = kin.reduce((sum, v) => sum + v.average, 0), chance = Math.min(1, kin.reduce((sum, v) => sum + v.chance, 0));
    return [k, { average, chance, sure: chance > 0.999 && kin.every((v) => Math.abs(v.average / v.chance - average) < 0.001) }];
  }));
}
