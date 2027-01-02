import type { How, ItemType, Word } from '../shared/model.ts';

/** An item or cargo, like `Item:5`. The two have separate numbers. */
export type Key = `${ItemType}:${number}`;

/** `average` is for one craft. When it isn't `sure`, the result is random. */
export interface Given { average: number; sure: boolean }

/** The kind of tool something takes, by the game's number for it, and the lowest level that will do. That isn't the tool's tier. */
export type ToolNeed = [kind: number, level: number];
/** `needs` is the level of `skill` it takes to use one. */
export interface Tool { key: Key; kind: number; level: number; skill: string; needs: number }

export interface Recipe {
  id: number; word: Word; skill: string; level: number;
  /** The skill that improves by doing it, or empty. Crafts that run by themselves never improve one. */
  trains: string;
  uses: [Key, number][];
  gives: Record<Key, Given>;
  /** The kind of station it's made at, like `Kiln`, or `tier 2 Kiln` when a basic one won't do. */
  station?: string;
  /** How long one takes, for crafts that run by themselves. */
  seconds?: number;
  /** Only worth it when you already have the package. */
  unpacks: boolean;
  /** Left out when it can be done by hand. */
  tool?: ToolNeed;
  /** What has to be learned first, by its number in `Book.knowledge`. */
  learn: number[];
  /** Only for planting a crop. */
  grow?: Growing;
  /** Needs something players can't learn, so it's never offered as a choice, and only used when there's no other way. */
  never?: boolean;
}

/**
 * How a crop is planted. One craft is one patch, and the seeds to start with are the first thing in `uses`.
 * `own` is the crop's own seeds, and how many a patch takes. Each patch gives `returns` of them back, on average. Crops that can't start from wild seeds start from these.
 * `how` says what to do with everything after the seeds, in order.
 */
export interface Growing { crop: Key; own: [Key, number]; returns: number; how: How[] }

/** Something that's been planted. `done` is how many of the recipe's `uses` have gone into it already. */
export interface Patch { recipe: number; state: 'ready' | 'wait' | 'started'; done: number }

/** Where to find something. `each` is how many a whole one gives, or null when it's a rare find. */
export interface Found { place: string; each: number | null; sure: boolean }

/** What has to be done to each place before gathering there, such as baiting a school of fish. */
export interface First { how: 'bait' | 'chum'; place: 'school' | 'spot'; uses: [Key, number][] }

/** Gathering. `main` means it's what that place is for, and not a lucky extra. `average` is for one swing, or 0 when it isn't known. `trains` is the skill that improves. `hard` is when it uses up something we can't say how to get. */
export interface Source { word: Word; skill: string; level: number; trains: string; main: boolean; average: number; first?: First; found?: Found; hard?: true; tool?: ToolNeed }

export interface Book {
  recipes: Record<number, Recipe>;
  /** Every recipe that can make each thing. */
  makes: Record<Key, number[]>;
  sources: Record<Key, Source>;
  /** What each stage of a planted crop is, by the game's number for it. */
  patches: Record<number, Patch>;
  tiers: Record<Key, number>;
  /** Tokens, which are better kept for something else. */
  currency: Key[];
  /** Names of the things recipes need you to learn. */
  knowledge: Record<number, string>;
  /** Names of the skills, by the game's numbers for them. */
  skills: Record<number, string>;
  /** Every tool players can have, lowest first, and the plainest first of those. */
  tools: Tool[];
  /** What every craft takes and gives, even ones the plan never uses, such as repairs. `actions` is how much work one is. */
  crafts: Record<number, { actions: number; gives: [Key, number][] }>;
}

/** What the player can make, as far as that's known. */
export interface Able {
  /** A recipe that's a last resort, such as one that may not have been learned. */
  last: (r: Recipe) => boolean;
  /** Recipes this says no to are only used when there's no other way. */
  can: (r: Recipe) => boolean;
}
export const ANYONE: Able = { last: (r) => r.learn.length > 0, can: () => true };
/** Lower ones are always used first, however much simpler the others are. */
export const rankOf = (r: Recipe, able: Able) => (r.never ? 2 : able.can(r) ? 0 : 1);

/** How much of something one craft makes. Only for recipes from `waysOf`, which leaves out any that don't make it. */
export const givenBy = (r: Recipe, k: Key): Given => r.gives[k]!;

/** In swings of a tool, roughly. Each tier is harder to come by than the one before. */
const HUNT = 200, TOKEN = 5000, UNKNOWN = 1e5, CRAFT = 5, LAST = 1e6;

/** How hard each thing is to get before making anything. Things that can only be made are left out. */
function withoutMaking(book: Book): Map<Key, number> {
  const effort = new Map<Key, number>(), tokens = new Set(book.currency);
  const weight = (k: Key) => 3 ** (book.tiers[k] ?? 0);
  for (const k of Object.keys(book.tiers) as Key[]) {
    const source = book.sources[k];
    if (tokens.has(k)) effort.set(k, TOKEN);
    else if (source) effort.set(k, weight(k) * (source.hard ? UNKNOWN : source.average ? 1 / source.average : HUNT));
    else if (!book.makes[k]) effort.set(k, weight(k) * UNKNOWN);
  }
  return effort;
}

/**
 * The simplest recipe for everything, working up from what can be gathered.
 * Following them never goes round in a circle, even where a plant gives back its own seeds.
 */
export function simplest(book: Book, able = ANYONE): { effort: Map<Key, number>; recipe: Map<Key, number> } {
  const effort = withoutMaking(book), recipe = new Map<Key, number>();
  /** Whether making these would end up needing `k` itself. */
  function needs(uses: Recipe['uses'], k: Key): boolean {
    const seen = new Set<Key>(), next = uses.map(([u]) => u);
    for (let u = next.pop(); u; u = next.pop()) {
      if (u === k) return true;
      if (seen.has(u)) continue;
      seen.add(u);
      const made = book.recipes[recipe.get(u) ?? -1];
      if (made) next.push(...made.uses.map(([v]) => v));
    }
    return false;
  }
  /** Whether this recipe is a better way to get `k` than the one chosen so far. */
  function isBetter(r: Recipe, k: Key, now: number): boolean {
    const old = book.recipes[recipe.get(k) ?? -1];
    const gain = old ? rankOf(old, able) - rankOf(r, able) : 0;
    const better = gain ? gain > 0 : now < (effort.get(k) ?? Infinity) * 0.999;
    return better && (old === r || !needs(r.uses, k));
  }
  const usable = Object.values(book.recipes).filter((r) => !r.unpacks);
  for (let changed = true; changed;) {
    changed = false;
    for (const r of usable) {
      const total = effortOf(r, effort, able);
      if (total === Infinity) continue;
      for (const [k, { average }] of Object.entries(r.gives) as [Key, Given][]) {
        if (book.sources[k]?.main) continue;
        const now = total / average;
        if (!isBetter(r, k, now)) continue;
        effort.set(k, now);
        recipe.set(k, r.id);
        changed = true;
      }
    }
  }
  return { effort, recipe };
}

export const effortOf = (r: Recipe, effort: Map<Key, number>, able: Able) =>
  r.uses.reduce((sum, [k, n]) => sum + (effort.get(k) ?? Infinity) * n, CRAFT + (able.last(r) || rankOf(r, able) ? LAST : 0));
