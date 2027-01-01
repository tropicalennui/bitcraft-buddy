import type { Goal, Word } from '../shared/model.ts';
import { ANYONE, effortOf, rankOf, simplest, type Book, type Given, type Key, type Recipe } from './book.ts';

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
}

/** How much of a step one goal needs. Together they can come to more than the step, because two goals can need the same craft. */
export interface Share { goal: Key; quantity: number; uses: [Key, number][] }

/** `skill` and `level` are what it takes. `trains` is the skill that improves by doing it. Both are empty when there's none. */
interface Base { stage: number; key: Key; quantity: number; skill: string; level: number; trains: string; shares: Share[] }
export type Step = Base & (
  | { kind: 'gather' }
  | { kind: 'collect'; from: string; coming: boolean; about: boolean }
  | { kind: 'wait'; from: string; until: number | null; queued: boolean; about: boolean }
  | { kind: 'finish'; word: Word; from: string; done: number; about: boolean }
  | { kind: 'make'; uses: [Key, number][]; about: boolean; recipe: number });

/** Some of a step, and leftovers with what's behind them. `goals` are the ones that count it already. */
interface Part { step: Step; quantity: number; uses: [Key, number][] }
interface Spare { stage: number; left: number; behind: Part[]; goals: Set<Key> }
type Unshared<T> = T extends unknown ? Omit<T, 'shares'> : never;

const TINY = 1e-9;
const NO_SKILL = { skill: '', level: 0, trains: '' };

/** How much of something one craft makes. Only for recipes from `waysOf`, which leaves out any that don't make it. */
export const givenBy = (r: Recipe, k: Key): Given => r.gives[k]!;

/** Works out every step towards all the goals, in priority order. Each thing you own is only promised once. */
export function createPlanner(book: Book, able = ANYONE) {
  const { effort, recipe: best } = simplest(book, able);
  const ways = new Map<Key, Recipe[]>();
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
    const steps: Step[] = [], chosen = new Map<Key, Recipe>(), spare = new Map<Key, Spare[]>(), readied = new Map<Key, Omit<Spare, 'left'>>();
    /** The goal being planned, and the steps it shares because it uses their leftovers. */
    let goal: Key = 'Item:0';
    const lent: Part[] = [];
    /** Steps for bait and the like. It's the same amount however many crafts it's for. */
    const whole = new Set<Step>();
    const usesOf = (s: Unshared<Step>) => (s.kind === 'make' ? s.uses : []);
    const add = (s: Unshared<Step>) => { steps.push({ ...s, shares: [{ goal, quantity: s.quantity, uses: usesOf(s) }] }); };
    /** Leftovers are never more than one craft's worth, so that's how much of the steps behind them another goal needs. */
    function oneCraft(parts: Part[], crafts: number): Part[] {
      const all = new Map<Step, Part>();
      for (const { step, quantity, uses } of parts) {
        const part = (n: number) => (whole.has(step) ? n : Math.ceil(n / crafts - TINY));
        const old = all.get(step), more = { step, quantity: part(quantity), uses: uses.map(([u, n]): [Key, number] => [u, part(n)]) };
        all.set(step, old ? { step, ...sum(step, old, more) } : more);
      }
      return [...all.values()];
    }
    function borrow(from: Omit<Spare, 'left'>) {
      lent.push(...from.behind);
      if (from.goals.has(goal)) return;
      from.goals.add(goal);
      for (const { step, quantity, uses } of from.behind) {
        const old = step.shares.find((o) => o.goal === goal);
        if (old) Object.assign(old, sum(step, old, { quantity, uses }));
        else step.shares.push({ goal, quantity, uses });
      }
    }
    const keyOf = (g: Goal): Key => `${g.type}:${g.id}`;
    const wanted = new Set(goals.map(keyOf));
    const left = (k: Key) => pool.reduce((sum, p) => sum + (p.has.get(k) ?? 0), 0) + coming.reduce((sum, c) => sum + (c.key === k ? c.left : 0), 0);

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
    /** Finds or makes some of an item. */
    function need(k: Key, quantity: number, path: Set<Key>): Got {
      const { from, short } = take(k, quantity);
      const collect = from.filter(([p]) => !p.onYou);
      const got: Got = { ready: collect.length ? 1 : 0, collect, gather: 0, gatherFrom: 1 };
      let rest = short;
      for (const c of coming) {
        const n = c.key === k ? Math.min(rest, c.left) : 0;
        if (!n) continue;
        c.left -= n;
        rest -= n;
        got.ready = Math.max(got.ready, 1);
        const step = { stage: 1, key: k, quantity: n, ...NO_SKILL, from: c.place, about: c.about };
        if (c.state === 'ready') add({ ...step, kind: 'collect', coming: true });
        else if (c.state === 'wait') add({ ...step, kind: 'wait', until: c.until, queued: c.queued });
        else add({ ...step, kind: 'finish', word: c.word, done: c.done, trains: c.trains });
      }
      for (const s of spare.get(k) ?? []) {
        const n = Math.min(rest, s.left);
        if (!n) continue;
        s.left -= n;
        rest -= n;
        got.ready = Math.max(got.ready, s.stage);
        borrow(s);
      }
      if (!rest) return got;
      const recipe = choose(k, rest, path);
      if (!recipe) {
        got.gather = rest;
        got.gatherFrom = 1 + getFirst(k, path);
        got.ready = Math.max(got.ready, got.gatherFrom);
        return got;
      }
      chosen.set(k, recipe);
      const first = steps.length, borrowed = lent.length;
      const { average } = givenBy(recipe, k), crafts = Math.ceil(rest / average - TINY), stage = make(k, crafts, recipe, path);
      const extra = Math.floor(crafts * average + TINY) - rest;
      const mine = steps.slice(first).map((step) => ({ step, quantity: step.quantity, uses: usesOf(step) }));
      if (extra > 0) spare.set(k, [...(spare.get(k) ?? []), { stage, left: extra, behind: oneCraft([...mine, ...lent.slice(borrowed)], crafts), goals: new Set([goal]) }]);
      got.ready = Math.max(got.ready, stage);
      return got;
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
      const mine = steps.slice(first).map((step) => ({ step, quantity: step.quantity, uses: usesOf(step) }));
      for (const { step } of mine) whole.add(step);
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
    function make(k: Key, crafts: number, recipe: Recipe, path: Set<Key>): number {
      const inside = new Set(path).add(k);
      const parts = recipe.uses.map(([u, n]) => ({ u, got: need(u, n * crafts, inside) }));
      const stage = 1 + Math.max(...parts.map((p) => p.got.ready));
      for (const { u, got } of parts) {
        collect(u, got.collect);
        gather(u, stage - 1, got.gather);
      }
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
      const { short } = take(goal, g.quantity);
      if (!short) continue;
      const got = need(goal, short, new Set());
      gather(goal, got.gatherFrom, got.gather);
    }
    return inOrder(merge(atOnce(steps)));
  }
  return { plan, waysOf };
}

/** Adds up two lists of the same ingredients, in the same order. */
const plus = (a: Share['uses'], b: Share['uses']) => a.map(([k, n], i): [Key, number] => [k, n + (b[i]?.[1] ?? 0)]);

type Amount = Pick<Share, 'quantity' | 'uses'>;
/** Never more than the whole step. */
const sum = (step: Step, a: Amount, b: Amount): Amount => ({
  quantity: Math.min(step.quantity, a.quantity + b.quantity),
  uses: plus(a.uses, b.uses).map(([k, n], i) => [k, Math.min((step.kind === 'make' ? step.uses[i]?.[1] : undefined) ?? Infinity, n)]),
});

function join(some: Share[], more: Share[]): Share[] {
  const all = new Map(some.map((s) => [s.goal, s]));
  for (const s of more) {
    const old = all.get(s.goal);
    all.set(s.goal, old ? { ...old, quantity: old.quantity + s.quantity, uses: plus(old.uses, s.uses) } : s);
  }
  return [...all.values()];
}

/** Steps with the same one of these are the same step. */
const idOf = (s: Step) => [s.stage, s.kind, s.key, 'from' in s ? s.from : '', s.kind === 'make' ? s.recipe : ''].join('|');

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
  if (old.kind === 'make' && s.kind === 'make') old.uses = plus(old.uses, s.uses);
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

/** In each stage: what's already under way, gathering, then collecting one place at a time, then crafts. */
function inOrder(steps: Step[]): Step[] {
  const places = [...new Set(steps.map((s) => (s.kind === 'collect' ? s.from : '')))], kinds = ['wait', 'finish', 'gather', 'collect', 'make'];
  const place = (s: Step) => (s.kind === 'collect' ? places.indexOf(s.from) : 0);
  return steps.sort((a, b) => a.stage - b.stage || kinds.indexOf(a.kind) - kinds.indexOf(b.kind) || place(a) - place(b));
}
