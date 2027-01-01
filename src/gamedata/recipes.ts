import type { Word } from '../shared/model.ts';
import type { Book, First, Key, Source } from '../planner/book.ts';
import { createKept, type Row } from './download.ts';
import { createOpener, createOrBetter, key, list, type Stack } from './rewards.ts';
import type { Shelf } from './shelf.ts';
import { craftWord, gatherWord } from './words.ts';

interface Tables { items: Row[]; cargo: Row[]; lists: Row[]; crafting: Row[]; extraction: Row[]; resources: Row[]; skills: Row[]; stations: Row[]; knowledge: Row[] }

/** Where things come from when the game data has no recipe for them. */
const BY_TAG: Record<string, { skill: string; word: Word }> = { Animal: { skill: 'Hunting', word: 'Hunt' }, 'Trade Good': { skill: 'Merchanting', word: 'Buy' } };
/** Gathering that gives something this much less often than the resource's main item is only a lucky extra. */
const MAIN = 0.25;

/** "The Art of Cheating". Recipes that need it are the developers' own. For plants you farm, that's the only kind there is, as planting isn't a recipe. */
const CHEATING = 12345;

type Names = Map<number, string>;
type Open = ReturnType<typeof createOpener>;
const namesOf = (rows: Row[]): Names => new Map(rows.map((r) => [Number(r.id), String(r.name)]));

function needs(r: Row, skillName: Names): [string, number] {
  const [first] = list<{ skill_id: number; level: number }>(r.level_requirements);
  if (!first) return ['', 0];
  const name = skillName.get(first.skill_id) ?? '';
  return name === 'ANY' ? ['', 0] : [name, first.level];
}

function trainsOf(r: Row, skillName: Names): string {
  const [first] = list<{ skill_id: number; quantity: number }>(r.experience_per_progress), name = first && first.quantity > 0 ? skillName.get(first.skill_id) : '';
  return r.is_passive === true || !name || name === 'ANY' ? '' : name;
}

/** `station` has the tier in front when a basic one won't do, and `plain` never does. */
function stationOf(r: Row, stationName: Names): { plain: string | undefined; station: string | undefined } {
  const need = r.building_requirement as { building_type: number; tier: number } | null | undefined, plain = (need && stationName.get(need.building_type)) || undefined;
  return { plain, station: plain && need && need.tier > 1 ? `tier ${need.tier} ${plain}` : plain };
}

function recipesFrom({ items, crafting, stations }: Tables, open: Open, skillName: Names): Pick<Book, 'recipes' | 'makes'> {
  const orBetter = createOrBetter(items), stationName = namesOf(stations);
  const recipes: Book['recipes'] = {}, makes: Book['makes'] = {};
  for (const r of crafting) {
    const uses = list<Stack>(r.consumed_item_stacks).map((s): [Key, number] => [key(s), s.quantity]);
    const gives = orBetter(open(list<Stack>(r.crafted_item_stacks)));
    // Repairs and the like use up the item they make, so they're no way to get one.
    if (!uses.length || uses.some(([k]) => gives.has(k))) continue;
    const [skill, level] = needs(r, skillName), id = Number(r.id), { plain, station } = stationOf(r, stationName), learn = list<number>(r.required_knowledges);
    const unpacks = String(r.name).startsWith('Unpack');
    recipes[id] = {
      id, word: craftWord(plain, { unpacks, passive: r.is_passive === true }), skill, level, trains: trainsOf(r, skillName), uses, unpacks, learn: learn.filter((k) => k !== CHEATING),
      ...(learn.includes(CHEATING) && { never: true }),
      ...(station && { station }),
      ...(r.is_passive === true && { seconds: Number(r.time_requirement) }),
      gives: Object.fromEntries([...gives].map(([k, y]) => [k, { average: y.average, sure: y.sure }])),
    };
    for (const k of gives.keys()) (makes[k] ??= []).push(id);
  }
  return { recipes, makes };
}

/** The easiest place to get it as a main item is best. If it's only ever an extra, it's the likeliest, then the easiest. */
function isBetter(one: Source, old: Source | undefined): boolean {
  if (!old) return true;
  if (one.main !== old.main) return one.main;
  // Spots are hidden and take less bait, so what's enough for a school does for both. They only take one level less.
  if (one.first && old.first && one.first.place !== old.first.place) return one.first.place === 'school';
  if (one.main && one.level !== old.level) return one.level < old.level;
  return one.average === old.average ? one.level < old.level : one.average > old.average;
}

/** What to call a place, by its tag. Others, like Paranensis pods, take several rounds of chum, so we don't say how much. */
const PLACES = new Map<unknown, First['place']>([['Lake Fish School', 'school'], ['Ocean Fish School', 'school'], ['Lake Fish Spot', 'spot']]);
/** Some schools of fish only turn up once another one has been baited or chummed. This finds what that takes, by the school it turns into. */
function firstsFrom(extraction: Row[], resources: Row[]): Map<number, First> {
  const firsts = new Map<number, First>(), resource = new Map(resources.map((r) => [Number(r.id), r]));
  for (const r of extraction) {
    const how = r.verb_phrase === 'Bait' ? 'bait' : r.verb_phrase === 'Chum' ? 'chum' : null, from = resource.get(Number(r.resource_id)), into = Number(from?.on_destroy_yield_resource_id), place = PLACES.get(from?.tag);
    const uses = list<Stack>(r.consumed_item_stacks).map((s): [Key, number] => [key(s), s.quantity]);
    if (how && into && place && uses.length) firsts.set(into, { how, place, uses });
  }
  return firsts;
}

function sourcesFrom({ extraction, resources }: Tables, open: Open, skillName: Names): Book['sources'] {
  const sources: Book['sources'] = {}, firsts = firstsFrom(extraction, resources);
  for (const r of extraction) {
    const found = list<{ item_stack: Stack; probability: number }>(r.extracted_item_stacks)
      .flatMap((e) => [...open([e.item_stack])].map(([k, y]) => ({ k, chance: Math.min(1, y.chance * e.probability), average: y.average * e.probability })));
    const top = Math.max(0, ...found.map((f) => f.chance)), [skill, level] = needs(r, skillName), trains = trainsOf(r, skillName), first = firsts.get(Number(r.resource_id));
    for (const { k, chance, average } of found) {
      const one: Source = { word: gatherWord(r.verb_phrase), skill, level, trains, main: chance >= top * MAIN, average, ...(first && { first }) };
      if (chance > 0 && isBetter(one, sources[k])) sources[k] = one;
    }
  }
  return sources;
}

/** Things that come from hunting or merchants, unless they can be gathered too. */
function addUngathered(sources: Book['sources'], things: [Key, Row][]): void {
  for (const [k, row] of things) {
    const from = BY_TAG[String(row.tag)];
    if (from && !sources[k]) sources[k] = { ...from, level: 0, trains: from.skill, main: false, average: 0 };
  }
}

export function toBook(tables: Tables): Book {
  const { items, cargo, lists, skills, knowledge } = tables;
  const open = createOpener(items, lists), skillName = namesOf(skills);
  const things = [...items.map((i): [Key, Row] => [`Item:${Number(i.id)}`, i]), ...cargo.map((c): [Key, Row] => [`Cargo:${Number(c.id)}`, c])];

  const { recipes, makes } = recipesFrom(tables, open, skillName), sources = sourcesFrom(tables, open, skillName);
  addUngathered(sources, things);
  const needed = new Set(Object.values(recipes).flatMap((r) => r.learn));
  return {
    recipes, makes, sources,
    tiers: Object.fromEntries(things.map(([k, row]) => [k, Math.max(0, Number(row.tier))])),
    currency: things.filter(([, row]) => row.tag === 'Currency').map(([k]) => k),
    knowledge: Object.fromEntries(knowledge.filter((n) => needed.has(Number(n.id))).map((n) => [Number(n.id), String(n.name)])),
  };
}

/** Change the number in the name whenever `Book` changes, so an older kept file isn't used. */
export const createBook = (shelf: Shelf, get?: typeof fetch) => createKept(shelf, 'recipes-7', async (download) => {
  // One at a time: the biggest is 12 MB, and there's no hurry.
  const items = await download('item_desc'), cargo = await download('cargo_desc'), lists = await download('item_list_desc');
  const extraction = await download('extraction_recipe_desc'), resources = await download('resource_desc'), skills = await download('skill_desc'), stations = await download('building_type_desc');
  const knowledge = await download('secondary_knowledge_desc');
  return toBook({ items, cargo, lists, extraction, resources, skills, stations, knowledge, crafting: await download('crafting_recipe_desc') });
}, get);
