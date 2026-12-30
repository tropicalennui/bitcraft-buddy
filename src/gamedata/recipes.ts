import type { ItemType } from '../shared/model.ts';
import type { Book, Key, Recipe, Source } from '../planner/book.ts';
import { createKept, type Row } from './download.ts';
import type { Shelf } from './shelf.ts';

interface Tables { items: Row[]; cargo: Row[]; lists: Row[]; crafting: Row[]; extraction: Row[]; skills: Row[]; stations: Row[]; knowledge: Row[] }
/** How many you get on average, how likely you are to get any, and whether it's always the same amount. */
interface Yield { average: number; chance: number; sure: boolean }
type Stack = { item_type: ItemType; item_id: number; quantity: number };

const key = (s: Stack): Key => `${s.item_type}:${s.item_id}`;
const list = <T>(x: unknown): T[] => (Array.isArray(x) ? (x as T[]) : []);
/** Where things come from when the game data has no recipe for them. */
const BY_TAG: Record<string, string> = { Animal: 'Hunting', 'Trade Good': 'Merchanting' };
/** Gathering that gives something this much less often than the resource's main item is only a lucky extra. */
const MAIN = 0.25;

/** "The Art of Cheating". Recipes that need it are the developers' own. For plants you farm, that's the only kind there is, as planting isn't a recipe. */
const CHEATING = 12345;

const RARITIES = ['Default', 'Common', 'Uncommon', 'Rare', 'Epic', 'Legendary', 'Mythic'];

export function toBook({ items, cargo, lists, crafting, extraction, skills, stations, knowledge }: Tables): Book {
  const listOf = new Map(items.filter((i) => i.item_list_id).map((i): [Key, number] => [`Item:${Number(i.id)}`, Number(i.item_list_id)]));
  const chances = new Map(lists.map((l) => [Number(l.id), list<{ probability: number; items: Stack[] }>(l.possibilities)]));
  const skillName = new Map(skills.map((s) => [Number(s.id), String(s.name)]));

  const stationName = new Map(stations.map((s) => [Number(s.id), String(s.name)]));

  /** Some outputs stand for a random pick from a list, sometimes with more lists inside. */
  function open(stacks: Stack[], depth = 0): Map<Key, Yield> {
    const all = new Map<Key, Yield>();
    const add = (k: Key, y: Yield) => {
      const old = all.get(k);
      all.set(k, old ? { average: old.average + y.average, chance: 1 - (1 - old.chance) * (1 - y.chance), sure: old.sure && y.sure } : y);
    };
    for (const s of stacks) {
      const picks = chances.get(listOf.get(key(s)) ?? -1), total = picks?.reduce((sum, p) => sum + p.probability, 0) ?? 0;
      if (!picks || !total || depth > 4) { add(key(s), { average: s.quantity, chance: 1, sure: true }); continue; }
      const opened = picks.map((p) => ({ share: p.probability / total, gives: open(p.items, depth + 1) }));
      for (const k of new Set(opened.flatMap((o) => [...o.gives.keys()]))) {
        let average = 0, chance = 0;
        for (const o of opened) {
          average += o.share * (o.gives.get(k)?.average ?? 0);
          chance += o.share * (o.gives.get(k)?.chance ?? 0);
        }
        const first = opened[0].gives.get(k);
        const sure = !!first?.sure && opened.every((o) => o.gives.get(k)?.sure && o.gives.get(k)!.average === first.average);
        add(k, { average: average * s.quantity, chance: Math.min(1, chance), sure });
      }
    }
    return all;
  }
  /** Crafts often have a chance of a better rarity. Wanting the plain one, a better one is as good. */
  const family = new Map(items.map((i): [Key, { name: string; rank: number }] => [`Item:${Number(i.id)}`, { name: `${String(i.name)}|${Number(i.tier)}`, rank: RARITIES.indexOf(String(i.rarity)) }]));
  function orBetter(gives: Map<Key, Yield>): Map<Key, Yield> {
    return new Map([...gives].map(([k, y]) => {
      const me = family.get(k);
      const kin = me ? [...gives].filter(([o]) => family.get(o)?.name === me.name && family.get(o)!.rank >= me.rank).map(([, v]) => v) : [y];
      if (kin.length < 2) return [k, y];
      const average = kin.reduce((sum, v) => sum + v.average, 0), chance = Math.min(1, kin.reduce((sum, v) => sum + v.chance, 0));
      return [k, { average, chance, sure: chance > 0.999 && kin.every((v) => Math.abs(v.average / v.chance - average) < 0.001) }];
    }));
  }
  const needs = (r: Row): [string, number] => {
    const [first] = list<{ skill_id: number; level: number }>(r.level_requirements), name = skillName.get(first?.skill_id) ?? '';
    return first && name !== 'ANY' ? [name, first.level] : ['', 0];
  };

  const trainsOf = (r: Row): string => {
    const [first] = list<{ skill_id: number; quantity: number }>(r.experience_per_progress), name = first?.quantity > 0 ? skillName.get(first.skill_id) : '';
    return r.is_passive === true || !name || name === 'ANY' ? '' : name;
  };

  function stationOf(r: Row): string | undefined {
    const need = r.building_requirement as { building_type: number; tier: number } | null | undefined, name = need && stationName.get(need.building_type);
    return name && need.tier > 1 ? `tier ${need.tier} ${name}` : name || undefined;
  }

  const recipes: Record<number, Recipe> = {}, makes: Record<Key, number[]> = {};
  for (const r of crafting) {
    const uses = list<Stack>(r.consumed_item_stacks).map((s): [Key, number] => [key(s), s.quantity]);
    const gives = orBetter(open(list<Stack>(r.crafted_item_stacks)));
    // Repairs and the like use up the item they make, so they're no way to get one.
    if (!uses.length || uses.some(([k]) => gives.has(k))) continue;
    const [skill, level] = needs(r), id = Number(r.id), station = stationOf(r), learn = list<number>(r.required_knowledges);
    recipes[id] = {
      id, skill, level, trains: trainsOf(r), uses, unpacks: String(r.name).startsWith('Unpack'), learn: learn.filter((k) => k !== CHEATING),
      ...(learn.includes(CHEATING) && { never: true }),
      ...(station && { station }),
      ...(r.is_passive === true && { seconds: Number(r.time_requirement) }),
      gives: Object.fromEntries([...gives].map(([k, y]) => [k, { average: y.average, sure: y.sure }])),
    };
    for (const k of gives.keys()) (makes[k] ??= []).push(id);
  }

  const sources: Record<Key, Source> = {};
  for (const r of extraction) {
    const found = list<{ item_stack: Stack; probability: number }>(r.extracted_item_stacks)
      .flatMap((e) => [...open([e.item_stack])].map(([k, y]) => ({ k, chance: Math.min(1, y.chance * e.probability), average: y.average * e.probability })));
    const top = Math.max(0, ...found.map((f) => f.chance)), [skill, level] = needs(r);
    for (const { k, chance, average } of found) {
      const main = chance >= top * MAIN, old = sources[k];
      // Keep the easiest place to get it as a main item, or the likeliest if it's only ever an extra.
      const better = !old || (main !== old.main ? main : main ? level < old.level || (level === old.level && average > old.average) : average > old.average);
      if (chance > 0 && better) sources[k] = { skill, level, trains: trainsOf(r), main, average };
    }
  }
  const tiers: Record<Key, number> = {}, currency: Key[] = [];
  for (const [type, rows] of [['Item', items], ['Cargo', cargo]] as const) {
    for (const row of rows) {
      const k: Key = `${type}:${Number(row.id)}`;
      tiers[k] = Math.max(0, Number(row.tier));
      if (row.tag === 'Currency') currency.push(k);
      const skill = BY_TAG[String(row.tag)];
      if (skill && !sources[k]) sources[k] = { skill, level: 0, trains: skill, main: false, average: 0 };
    }
  }
  const needed = new Set(Object.values(recipes).flatMap((r) => r.learn));
  return {
    recipes, makes, tiers, currency, sources,
    knowledge: Object.fromEntries(knowledge.filter((n) => needed.has(Number(n.id))).map((n) => [Number(n.id), String(n.name)])),
  };
}

/** Change the number in the name whenever `Book` changes, so an older kept file isn't used. */
export const createBook = (shelf: Shelf, get?: typeof fetch) => createKept(shelf, 'recipes-6', async (download) => {
  // One at a time: the biggest is 12 MB, and there's no hurry.
  const items = await download('item_desc'), cargo = await download('cargo_desc'), lists = await download('item_list_desc');
  const extraction = await download('extraction_recipe_desc'), skills = await download('skill_desc'), stations = await download('building_type_desc');
  const knowledge = await download('secondary_knowledge_desc');
  return toBook({ items, cargo, lists, extraction, skills, stations, knowledge, crafting: await download('crafting_recipe_desc') });
}, get);
