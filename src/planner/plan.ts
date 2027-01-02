import type { Goal, Word } from '../shared/model.ts';
import { ANYONE, effortOf, rankOf, simplest, type Book, type Given, type Growing, type Key, type Recipe } from './book.ts';
import { inGround, joinFields, newField, regrowing, roundsOf, type Field } from './field.ts';

/** Somewhere you keep things. Nothing needs collecting from what's already on you. */
export interface Pile { place: string; onYou: boolean; has: Map<Key, number> }

/** Something from a craft that's already started. Its ingredients are gone, so what it makes counts instead. */
export interface Coming {
  state: 'ready' | 'wait' | 'started'; place: string; key: Key; quantity: number; about: boolean;
  /** For started: what to call it, and the skill that working on it improves. */
  word: Word; trains: string;
  /** For waiting: when it's done in milliseconds, if that's known, and whether it's still in a queue. */
  until: number | null; queued: boolean;
  /** For started: from 0 to 1. */
  done: number;
  /** For something planted: which one it is, its recipe, and what it still needs. One patch gives several things, and each is its own `Coming`. */
  patch?: { id: string; recipe: number; uses: [Key, number][] };
}

/** How much of a step one goal needs. Together they can come to more than the step, because two goals can need the same craft. */
export interface Share { goal: Key; quantity: number; uses: [Key, number][]; field?: Field }

/** `skill` and `level` are what it takes. `trains` is the skill that improves by doing it. Both are empty when there's none. `field` is only for crops. */
interface Base { stage: number; key: Key; quantity: number; skill: string; level: number; trains: string; shares: Share[]; field?: Field }
export type Step = Base & (
  | { kind: 'gather' }
  | { kind: 'collect'; from: string; coming: boolean; about: boolean }
  | { kind: 'wait'; from: string; until: number | null; queued: boolean; about: boolean }
  | { kind: 'finish'; word: Word; from: string; done: number; about: boolean }
  | { kind: 'make'; uses: [Key, number][]; about: boolean; recipe: number });

/** Seeds that come back from what's planted in this plan. `seeds` is how many there are after the first harvest. */
interface Sown { key: Key; stage: number; seeds: number; behind: Part[]; goals: Set<Key> }
/** A planted patch that's being looked after. */
interface Tended { step: Step; stage: number; behind: Part[]; goals: Set<Key> }
/** Some of a step, and leftovers with what's behind them. `goals` are the ones that count it already. */
interface Part { step: Step; quantity: number; uses: [Key, number][]; field?: Field }
interface Spare { stage: number; left: number; behind: Part[]; goals: Set<Key> }
type Unshared<T> = T extends unknown ? Omit<T, 'shares'> : never;

const TINY = 1e-9;
const NO_SKILL = { skill: '', level: 0, trains: '' };

/** How much of something one craft makes. Only for recipes from `waysOf`, which leaves out any that don't make it. */
export const givenBy = (r: Recipe, k: Key): Given => r.gives[k]!;

/** Works out every step towards all the goals, in priority order. Each thing you own is only promised once. */
export function createPlanner(book: Book, able = ANYONE) {
  const { effort, recipe: best } = simplest(book, able);
  const ways = new Map<Key, Recipe[]>(), regrow = regrowing(Object.values(book.recipes));
  /** The recipes for something, simplest first. Any you can't make come last, unless there's no other way. */
  function waysOf(k: Key): Recipe[] {
    let found = ways.get(k);
    if (!found) {
      const rank = (r: Recipe) => (best.get(k) === r.id ? -1 : rankOf(r, able));
      const cost = (r: Recipe) => Math.min(Number.MAX_VALUE, effortOf(r, effort, able) / givenBy(r, k).average);
      found = (book.makes[k] ?? []).flatMap((id) => {
        const r = book.recipes[id];
        return r?.gives[k] ? [r] : [];
      }).sort((a, b) => rank(a) - rank(b) || cost(a) - cost(b) || a.id - b.id);
      ways.set(k, found);
    }
    return found;
  }

  /** `saved` holds the recipes the player chose. They always come first. */
  function plan(goals: Goal[], piles: Pile[], under: Coming[] = [], saved: Record<string, number> = {}): Step[] {
    const pool = piles.map((p) => ({ ...p, has: new Map(p.has) }));
    const order = ['ready', 'wait', 'started'];
    const coming = under.map((c) => ({ ...c, left: c.quantity })).sort((a, b) => order.indexOf(a.state) - order.indexOf(b.state) || (a.until ?? Infinity) - (b.until ?? Infinity) || 0);
    const steps: Step[] = [], chosen = new Map<Key, Recipe>(), spare = new Map<Key, Spare[]>(), readied = new Map<Key, Omit<Spare, 'left'>>(), sown = new Map<Key, Sown>(), tended = new Map<string, Tended>();
    /** The goal being planned, and the steps it shares because it uses their leftovers. */
    let goal: Key = 'Item:0';
    const lent: Part[] = [];
    /** Steps for bait, and for the seeds that start a crop that's planted again. It's the same amount however many crafts it's for. */
    const whole = new Set<Step>();
    const keepWhole = (made: Step[]) => { for (const s of made) whole.add(s); };
    const usesOf = (s: Unshared<Step>) => (s.kind === 'make' ? s.uses : []);
    const shareOf = (s: Unshared<Step>): Share => ({ goal, quantity: s.quantity, uses: usesOf(s), ...(s.field && { field: s.field }) });
    const add = (s: Unshared<Step>): Step => {
      const step: Step = { ...s, shares: [shareOf(s)] };
      steps.push(step);
      return step;
    };
    const partOf = (step: Step): Part => ({ step, quantity: step.quantity, uses: usesOf(step), ...(step.field && { field: step.field }) });
    /** Leftovers are never more than one craft's worth, so that's how much of the steps behind them another goal needs. */
    function oneCraft(parts: Part[], crafts: number): Part[] {
      const all = new Map<Step, Part>();
      for (const one of parts) {
        const { step, quantity, uses, field } = one, part = (n: number) => Math.ceil(n / crafts - TINY);
        const old = all.get(step), more = whole.has(step) ? one : field ? somePatches(one, field, part(field.count)) : { step, quantity: part(quantity), uses: uses.map(([u, n]): [Key, number] => [u, part(n)]) };
        all.set(step, old ? { step, ...sum(step, old, more) } : more);
      }
      return [...all.values()];
    }
    /** Patches are only ever whole, and so is what goes on each one. One that's in the ground already stays as it is. */
    function somePatches(part: Part, field: Field, count: number): Part {
      const { step, quantity, uses } = part, recipe = step.kind === 'make' ? book.recipes[step.recipe] : undefined;
      if (field.ground.length || !recipe) return part;
      const on = uses.map(([u, n], i): [Key, number] => [u, i ? (n / field.count) * count : Math.min(n, count * seedsFor(recipe, u))]);
      return { step, quantity: (quantity / field.count) * count, uses: on, field: { ...field, count } };
    }
    function borrow(from: Pick<Spare, 'behind' | 'goals'>) {
      lent.push(...from.behind);
      if (from.goals.has(goal)) return;
      from.goals.add(goal);
      for (const { step, ...more } of from.behind) {
        const old = step.shares.find((o) => o.goal === goal);
        if (old) Object.assign(old, sum(step, old, more));
        else step.shares.push({ goal, ...more });
      }
    }
    const keyOf = (g: Goal): Key => `${g.type}:${g.id}`;
    const wanted = new Set(goals.map(keyOf));
    const inPlaces = (k: Key) => pool.reduce((sum, p) => sum + (p.has.get(k) ?? 0), 0);
    const left = (k: Key) => inPlaces(k) + coming.reduce((sum, c) => sum + (c.key === k ? c.left : 0), 0);

    /** What's on you first, then the biggest piles, so there are fewer places to visit. */
    function take(k: Key, quantity: number) {
      const from: [Pile, number][] = [];
      const order = pool.filter((p) => p.has.get(k)).sort((a, b) => Number(b.onYou) - Number(a.onYou) || b.has.get(k)! - a.has.get(k)!);
      for (const p of order) {
        const n = Math.min(quantity, p.has.get(k)!);
        if (!n) break;
        p.has.set(k, p.has.get(k)! - n);
        quantity -= n;
        from.push([p, n]);
      }
      return { from, short: quantity };
    }

    /** The recipe to use, or null to gather it. The same item gets the same recipe, unless that would go round in a circle. */
    function choose(k: Key, quantity: number, path: Set<Key>): Recipe | null {
      const open = (r: Recipe) => r.uses.every(([u]) => !path.has(u));
      const crafts = (r: Recipe) => Math.ceil(quantity / givenBy(r, k).average - TINY);
      const ways = waysOf(k).filter(open), mine = ways.find((r) => r.id === saved[k] && !r.never);
      if (mine && (!mine.unpacks || mine.uses.every(([u, n]) => left(u) >= n * crafts(mine)))) return mine;
      const before = chosen.get(k);
      if (before) return open(before) ? before : null;
      const first = ways.find((r) => !r.unpacks), worst = first ? rankOf(first, able) : Infinity;
      // Things that are goals themselves are being saved, so they don't count as there to use.
      const ready = ways.find((r) => rankOf(r, able) <= worst && r.uses.every(([u, n]) => !wanted.has(u) && left(u) >= n * crafts(r)));
      if (ready) return ready;
      return book.sources[k]?.main ? null : first ?? null;
    }

    /** `ready` is the stage it's ready after. `gatherFrom` is the first stage that what's left can be gathered in. */
    interface Made { stage: number; crafts: number; extra: number }
    interface Got { ready: number; collect: [Pile, number][]; gather: number; gatherFrom: number }
    /** Counts on something that's under way. Gives the stage it's ready after. `quiet` is for seeds to plant: the line for the crop they come with already covers them. */
    function countOn(c: Coming, quantity: number, path: Set<Key>, quiet: boolean): number {
      const { patch } = c, field = patch && inGround(patch.id);
      if (patch && c.state === 'started') return tend(c, patch, quantity, path);
      if (patch && quiet && steps.some((s) => s.field?.ground.includes(patch.id))) return 1;
      const step = { stage: 1, key: c.key, quantity, ...NO_SKILL, ...(field && { field, trains: c.trains }), from: c.place, about: c.about };
      if (c.state === 'ready') add({ ...step, kind: 'collect', coming: true });
      else if (c.state === 'wait') add({ ...step, kind: 'wait', until: c.until, queued: c.queued });
      else add({ ...step, kind: 'finish', word: c.word, done: c.done, trains: c.trains });
      return 1;
    }
    /** Gives a planted patch what it still needs. That's once for each patch, whoever gets what it grows. */
    function tend({ key, about, trains }: Coming, { id, uses, recipe }: NonNullable<Coming['patch']>, quantity: number, path: Set<Key>): number {
      const before = tended.get(id);
      if (before) {
        const { step } = before, old = step.shares.find((s) => s.goal === goal), more = step.key === key ? quantity : 0;
        step.quantity += more;
        if (old) old.quantity += more;
        else step.shares.push({ ...shareOf(step), quantity: more || step.quantity });
        borrow(before);
        lent.push(partOf(step));
        return before.stage;
      }
      const first = steps.length, borrowed = lent.length, stage = getAll(uses, new Set(path).add(key));
      const behind = [...steps.slice(first).map(partOf), ...lent.slice(borrowed)];
      const step = add({ kind: 'make', stage, key, quantity, ...NO_SKILL, trains, uses, about, recipe, field: inGround(id) });
      tended.set(id, { step, stage, behind, goals: new Set([goal]) });
      return stage;
    }
    /** Finds or makes some of an item. `held` is where the goal keeps what it has already, in case that can be planted to get more. */
    function need(k: Key, quantity: number, path: Set<Key>, { quiet = false, held = [] }: { quiet?: boolean; held?: [Pile, number][] } = {}): Got {
      const { from, short } = take(k, quantity);
      const collect = from.filter(([p]) => !p.onYou);
      const got: Got = { ready: collect.length ? 1 : 0, collect, gather: 0, gatherFrom: 1 };
      let rest = short;
      for (const c of coming.filter((one) => one.key === k)) {
        const n = Math.min(rest, c.left);
        if (n <= TINY) continue;
        c.left -= n;
        rest -= n;
        got.ready = Math.max(got.ready, countOn(c, n, path, quiet));
      }
      for (const s of spare.get(k) ?? []) {
        const n = Math.min(rest, s.left);
        if (n <= TINY) continue;
        s.left -= n;
        rest -= n;
        got.ready = Math.max(got.ready, s.stage);
        borrow(s);
      }
      if (rest <= TINY) return got;
      const recipe = choose(k, rest, path);
      if (!recipe) {
        // What a patch in the ground gives is an average, so what's left may not be whole.
        got.gather = Math.ceil(rest - TINY);
        got.gatherFrom = 1 + getFirst(k, path);
        got.ready = Math.max(got.ready, got.gatherFrom);
        return got;
      }
      chosen.set(k, recipe);
      const first = steps.length, borrowed = lent.length;
      const { stage, crafts, extra } = growSeeds(k, { quantity, rest, held, got, recipe }, path) ?? getRest(k, rest, recipe, path);
      const mine = steps.slice(first).map(partOf);
      if (extra > 0) spare.set(k, [...(spare.get(k) ?? []), { stage, left: extra, behind: oneCraft([...mine, ...lent.slice(borrowed)], crafts), goals: new Set([goal]) }]);
      got.ready = Math.max(got.ready, stage);
      return got;
    }

    /** Makes or plants all of what's missing. `extra` is how many more than that it gives. */
    function getRest(k: Key, rest: number, recipe: Recipe, path: Set<Key>): Made {
      const { average } = givenBy(recipe, k), crafts = Math.ceil(rest / average - TINY);
      return { stage: recipe.grow ? plant(k, crafts, recipe, recipe.grow, path) : make(k, crafts, recipe, path), crafts, extra: Math.floor(crafts * average - rest + TINY) };
    }

    /**
     * Gets what has to be used before gathering something, such as bait. Gives the stage it's ready after.
     * It's only ever enough for one place, because how many you'll need is down to luck.
     */
    function getFirst(k: Key, path: Set<Key>): number {
      const before = readied.get(k), uses = (book.sources[k]?.first?.uses ?? []).filter(([u]) => !path.has(u));
      if (before) { borrow(before); return before.stage; }
      if (!uses.length) return 0;
      const first = steps.length, borrowed = lent.length, inside = new Set(path).add(k);
      let stage = 0;
      for (const [u, n] of uses) {
        const got = need(u, n, inside);
        collect(u, got.collect);
        gather(u, got.gatherFrom, got.gather);
        stage = Math.max(stage, got.ready);
      }
      const mine = steps.slice(first).map(partOf);
      keepWhole(steps.slice(first));
      readied.set(k, { stage, behind: oneCraft([...mine, ...lent.slice(borrowed)], 1), goals: new Set([goal]) });
      return stage;
    }

    /** Nothing has to happen before collecting, so it's all in the first stage. */
    function collect(k: Key, from: [Pile, number][]) {
      for (const [p, quantity] of from) add({ kind: 'collect', stage: 1, key: k, quantity, ...NO_SKILL, from: p.place, coming: false, about: false });
    }
    function gather(k: Key, stage: number, quantity: number) {
      const { skill, level, trains } = book.sources[k] ?? NO_SKILL;
      if (quantity) add({ kind: 'gather', stage, key: k, quantity, skill, level, trains });
    }
    /** Gets everything something takes, and gives the stage it can be done in, which is never before `from`. Seeds are gathered as early as they can be, because that's how growing anything starts. `few` means there aren't seeds for every patch. */
    function getAll(uses: [Key, number][], inside: Set<Key>, from = 1, seed?: Key, few = false): number {
      const parts = uses.map(([u, n]) => {
        const first = steps.length, got = need(u, n, inside, { quiet: u === seed });
        if (few && u === seed) keepWhole(steps.slice(first));
        return { u, got };
      });
      const stage = Math.max(from, ...parts.map((p) => 1 + p.got.ready));
      for (const { u, got } of parts) {
        const first = steps.length;
        collect(u, got.collect);
        gather(u, u === seed ? got.gatherFrom : stage - 1, got.gather);
        if (few && u === seed) keepWhole(steps.slice(first));
      }
      return stage;
    }

    /** Plants some patches, starting with `seeds`. When those are ones you get `back` from an earlier crop, there's nothing to fetch. */
    function sow(k: Key, patches: number, recipe: Recipe, seeds: [Key, number], path: Set<Key>, back?: { from: number; quantity?: number }): number {
      const rest = recipe.uses.slice(1).map(([u, n]): [Key, number] => [u, n * patches]);
      const stage = getAll(back ? rest : [seeds, ...rest], new Set(path).add(k), back?.from, seeds[0], seeds[1] < patches * seedsFor(recipe, seeds[0]));
      add({
        kind: 'make', stage, key: k, quantity: back?.quantity ?? patches * givenBy(recipe, k).average, skill: recipe.skill, level: recipe.level, trains: recipe.trains,
        uses: [seeds, ...rest], about: true, recipe: recipe.id, field: newField(patches, !!back),
      });
      return stage;
    }
    /**
     * Plants the crop's own seeds first. If there aren't enough, the rest starts from wild seeds at the same time.
     * Crops without wild seeds are planted again with what they give back, so they only need enough seeds for one patch.
     */
    function plant(k: Key, patches: number, recipe: Recipe, { own: [own, each] }: Growing, path: Set<Key>): number {
      const [start, first] = recipe.uses[0]!, here = Math.floor(inPlaces(own) / each);
      if (start === own) return replant(k, patches, recipe, recipe.grow!, path, here);
      const mine = k === own ? 0 : Math.min(patches, here), wild = patches - mine;
      return Math.max(mine && sow(k, mine, recipe, [own, mine * each], path), wild && sow(k, wild, recipe, [start, wild * first], path));
    }
    /** `here` is how many patches there are seeds for right now. Seeds still on their way only count when that's none. */
    function replant(k: Key, patches: number, recipe: Recipe, { own: [own, each], returns }: Growing, path: Set<Key>, here: number): number {
      const before = sown.get(own), spares = (spare.get(own) ?? []).reduce((sum, s) => sum + s.left, 0);
      const have = Math.min(patches, here || Math.floor((left(own) + spares) / each + TINY));
      if (!have && before) {
        // The same crop is all one field, so only getting the seeds is shared. Something else from them has to wait for its harvest.
        const same = before.key === k;
        borrow(same ? { ...before, behind: before.behind.filter((p) => p.step.key !== k) } : before);
        return sow(k, patches, recipe, [own, Math.min(patches * each, before.seeds)], path, { from: before.stage + (same ? 0 : 1) });
      }
      const first = steps.length, borrowed = lent.length, now = Math.max(1, have), stage = sow(k, patches, recipe, [own, now * each], path);
      const behind = oneCraft([...steps.slice(first).map(partOf), ...lent.slice(borrowed)], patches);
      if (!before) sown.set(own, { key: k, stage, seeds: Math.floor(now * returns / each + TINY) * each, behind, goals: new Set([goal]) });
      return stage;
    }

    /**
     * Grows more of a crop's seeds from the ones there are, because making every one takes far more. Without enough for one patch, only those are made.
     * Gives null when that doesn't help: there's enough to make them all now, or it isn't a seed.
     */
    function growSeeds(k: Key, { quantity, rest, held, got, recipe }: { quantity: number; rest: number; held: [Pile, number][]; got: Got; recipe: Recipe }, path: Set<Key>): Made | null {
      const more = regrow.get(k), each = more?.grow?.own[1] ?? 0, { average } = givenBy(recipe, k);
      if (!more?.grow || recipe.unpacks || quantity <= each || more.uses.slice(1).some(([u]) => path.has(u))) return null;
      if (recipe.uses.every(([u, n]) => left(u) >= n * Math.ceil(rest / average - TINY))) return null;
      const kept = held.reduce((sum, [, n]) => sum + n, 0), have = quantity - rest + kept, start = Math.max(have, each), gain = more.grow.returns - each, before = sown.get(k);
      got.collect.push(...held.filter(([p]) => !p.onYou));
      let ready = Math.max(got.ready, got.collect.length ? 1 : 0);
      if (have < each && before) {
        borrow(before);
        ready = Math.max(ready, before.stage);
      } else if (have < each) {
        const first = steps.length;
        ready = Math.max(ready, make(k, Math.ceil((each - have) / average - TINY), recipe, path));
        keepWhole(steps.slice(first));
      }
      const crafts = Math.max(1, Math.ceil((quantity + kept - start) / gain - TINY)), total = start + crafts * gain;
      const stage = sow(k, crafts, more, [k, Math.min(crafts, Math.floor(start / each + TINY)) * each], path, { from: ready + 1, quantity: total });
      return { stage, crafts, extra: Math.floor(total - quantity - kept + TINY) };
    }
    function make(k: Key, crafts: number, recipe: Recipe, path: Set<Key>): number {
      const stage = getAll(recipe.uses.map(([u, n]) => [u, n * crafts]), new Set(path).add(k));
      const { average, sure } = givenBy(recipe, k);
      add({
        kind: 'make', stage, key: k, quantity: Math.floor(crafts * average + TINY), skill: recipe.skill, level: recipe.level, trains: recipe.trains,
        uses: recipe.uses.map(([u, n]) => [u, n * crafts]), about: !sure, recipe: recipe.id,
      });
      return stage;
    }

    // A finished goal's items stay aside until it's removed.
    for (const g of goals) if (g.finished) take(keyOf(g), g.quantity);
    for (const g of goals) {
      if (g.finished) continue;
      goal = keyOf(g);
      const { from: held, short } = take(goal, g.quantity);
      if (!short) continue;
      const got = need(goal, short, new Set(), { held });
      collect(goal, got.collect);
      gather(goal, got.gatherFrom, got.gather);
    }
    return inOrder(merge(atOnce(steps)).map((s) => inFull(s, book)), book);
  }
  return { plan, waysOf };
}

/** How many seeds one patch takes. A crop can have two kinds. */
const seedsFor = ({ uses: [start], grow }: Recipe, seed: Key) => (start?.[0] === seed ? start[1] : grow?.own[1] ?? 0);

/** Adds up two lists of the same ingredients, in the same order. */
const plus = (a: Share['uses'], b: Share['uses']) => a.map(([k, n], i): [Key, number] => [k, n + (b[i]?.[1] ?? 0)]);

type Amount = Pick<Share, 'quantity' | 'uses' | 'field'>;
function joined(a: { field?: Field }, b: { field?: Field }): { field?: Field } {
  const field = joinFields(a.field, b.field);
  return field ? { field } : {};
}
/** Never more than the whole step. */
const sum = (step: Step, a: Amount, b: Amount): Amount => ({
  quantity: Math.min(step.quantity, a.quantity + b.quantity),
  uses: plus(a.uses, b.uses).map(([k, n], i) => [k, Math.min((step.kind === 'make' ? step.uses[i]?.[1] : undefined) ?? Infinity, n)]),
  ...joined(a, b),
});

function join(some: Share[], more: Share[]): Share[] {
  const all = new Map(some.map((s) => [s.goal, s]));
  for (const s of more) {
    const old = all.get(s.goal);
    all.set(s.goal, old ? { ...old, quantity: old.quantity + s.quantity, uses: plus(old.uses, s.uses), ...joined(old, s) } : s);
  }
  return [...all.values()];
}

/** Steps with the same one of these are the same step. A crop can start from different seeds, and one that's planted already takes less. */
const idOf = (s: Step) => [s.stage, s.kind, s.key, 'from' in s ? s.from : '', s.kind === 'make' ? s.recipe : '', s.field ? `${s.field.ground.length > 0} ${s.kind === 'make' ? s.uses[0]?.[0] : ''}` : ''].join('|');

/** Adds a step to one that's the same. */
function addTo(old: Step, s: Step): void {
  old.quantity += s.quantity;
  old.shares = join(old.shares, s.shares);
  if ('about' in old && 'about' in s) old.about ||= s.about;
  // Several at one station are only all done when the last one is.
  if (old.kind === 'wait' && s.kind === 'wait') {
    old.until = old.until === null || s.until === null ? null : Math.max(old.until, s.until);
    old.queued ||= s.queued;
  }
  if (old.kind === 'finish' && s.kind === 'finish') old.done = Math.min(old.done, s.done);
  if (old.kind === 'make' && s.kind === 'make') old.uses = [...startWith(old, s), ...plus(old.uses, s.uses).slice(1)];
  Object.assign(old, joined(old, s));
}

/** The first ingredient of two joined crafts. Seeds that come back aren't more to start with. */
function startWith(old: Step & { kind: 'make' }, s: Step & { kind: 'make' }): Share['uses'] {
  const [a] = old.uses, [b] = s.uses;
  if (!a || !b) return [];
  if (old.field?.again && s.field?.again) return [[a[0], Math.max(a[1], b[1])]];
  return [s.field?.again ? a : old.field?.again ? b : [a[0], a[1] + b[1]]];
}

/** What a harvest gives is an average until everything is added up. Then it's made whole, and how many rounds it takes is known. */
function inFull(s: Step, book: Book): Step {
  const { field } = s, recipe = s.kind === 'make' ? book.recipes[s.recipe] : undefined, most = s.kind === 'make' ? s.uses : [];
  if (!field) return s;
  const whole = (n: number) => Math.max(1, Math.floor(n + TINY));
  const withRounds = (f: Field, seeds = 0): Field => ({ ...f, rounds: recipe && !f.ground.length ? roundsOf(f.count, seeds, recipe) : 1 });
  const shares = s.shares.map((o): Share => {
    const uses = o.uses.map(([k, n], i): [Key, number] => [k, Math.min(n, most[i]?.[1] ?? n)]), mine = o.field ?? field;
    return { ...o, quantity: whole(Math.min(o.quantity, s.quantity)), uses, field: withRounds({ ...mine, count: Math.min(mine.count, field.count) }, uses[0]?.[1]) };
  });
  return { ...s, quantity: whole(s.quantity), field: withRounds(field, most[0]?.[1]), shares };
}

/** Everything you gather is gathered in one go, in the first stage that needs any of it. */
function atOnce(steps: Step[]): Step[] {
  const first = new Map<Key, number>();
  for (const s of steps) if (s.kind === 'gather') first.set(s.key, Math.min(s.stage, first.get(s.key) ?? Infinity));
  return steps.map((s) => (s.kind === 'gather' ? { ...s, stage: first.get(s.key) ?? s.stage } : s));
}

/** The same step for several goals becomes one. */
function merge(steps: Step[]): Step[] {
  const all = new Map<string, Step>();
  for (const s of steps) {
    const id = idOf(s), old = all.get(id);
    if (old) addTo(old, s);
    else all.set(id, { ...s });
  }
  return [...all.values()];
}

/** Filling a bucket is a craft to the game, but it's really fetching water. */
export const isGathering = (word: Word | undefined) => word === 'Fill';

/** In each stage: what's already under way, gathering, harvesting, collecting one place at a time, then crafts. */
function inOrder(steps: Step[], book: Book): Step[] {
  const places = [...new Set(steps.map((s) => (s.kind === 'collect' ? s.from : '')))], kinds = ['wait', 'finish', 'gather', 'collect', 'make'];
  const place = (s: Step) => {
    if (s.kind === 'collect' && !s.field) return places.indexOf(s.from);
    // Wild seeds come first, because growing anything starts with them.
    return s.kind === 'gather' && book.sources[s.key]?.found?.each ? -2 : -1;
  };
  const kind = (s: Step) => kinds.indexOf(s.kind === 'make' && isGathering(book.recipes[s.recipe]?.word) ? 'gather' : s.kind);
  return steps.sort((a, b) => a.stage - b.stage || kind(a) - kind(b) || place(a) - place(b));
}
