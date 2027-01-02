import { givenBy, type Book, type Growing, type Key, type Recipe } from './book.ts';
import { inGround, newField, roundsOf, type Field } from './field.ts';
import type { Behind, Coming, Made, Part, Pile, Share, Step, Trail, Unshared } from './plan.ts';

/**
 * What planning crops needs from the rest of the plan. The crops never see its lists of steps and leftovers, only these.
 * `path` and `inside` are what's being made already, further up the same chain.
 */
export interface Needs {
  /** How many are still there to use: in the places you keep things, with what's under way as well, and left over from crafts in this plan. */
  inPlaces: (k: Key) => number;
  left: (k: Key) => number;
  spares: (k: Key) => number;
  /**
   * Gets everything something takes, and gives the stage it can be done in, which is never before `from`.
   * `seed` is the one that growing starts with, so it's gathered as early as it can be. `few` means there aren't seeds for every patch.
   */
  getAll: (uses: [Key, number][], inside: Set<Key>, from?: number, seed?: Key, few?: boolean) => number;
  /** Makes something with an ordinary craft, and gives the stage that's in. */
  make: (k: Key, crafts: number, recipe: Recipe, path: Set<Key>) => number;
  /** Adds a step for the goal being planned. */
  add: (s: Unshared<Step>) => Step;
  follow: () => Trail;
  /** Counts the steps behind something for this goal too. */
  borrow: (from: Behind) => void;
  /** Counts a step itself for this goal too, with `more` added to it. */
  countAgain: (step: Step, more: number) => void;
}

/** Seeds that come back from what's planted in this plan. `seeds` is how many there are after the first harvest. */
interface Sown extends Behind { key: Key; stage: number; seeds: number }
/** A planted patch that's being looked after. */
interface Tended extends Behind { step: Step; stage: number }
/** Some of an item that's missing. `held` is where the goal keeps what it has already. `ready` is the stage the rest of it is ready after. */
interface Missing { quantity: number; rest: number; held: [Pile, number][]; ready: number; recipe: Recipe }

const TINY = 1e-9;
const NO_SKILL = { skill: '', level: 0 };

/** The crops in one plan. It remembers what's been planted and looked after, so each plan needs its own. `regrow` is from `regrowing`. */
export function createCrops(regrow: Map<Key, Recipe>, { inPlaces, left, spares, getAll, make, add, follow, borrow, countAgain }: Needs) {
  const sown = new Map<Key, Sown>(), tended = new Map<string, Tended>();

  /** Gives a planted patch what it still needs. That's once for each patch, whoever gets what it grows. */
  function tend({ key, about, trains }: Coming, { id, uses, recipe }: NonNullable<Coming['patch']>, quantity: number, path: Set<Key>): number {
    const before = tended.get(id);
    if (before) {
      borrow(before);
      countAgain(before.step, before.step.key === key ? quantity : 0);
      return before.stage;
    }
    const trail = follow(), stage = getAll(uses, new Set(path).add(key)), behind = trail.behind();
    const step = add({ kind: 'make', stage, key, quantity, ...NO_SKILL, trains, uses, about, recipe, field: inGround(id) });
    tended.set(id, { step, stage, ...behind });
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
  function plant(k: Key, patches: number, recipe: Recipe, grow: Growing, path: Set<Key>): number {
    const { own: [own, each] } = grow, [start, first] = recipe.uses[0]!, here = Math.floor(inPlaces(own) / each);
    if (start === own) return replant(k, patches, recipe, grow, path, here);
    const mine = k === own ? 0 : Math.min(patches, here), wild = patches - mine;
    return Math.max(mine && sow(k, mine, recipe, [own, mine * each], path), wild && sow(k, wild, recipe, [start, wild * first], path));
  }

  /** `here` is how many patches there are seeds for right now. Seeds still on their way only count when that's none. */
  function replant(k: Key, patches: number, recipe: Recipe, { own: [own, each], returns }: Growing, path: Set<Key>, here: number): number {
    const before = sown.get(own), have = Math.min(patches, here || Math.floor((left(own) + spares(own)) / each + TINY));
    if (!have && before) {
      // The same crop is all one field, so only getting the seeds is shared. Something else from them has to wait for its harvest.
      const same = before.key === k;
      borrow(same ? { ...before, behind: before.behind.filter((p) => p.step.key !== k) } : before);
      return sow(k, patches, recipe, [own, Math.min(patches * each, before.seeds)], path, { from: before.stage + (same ? 0 : 1) });
    }
    const trail = follow(), now = Math.max(1, have), stage = sow(k, patches, recipe, [own, now * each], path);
    if (!before) sown.set(own, { key: k, stage, seeds: Math.floor(now * returns / each + TINY) * each, ...trail.behind(patches) });
    return stage;
  }

  /**
   * Grows more of a crop's seeds from the ones there are, because making every one takes far more. Without enough for one patch, only those are made.
   * Gives null when that doesn't help: there's enough to make them all now, or it isn't a seed.
   */
  function growSeeds(k: Key, { quantity, rest, held, ready: after, recipe }: Missing, path: Set<Key>): Made | null {
    const more = regrow.get(k), each = more?.grow?.own[1] ?? 0, { average } = givenBy(recipe, k);
    if (!more?.grow || recipe.unpacks || quantity <= each || more.uses.slice(1).some(([u]) => path.has(u))) return null;
    if (recipe.uses.every(([u, n]) => left(u) >= n * Math.ceil(rest / average - TINY))) return null;
    const kept = held.reduce((sum, [, n]) => sum + n, 0), have = quantity - rest + kept, start = Math.max(have, each), gain = more.grow.returns - each, before = sown.get(k);
    const fetch = held.filter(([p]) => !p.onYou);
    let ready = Math.max(after, fetch.length ? 1 : 0);
    if (have < each && before) {
      borrow(before);
      ready = Math.max(ready, before.stage);
    } else if (have < each) {
      const trail = follow();
      ready = Math.max(ready, make(k, Math.ceil((each - have) / average - TINY), recipe, path));
      trail.keepWhole();
    }
    const crafts = Math.max(1, Math.ceil((quantity + kept - start) / gain - TINY)), total = start + crafts * gain;
    const stage = sow(k, crafts, more, [k, Math.min(crafts, Math.floor(start / each + TINY)) * each], path, { from: ready + 1, quantity: total });
    return { stage, crafts, extra: Math.floor(total - quantity - kept + TINY), fetch };
  }

  return { tend, plant, growSeeds };
}

/** How many seeds one patch takes. A crop can have two kinds. */
const seedsFor = ({ uses: [start], grow }: Recipe, seed: Key) => (start?.[0] === seed ? start[1] : grow?.own[1] ?? 0);

/** Patches are only ever whole, and so is what goes on each one. One that's in the ground already stays as it is. */
export function somePatches(part: Part, field: Field, count: number, recipes: Book['recipes']): Part {
  const { step, quantity, uses } = part, recipe = step.kind === 'make' ? recipes[step.recipe] : undefined;
  if (field.ground.length || !recipe) return part;
  const on = uses.map(([u, n], i): [Key, number] => [u, i ? (n / field.count) * count : Math.min(n, count * seedsFor(recipe, u))]);
  return { step, quantity: (quantity / field.count) * count, uses: on, field: { ...field, count } };
}

/** What a harvest gives is an average until everything is added up. Then it's made whole, and how many rounds it takes is known. */
export function inFull(s: Step, book: Book): Step {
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
