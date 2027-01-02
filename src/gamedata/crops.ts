import type { How } from '../shared/model.ts';
import type { Given, Key, Patch, Recipe, ToolNeed } from '../planner/book.ts';
import type { Row } from './download.ts';
import { key, list, type Stack, type Yield } from './rewards.ts';

/** What can be put down, what you do to it after that, and what it turns into by itself. */
export interface Planting { placing: Row[]; tending: Row[]; growing: Row[] }
interface Reading { open: (stacks: Stack[]) => Map<Key, Yield>; needs: (r: Row) => [string, number]; tool: (r: Row) => ToolNeed | undefined; trains: (r: Row) => string }

/** What a planted crop needs, by what the game calls it. Other things you can put down, such as traps, need neither. */
const HOW = new Map<unknown, How>([['Fertilizer', 'fertilise'], ['Water', 'water']]);
/** The ground they're planted on. A river platform works too. */
const GROUND = 'Fertile Ground';

/** One kind of seed, from planting it to what the harvest gives. `stages` are what it's called in between. */
interface Chain { id: number; seed: Key; seeds: number; skill: string; level: number; tool: ToolNeed | undefined; trains: string; then: [Key, number][]; how: How[]; stages: number[]; raw: Key[]; gives: Map<Key, Yield> }

const turnsInto = (x: unknown) => list<{ placeable_id: number }>(x)[0]?.placeable_id;

function chainsFrom({ placing, tending, growing }: Planting, { open, needs, tool, trains }: Reading): Chain[] {
  const tend = new Map(tending.filter((r) => HOW.has(r.verb_phrase)).map((r) => [Number(r.placeable_id), r]));
  const harvest = new Map(tending.filter((r) => r.verb_phrase === 'Harvest').map((r) => [Number(r.placeable_id), list<Stack>(r.on_destroy_yield)]));
  const grown = new Map(growing.map((r) => [Number(r.placeable_id), turnsInto(r.outcomes_v2)]));
  return placing.flatMap((r) => {
    const stages = [Number(r.placed_placeable_id)], then: Chain['then'] = [], how: How[] = [], seed = r.input_item as Stack;
    let now = stages[0], improves = '';
    for (let t = tend.get(now ?? 0); t && how.length < HOW.size; t = tend.get(now ?? 0)) {
      const [used] = list<Stack>(t.consumed_item_stacks);
      if (!used) return [];
      then.push([key(used), used.quantity]);
      how.push(HOW.get(t.verb_phrase)!);
      improves ||= trains(t);
      stages.push(now = turnsInto(t.on_destroy_outcomes) ?? 0);
    }
    const last = grown.get(now ?? 0), crop = harvest.get(last ?? 0);
    if (!how.length || !last || !crop?.length) return [];
    const [skill, level] = needs(r);
    return [{ id: Number(r.id), seed: key(seed), seeds: seed.quantity, skill, level, tool: tool(r), trains: improves, then, how, stages: [...stages, last], raw: crop.map(key), gives: open(crop) }];
  });
}

export interface Crops {
  recipes: Recipe[];
  patches: Record<number, Patch>;
  /** Seeds that only come from wild plants. */
  wild: Set<Key>;
  /** What harvesting gives before it's opened up. The game still has recipes for getting these from a whole plant. */
  raw: Set<Key>;
  gives: Set<Key>;
}

/** One recipe for each crop. Wild seeds grow into the same thing as the crop's own, so they share one. */
export function cropsFrom(planting: Planting, reading: Reading): Crops {
  const chains = chainsFrom(planting, reading), crops: Crops = { recipes: [], patches: {}, wild: new Set(), raw: new Set(), gives: new Set() };
  for (const own of chains) {
    const back = own.gives.get(own.seed), [crop] = [...own.gives].filter(([k]) => k !== own.seed).sort(([, a], [, b]) => b.average - a.average)[0] ?? [];
    if (!back || !crop) continue;
    const wild = chains.find((c) => !c.gives.has(c.seed) && c.gives.has(own.seed) && c.gives.has(crop)), start = wild ?? own;
    // A number no craft has, because the two are numbered separately.
    const id = -own.id;
    const gives = [...own.gives].filter(([k]) => k !== start.seed).map(([k, y]): [Key, Given] => [k, { average: y.average, sure: y.sure }]);
    crops.recipes.push({
      id, word: 'Plant', skill: start.skill, level: start.level, trains: start.trains, uses: [[start.seed, start.seeds], ...start.then], gives: Object.fromEntries(gives), station: GROUND, unpacks: false, learn: [],
      // Looking after it and harvesting it take the same one.
      ...(start.tool && { tool: start.tool }),
      grow: { crop, own: [own.seed, own.seeds], returns: back.average, how: start.how },
    });
    if (wild) crops.wild.add(wild.seed);
    for (const k of own.raw) crops.raw.add(k);
    for (const k of own.gives.keys()) crops.gives.add(k);
    for (const { stages } of wild ? [own, wild] : [own]) {
      stages.forEach((what, i) => { crops.patches[what] = { recipe: id, state: (['ready', 'wait'] as const)[stages.length - 1 - i] ?? 'started', done: i + 1 }; });
    }
  }
  return crops;
}
