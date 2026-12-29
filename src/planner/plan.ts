import type { Goal } from '../shared/model.ts';
import { ANYONE, effortOf, rankOf, simplest, type Book, type Key, type Recipe } from './book.ts';

/** Somewhere you keep things. Nothing needs collecting from what's already on you. */
export interface Pile { place: string; onYou: boolean; has: Map<Key, number> }

/** Something from a craft that's already started. Its ingredients are gone, so what it makes counts instead. */
export interface Coming {
  state: 'ready' | 'wait' | 'started'; place: string; key: Key; quantity: number; about: boolean;
  /** For started: the skill that working on it improves. */
  trains: string;
  /** For waiting: when it's done in milliseconds, if that's known, and whether it's still in a queue. */
  until: number | null; queued: boolean;
  /** For started: from 0 to 1. */
  done: number;
}

/** `skill` and `level` are what it takes. `trains` is the skill that improves by doing it. Both are empty when there's none. */
interface Base { stage: number; key: Key; quantity: number; skill: string; level: number; trains: string }
export type Step = Base & (
  | { kind: 'gather' }
  | { kind: 'collect'; from: string; coming: boolean; about: boolean }
  | { kind: 'wait'; from: string; until: number | null; queued: boolean; about: boolean }
  | { kind: 'finish'; from: string; done: number; about: boolean }
  | { kind: 'make'; uses: [Key, number][]; about: boolean; recipe: number });

const TINY = 1e-9;
const NO_SKILL = { skill: '', level: 0, trains: '' };

/** Works out every step towards all the goals, in priority order. Each thing you own is only promised once. */
export function createPlanner(book: Book, able = ANYONE) {
  const { effort, recipe: best } = simplest(book, able);
  const ways = new Map<Key, Recipe[]>();
  /** The recipes for something, simplest first. Any you can't make come last, unless there's no other way. */
  function waysOf(k: Key): Recipe[] {
    let found = ways.get(k);
    if (!found) {
      const rank = (r: Recipe) => (best.get(k) === r.id ? -1 : rankOf(r, able));
      const cost = (r: Recipe) => Math.min(Number.MAX_VALUE, effortOf(r, effort, able) / r.gives[k].average);
      found = (book.makes[k] ?? []).map((id) => book.recipes[id]).sort((a, b) => rank(a) - rank(b) || cost(a) - cost(b) || a.id - b.id);
      ways.set(k, found);
    }
    return found;
  }

  /** `saved` holds the recipes the player chose. They always come first. */
  function plan(goals: Goal[], piles: Pile[], under: Coming[] = [], saved: Record<string, number> = {}): Step[] {
    const pool = piles.map((p) => ({ ...p, has: new Map(p.has) }));
    const order = ['ready', 'wait', 'started'];
    const coming = under.map((c) => ({ ...c, left: c.quantity })).sort((a, b) => order.indexOf(a.state) - order.indexOf(b.state) || (a.until ?? Infinity) - (b.until ?? Infinity) || 0);
    const steps: Step[] = [], chosen = new Map<Key, Recipe>(), spare = new Map<Key, { stage: number; left: number }[]>();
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
      const crafts = (r: Recipe) => Math.ceil(quantity / r.gives[k].average - TINY);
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

    interface Got { ready: number; collect: [Pile, number][]; gather: number }
    /** Finds or makes some of an item. `ready` is the stage it's ready after. */
    function need(k: Key, quantity: number, path: Set<Key>): Got {
      const { from, short } = take(k, quantity);
      const collect = from.filter(([p]) => !p.onYou);
      const got: Got = { ready: collect.length ? 1 : 0, collect, gather: 0 };
      let rest = short;
      for (const c of coming) {
        const n = c.key === k ? Math.min(rest, c.left) : 0;
        if (!n) continue;
        c.left -= n;
        rest -= n;
        got.ready = Math.max(got.ready, 1);
        const step = { stage: 1, key: k, quantity: n, ...NO_SKILL, from: c.place, about: c.about };
        if (c.state === 'ready') steps.push({ ...step, kind: 'collect', coming: true });
        else if (c.state === 'wait') steps.push({ ...step, kind: 'wait', until: c.until, queued: c.queued });
        else steps.push({ ...step, kind: 'finish', done: c.done, trains: c.trains });
      }
      for (const s of spare.get(k) ?? []) {
        const n = Math.min(rest, s.left);
        if (!n) continue;
        s.left -= n;
        rest -= n;
        got.ready = Math.max(got.ready, s.stage);
      }
      if (!rest) return got;
      const recipe = choose(k, rest, path);
      if (!recipe) {
        got.gather = rest;
        got.ready = Math.max(got.ready, 1);
        return got;
      }
      chosen.set(k, recipe);
      const { average } = recipe.gives[k], crafts = Math.ceil(rest / average - TINY), stage = make(k, crafts, recipe, path);
      const extra = Math.floor(crafts * average + TINY) - rest;
      if (extra > 0) spare.set(k, [...(spare.get(k) ?? []), { stage, left: extra }]);
      got.ready = Math.max(got.ready, stage);
      return got;
    }

    /** Nothing has to happen before collecting, so it's all in the first stage. */
    function collect(k: Key, from: [Pile, number][]) {
      for (const [p, quantity] of from) steps.push({ kind: 'collect', stage: 1, key: k, quantity, ...NO_SKILL, from: p.place, coming: false, about: false });
    }
    function gather(k: Key, stage: number, quantity: number) {
      const { skill, level, trains } = book.sources[k] ?? NO_SKILL;
      if (quantity) steps.push({ kind: 'gather', stage, key: k, quantity, skill, level, trains });
    }
    function make(k: Key, crafts: number, recipe: Recipe, path: Set<Key>): number {
      const inside = new Set(path).add(k);
      const parts = recipe.uses.map(([u, n]) => ({ u, got: need(u, n * crafts, inside) }));
      const stage = 1 + Math.max(...parts.map((p) => p.got.ready));
      for (const { u, got } of parts) {
        collect(u, got.collect);
        gather(u, stage - 1, got.gather);
      }
      const { average, sure } = recipe.gives[k];
      steps.push({
        kind: 'make', stage, key: k, quantity: Math.floor(crafts * average + TINY), skill: recipe.skill, level: recipe.level, trains: recipe.trains,
        uses: recipe.uses.map(([u, n]) => [u, n * crafts]), about: !sure, recipe: recipe.id,
      });
      return stage;
    }

    // A finished goal's items stay aside until it's removed.
    for (const g of goals) if (g.finished) take(keyOf(g), g.quantity);
    for (const g of goals) {
      if (g.finished) continue;
      const { short } = take(keyOf(g), g.quantity);
      if (short) gather(keyOf(g), 1, need(keyOf(g), short, new Set()).gather);
    }
    return inOrder(merge(steps));
  }
  return { plan, waysOf };
}

/** The same step for several goals becomes one. */
function merge(steps: Step[]): Step[] {
  const all = new Map<string, Step>();
  for (const s of steps) {
    const id = [s.stage, s.kind, s.key, 'from' in s ? s.from : '', s.kind === 'make' ? s.recipe : ''].join('|'), old = all.get(id);
    if (!old) { all.set(id, s.kind === 'make' ? { ...s, uses: s.uses.map(([k, n]) => [k, n]) } : { ...s }); continue; }
    old.quantity += s.quantity;
    if ('about' in old && 'about' in s) old.about ||= s.about;
    // Several at one station are only all done when the last one is.
    if (old.kind === 'wait' && s.kind === 'wait') {
      old.until = old.until === null || s.until === null ? null : Math.max(old.until, s.until);
      old.queued ||= s.queued;
    }
    if (old.kind === 'finish' && s.kind === 'finish') old.done = Math.min(old.done, s.done);
    if (old.kind === 'make' && s.kind === 'make') old.uses = old.uses.map(([k, n], i) => [k, n + s.uses[i][1]]);
  }
  return [...all.values()];
}

/** In each stage: what's already under way, gathering, then collecting one place at a time, then crafts. */
function inOrder(steps: Step[]): Step[] {
  const places = [...new Set(steps.map((s) => (s.kind === 'collect' ? s.from : '')))], kinds = ['wait', 'finish', 'gather', 'collect', 'make'];
  const place = (s: Step) => (s.kind === 'collect' ? places.indexOf(s.from) : 0);
  return steps.sort((a, b) => a.stage - b.stage || kinds.indexOf(a.kind) - kinds.indexOf(b.kind) || place(a) - place(b));
}
