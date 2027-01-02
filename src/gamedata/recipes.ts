import type { Word } from '../shared/model.ts';
import type { Book, First, Found, Key, Source, Tool, ToolNeed } from '../planner/book.ts';
import { cropsFrom, type Crops, type Planting } from './crops.ts';
import { createKept, type Row } from './download.ts';
import { createOpener, createOrBetter, key, list, type Stack } from './rewards.ts';
import type { Shelf } from './shelf.ts';
import { craftWord, gatherWord } from './words.ts';

interface Tables extends Planting { items: Row[]; cargo: Row[]; lists: Row[]; crafting: Row[]; extraction: Row[]; resources: Row[]; skills: Row[]; stations: Row[]; knowledge: Row[]; tools: Row[]; equipment: Row[] }

/** Where things come from when the game data has no recipe for them. */
const BY_TAG: Record<string, { skill: string; word: Word }> = { Animal: { skill: 'Hunting', word: 'Hunt' }, 'Trade Good': { skill: 'Merchanting', word: 'Buy' } };
/** Gathering that gives something this much less often than the resource's main item is only a lucky extra. */
const MAIN = 0.25;

/** "The Art of Cheating". Recipes that need it are the developers' own. */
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

/** The game only ever looks at the first one. */
function toolOf(r: Row): ToolNeed | undefined {
  const [first] = list<{ tool_type: number; level: number }>(r.tool_requirements);
  return first && r.allow_use_hands !== true ? [first.tool_type, first.level] : undefined;
}

/** Leaves out the developers' own, and any the game wouldn't let you use. */
function toolsFrom({ items, tools, equipment }: Tables, skillName: Names): Tool[] {
  const item = new Map(items.map((i) => [Number(i.id), i])), worn = new Map(equipment.map((e) => [Number(e.item_id), e.level_requirement as { skill_id: number; level: number } | null]));
  const plain = (t: Tool) => item.get(Number(t.key.slice(5)))?.rarity === 'Common';
  return tools.flatMap((t): Tool[] => {
    const id = Number(t.item_id), use = worn.get(id), skill = use && skillName.get(use.skill_id);
    if (!use || !item.has(id) || item.get(id)?.tag === 'DEVELOPER ITEM') return [];
    return [{ key: `Item:${id}`, kind: Number(t.tool_type), level: Number(t.level), ...(skill && skill !== 'ANY' ? { skill, needs: use.level } : { skill: '', needs: 0 }) }];
  }).sort((a, b) => a.level - b.level || Number(plain(b)) - Number(plain(a)));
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
    const [skill, level] = needs(r, skillName), id = Number(r.id), { plain, station } = stationOf(r, stationName), tool = toolOf(r), learn = list<number>(r.required_knowledges);
    const unpacks = String(r.name).startsWith('Unpack');
    recipes[id] = {
      id, word: craftWord(plain, { unpacks, passive: r.is_passive === true }), skill, level, trains: trainsOf(r, skillName), uses, unpacks, learn: learn.filter((k) => k !== CHEATING),
      ...(learn.includes(CHEATING) && { never: true }),
      ...(station && { station }),
      ...(tool && { tool }),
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

function sourcesFrom({ extraction, resources }: Tables, makes: Book['makes'], open: Open, skillName: Names): Book['sources'] {
  const sources: Book['sources'] = {}, firsts = firstsFrom(extraction, resources), usedUp = new Map<Source, Key[]>();
  for (const r of extraction) {
    const found = list<{ item_stack: Stack; probability: number }>(r.extracted_item_stacks)
      .flatMap((e) => [...open([e.item_stack])].map(([k, y]) => ({ k, chance: Math.min(1, y.chance * e.probability), average: y.average * e.probability })));
    const top = Math.max(0, ...found.map((f) => f.chance)), [skill, level] = needs(r, skillName), trains = trainsOf(r, skillName), first = firsts.get(Number(r.resource_id)), tool = toolOf(r);
    for (const { k, chance, average } of found) {
      const one: Source = { word: gatherWord(r.verb_phrase), skill, level, trains, main: chance >= top * MAIN, average, ...(first && { first }), ...(tool && { tool }) };
      if (chance > 0 && isBetter(one, sources[k])) sources[k] = one;
      usedUp.set(one, list<Stack>(r.consumed_item_stacks).map(key));
    }
  }
  for (const s of Object.values(sources)) if (usedUp.get(s)?.some((u) => !sources[u] && !makes[u])) s.hard = true;
  return sources;
}

/** Things that come from hunting or merchants, unless they can be gathered too. */
function addUngathered(sources: Book['sources'], things: [Key, Row][]): void {
  for (const [k, row] of things) {
    const from = BY_TAG[String(row.tag)];
    if (from && !sources[k]) sources[k] = { ...from, level: 0, trains: from.skill, main: false, average: 0 };
  }
}

/** Planting replaces the ways the game data has of getting a crop: the developers' own, and husking a whole plant, which players can't get. */
function withoutPlants(crafting: Row[], { raw, gives }: Crops): Row[] {
  const uses = (r: Row) => list<Stack>(r.consumed_item_stacks).map(key), makes = (r: Row) => list<Stack>(r.crafted_item_stacks).map(key);
  const plants = new Set(crafting.filter((r) => makes(r).some((k) => raw.has(k))).flatMap(uses));
  return crafting.filter((r) => ![...uses(r), ...makes(r)].some((k) => plants.has(k)) && !(list<number>(r.required_knowledges).includes(CHEATING) && makes(r).some((k) => gives.has(k))));
}

/** The places something can be gathered, with what each gives for one swing. Some only give it once the whole thing is gone. */
function* places({ extraction, resources }: Tables, open: Open): Generator<{ r: Row; k: Key; average: number; found: Found }> {
  const resource = new Map(resources.map((r) => [Number(r.id), r]));
  for (const r of extraction) {
    const from = resource.get(Number(r.resource_id)), swings = Number(from?.max_health);
    if (!from || typeof from.name !== 'string' || !(swings > 0)) continue;
    for (const [k, y] of open(list<Stack>(from.on_destroy_yield))) yield { r, k, average: y.average / swings, found: { place: from.name, each: y.average, sure: y.sure } };
    for (const e of list<{ item_stack: Stack; probability: number }>(r.extracted_item_stacks)) {
      for (const [k, y] of open([e.item_stack])) yield { r, k, average: y.average * e.probability, found: { place: from.name, each: y.average * e.probability * swings, sure: false } };
    }
  }
}

/** Says where to find wild seeds, and anything that's only a lucky find but is needed to make a crop's seeds. */
function addFound({ recipes, makes, sources }: Pick<Book, 'recipes' | 'makes' | 'sources'>, tables: Tables, { wild, recipes: crops }: Crops, open: Open, skillName: Names): void {
  const makeSeeds = crops.flatMap(({ grow }) => (grow && makes[grow.own[0]]) ?? []);
  const rare = new Set(makeSeeds.flatMap((id) => recipes[id]?.uses ?? []).map(([k]) => k).filter((k) => sources[k]?.main === false));
  const best = new Map<Key, number>();
  for (const { r, k, average, found } of places(tables, open)) {
    if (!(wild.has(k) || rare.has(k)) || average <= (best.get(k) ?? 0)) continue;
    best.set(k, average);
    const [skill, level] = needs(r, skillName), tool = toolOf(r);
    sources[k] = wild.has(k) ? { word: gatherWord(r.verb_phrase), skill, level, trains: trainsOf(r, skillName), main: true, average, found, ...(tool && { tool }) } : { ...sources[k]!, found: { ...found, each: null } };
  }
}

export function toBook(tables: Tables): Book {
  const { items, cargo, lists, skills, knowledge } = tables;
  const open = createOpener(items, lists), skillName = namesOf(skills);
  const things = [...items.map((i): [Key, Row] => [`Item:${Number(i.id)}`, i]), ...cargo.map((c): [Key, Row] => [`Cargo:${Number(c.id)}`, c])];

  const crops = cropsFrom(tables, { open, needs: (r) => needs(r, skillName), tool: toolOf, trains: (r) => trainsOf(r, skillName) });
  const { recipes, makes } = recipesFrom({ ...tables, crafting: withoutPlants(tables.crafting, crops) }, open, skillName), sources = sourcesFrom(tables, makes, open, skillName);
  for (const r of crops.recipes) {
    recipes[r.id] = r;
    for (const k of Object.keys(r.gives) as Key[]) (makes[k] ??= []).push(r.id);
  }
  addFound({ recipes, makes, sources }, tables, crops, open, skillName);
  addUngathered(sources, things);
  const needed = new Set(Object.values(recipes).flatMap((r) => r.learn));
  return {
    recipes, makes, sources, patches: crops.patches,
    tiers: Object.fromEntries(things.map(([k, row]) => [k, Math.max(0, Number(row.tier))])),
    currency: things.filter(([, row]) => row.tag === 'Currency').map(([k]) => k),
    crafts: Object.fromEntries(tables.crafting.map((r) => [Number(r.id), { actions: Number(r.actions_required) || 0, gives: list<Stack>(r.crafted_item_stacks).map((s): [Key, number] => [key(s), s.quantity]) }])),
    skills: Object.fromEntries(skillName), tools: toolsFrom(tables, skillName),
    knowledge: Object.fromEntries(knowledge.filter((n) => needed.has(Number(n.id))).map((n) => [Number(n.id), String(n.name)])),
  };
}

/** Change the number in the name whenever `Book` changes, so an older kept file isn't used. */
export const createBook = (shelf: Shelf, get?: typeof fetch) => createKept(shelf, 'recipes-12', async (download) => {
  // One at a time: the biggest is 12 MB, and there's no hurry.
  const items = await download('item_desc'), cargo = await download('cargo_desc'), lists = await download('item_list_desc');
  const extraction = await download('extraction_recipe_desc'), resources = await download('resource_desc'), skills = await download('skill_desc'), stations = await download('building_type_desc');
  const knowledge = await download('secondary_knowledge_desc');
  const tools = await download('tool_desc'), equipment = await download('equipment_desc');
  const placing = await download('placeable_placement_desc'), tending = await download('placeable_interaction_desc'), growing = await download('placeable_growth_desc');
  return toBook({ items, cargo, lists, extraction, resources, skills, stations, knowledge, tools, equipment, placing, tending, growing, crafting: await download('crafting_recipe_desc') });
}, get);
