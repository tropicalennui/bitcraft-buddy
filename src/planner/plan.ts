import type { Goal, Word } from '../shared/model.ts';
import { ANYONE, effortOf, givenBy, rankOf, simplest, type Book, type Key, type Recipe } from './book.ts';
import { createCrops, inFull, somePatches } from './crops.ts';
import { takesOff } from './tools.ts';
import { inGround, joinFields, regrowing, type Field } from './field.ts';

/** Somewhere you keep things. Nothing needs collecting from what's already on you. */
export interface Pile { place: string; onYou: boolean; has: Map<Key, number> }

/** Something from a craft that's already started. Its ingredients are gone, so what it makes counts instead. */
export interface Coming {
  state: 'ready' | 'wait' | 'started'; place: string; key: Key; quantity: number; about: boolean;
  /** For started: what to call it, and the skill that working on it improves. */
  word: Word; trains: string;
  /** For waiting: when it's done in milliseconds, if that's known, and whether it's still in a queue. */
  until: number | null; queued: boolean;
  /** For started: from 0 to 1, and the number of its recipe. */
  done: number; recipe?: number;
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
  | { kind: 'finish'; word: Word; from: string; done: number; about: boolean; recipe?: number }
  | { kind: 'make'; uses: [Key, number][]; about: boolean; recipe: number });

/** Some of a step. */
export interface Part { step: Step; quantity: number; uses: [Key, number][]; field?: Field }
/** The steps behind something several goals can use. `goals` are the ones that count them already. */
export interface Behind { behind: Part[]; goals: Set<Key> }
/** Leftovers, with what's behind them. */
interface Spare extends Behind { stage: number; left: number }
/** What's been added since something began. With `crafts`, `behind` only has one craft's worth. `keepWhole` is for what's the same amount however many crafts it's for. */
export interface Trail { behind: (crafts?: number) => Behind; keepWhole: () => void }
/** Something made or planted: the stage that's in, and how many more than needed it gives. `fetch` is what the goal has already that has to be collected for it. */
export interface Made { stage: number; crafts: number; extra: number; fetch: [Pile, number][] }
export type Unshared<T> = T extends unknown ? Omit<T, 'shares'> : never;

const TINY = 1e-9;
const NO_SKILL = { skill: '', level: 0, trains: '' };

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

  /** `saved` holds the recipes the player chose. They always come first. `belt` is the toolbelt, which is only used up to make a better tool. */
  function plan(goals: Goal[], piles: Pile[], under: Coming[] = [], saved: Record<string, number> = {}, belt?: Pile): Step[] {
    const worn = new Map(belt?.has);
    const pool = piles.map((p) => ({ ...p, has: new Map(p.has) }));
    const order = ['ready', 'wait', 'started'];
    const coming = under.map((c) => ({ ...c, left: c.quantity })).sort((a, b) => order.indexOf(a.state) - order.indexOf(b.state) || (a.until ?? Infinity) - (b.until ?? Infinity) || 0);
    const steps: Step[] = [], chosen = new Map<Key, Recipe>(), spare = new Map<Key, Spare[]>(), readied = new Map<Key, Behind & { stage: number }>();
    /** The goal being planned, and the steps it shares because it uses their leftovers. */
    let goal: Key = 'Item:0';
    const lent: Part[] = [];
    /** Steps for bait, and for the seeds that start a crop that's planted again. It's the same amount however many crafts it's for. */
    const whole = new Set<Step>();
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
        const old = all.get(step), more = whole.has(step) ? one : field ? somePatches(one, field, part(field.count), book.recipes) : { step, quantity: part(quantity), uses: uses.map(([u, n]): [Key, number] => [u, part(n)]) };
        all.set(step, old ? { step, ...sum(step, old, more) } : more);
      }
      return [...all.values()];
    }
    /** Keeps track of the steps added from here on, and the leftovers they use. */
    function follow(): Trail {
      const first = steps.length, borrowed = lent.length;
      return {
        behind(crafts) {
          const parts = [...steps.slice(first).map(partOf), ...lent.slice(borrowed)];
          return { behind: crafts === undefined ? parts : oneCraft(parts, crafts), goals: new Set([goal]) };
        },
        keepWhole() { for (const s of steps.slice(first)) whole.add(s); },
      };
    }
    function borrow(from: Behind) {
      lent.push(...from.behind);
      if (from.goals.has(goal)) return;
      from.goals.add(goal);
      for (const { step, ...more } of from.behind) {
        const old = step.shares.find((o) => o.goal === goal);
        if (old) Object.assign(old, sum(step, old, more));
        else step.shares.push({ goal, ...more });
      }
    }
    /** Counts a step for this goal too, with `more` added to it. */
    function countAgain(step: Step, more: number) {
      const old = step.shares.find((s) => s.goal === goal);
      step.quantity += more;
      if (old) old.quantity += more;
      else step.shares.push({ ...shareOf(step), quantity: more || step.quantity });
      lent.push(partOf(step));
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
    interface Got { ready: number; collect: [Pile, number][]; gather: number; gatherFrom: number }
    /** Counts on something that's under way. Gives the stage it's ready after. `quiet` is for seeds to plant: the line for the crop they come with already covers them. */
    function countOn(c: Coming, quantity: number, path: Set<Key>, quiet: boolean): number {
      const { patch } = c, field = patch && inGround(patch.id);
      if (patch && c.state === 'started') return crops.tend(c, patch, quantity, path);
      if (patch && quiet && steps.some((s) => s.field?.ground.includes(patch.id))) return 1;
      const step = { stage: 1, key: c.key, quantity, ...NO_SKILL, ...(field && { field, trains: c.trains }), from: c.place, about: c.about };
      if (c.state === 'ready') add({ ...step, kind: 'collect', coming: true });
      else if (c.state === 'wait') add({ ...step, kind: 'wait', until: c.until, queued: c.queued });
      else add({ ...step, kind: 'finish', word: c.word, done: c.done, trains: c.trains, recipe: c.recipe });
      return 1;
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
      const trail = follow(), { stage, crafts, extra, fetch } = crops.growSeeds(k, { quantity, rest, held, ready: got.ready, recipe }, path) ?? getRest(k, rest, recipe, path);
      got.collect.push(...fetch);
      if (extra > 0) spare.set(k, [...(spare.get(k) ?? []), { stage, left: extra, ...trail.behind(crafts) }]);
      got.ready = Math.max(got.ready, stage);
      return got;
    }

    /** Makes or plants all of what's missing. `extra` is how many more than that it gives. */
    function getRest(k: Key, rest: number, recipe: Recipe, path: Set<Key>): Made {
      const { average } = givenBy(recipe, k), crafts = Math.ceil(rest / average - TINY);
      return { stage: recipe.grow ? crops.plant(k, crafts, recipe, recipe.grow, path) : make(k, crafts, recipe, path), crafts, extra: Math.floor(crafts * average - rest + TINY), fetch: [] };
    }

    /**
     * Gets what has to be used before gathering something, such as bait. Gives the stage it's ready after.
     * It's only ever enough for one place, because how many you'll need is down to luck.
     */
    function getFirst(k: Key, path: Set<Key>): number {
      const before = readied.get(k), uses = (book.sources[k]?.first?.uses ?? []).filter(([u]) => !path.has(u));
      if (before) { borrow(before); return before.stage; }
      if (!uses.length) return 0;
      const trail = follow(), inside = new Set(path).add(k);
      let stage = 0;
      for (const [u, n] of uses) {
        const got = need(u, n, inside);
        collect(u, got.collect);
        gather(u, got.gatherFrom, got.gather);
        stage = Math.max(stage, got.ready);
      }
      trail.keepWhole();
      readied.set(k, { stage, ...trail.behind(1) });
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
        const trail = follow(), got = need(u, n, inside, { quiet: u === seed });
        if (few && u === seed) trail.keepWhole();
        return { u, got };
      });
      const stage = Math.max(from, ...parts.map((p) => 1 + p.got.ready));
      for (const { u, got } of parts) {
        const trail = follow();
        collect(u, got.collect);
        gather(u, u === seed ? got.gatherFrom : stage - 1, got.gather);
        if (few && u === seed) trail.keepWhole();
      }
      return stage;
    }

    /** What to take off the toolbelt for a craft, when there isn't another one to use. */
    function comeOff(recipe: Recipe, crafts: number): Map<Key, number> {
      const off = new Map<Key, number>();
      for (const [u, n] of recipe.uses) {
        const quantity = worn.size ? Math.min(worn.get(u) ?? 0, n * crafts - left(u)) : 0;
        if (quantity <= 0 || !takesOff(recipe, u, book.tools)) continue;
        off.set(u, quantity);
        worn.set(u, worn.get(u)! - quantity);
      }
      return off;
    }
    function make(k: Key, crafts: number, recipe: Recipe, path: Set<Key>): number {
      const off = comeOff(recipe, crafts);
      const stage = getAll(recipe.uses.map(([u, n]): [Key, number] => [u, n * crafts - (off.get(u) ?? 0)]).filter(([, n]) => n > 0), new Set(path).add(k));
      // Taken off as late as possible, because it's still in use until then.
      if (belt) for (const [key, quantity] of off) add({ kind: 'collect', stage, key, quantity, ...NO_SKILL, from: belt.place, coming: false, about: false });
      const { average, sure } = givenBy(recipe, k);
      add({
        kind: 'make', stage, key: k, quantity: Math.floor(crafts * average + TINY), skill: recipe.skill, level: recipe.level, trains: recipe.trains,
        uses: recipe.uses.map(([u, n]) => [u, n * crafts]), about: !sure, recipe: recipe.id,
      });
      return stage;
    }

    const crops = createCrops(regrow, { inPlaces, left, spares: (k) => (spare.get(k) ?? []).reduce((sum, s) => sum + s.left, 0), getAll, make, add, follow, borrow, countAgain });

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
const idOf = (s: Step) => [s.stage, s.kind, s.key, 'from' in s ? s.from : '', s.kind === 'make' || s.kind === 'finish' ? s.recipe : '', s.field ? `${s.field.ground.length > 0} ${s.kind === 'make' ? s.uses[0]?.[0] : ''}` : ''].join('|');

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
