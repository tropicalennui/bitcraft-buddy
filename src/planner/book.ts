import type { ItemType } from '../shared/model.ts';

/** An item or cargo, like `Item:5`. The two have separate numbers. */
export type Key = `${ItemType}:${number}`;

/** `average` is for one craft. When it isn't `sure`, the result is random. */
export interface Recipe {
  id: number; skill: string; level: number;
  /** The skill that improves by doing it, or empty. Crafts that run by themselves never improve one. */
  trains: string;
  uses: [Key, number][];
  gives: Record<Key, { average: number; sure: boolean }>;
  /** The kind of station it's made at, like `Kiln`, or `tier 2 Kiln` when a basic one won't do. */
  station?: string;
  /** How long one takes, for crafts that run by themselves. */
  seconds?: number;
  /** Only worth it when you already have the package. */
  unpacks: boolean;
  /** Has to be learned first. */
  secret: boolean;
  /** Needs something players can't learn, so it's never offered as a choice. */
  never?: boolean;
}

/** Gathering. `main` means it's what that place is for, and not a lucky extra. `average` is for one swing, or 0 when it isn't known. `trains` is the skill that improves. */
export interface Source { skill: string; level: number; trains: string; main: boolean; average: number }

export interface Book {
  recipes: Record<number, Recipe>;
  /** Every recipe that can make each thing. */
  makes: Record<Key, number[]>;
  sources: Record<Key, Source>;
  tiers: Record<Key, number>;
  /** Tokens, which are better kept for something else. */
  currency: Key[];
}

/** In swings of a tool, roughly. Each tier is harder to come by than the one before. */
const HUNT = 200, TOKEN = 5000, UNKNOWN = 1e5, CRAFT = 5, SECRET = 1e6;

/**
 * The simplest recipe for everything, working up from what can be gathered.
 * Following them never goes round in a circle, even where a plant gives back its own seeds.
 */
export function simplest(book: Book): { effort: Map<Key, number>; recipe: Map<Key, number> } {
  const effort = new Map<Key, number>(), recipe = new Map<Key, number>(), tokens = new Set(book.currency);
  const weight = (k: Key) => 3 ** (book.tiers[k] ?? 0);
  for (const k of Object.keys(book.tiers) as Key[]) {
    const source = book.sources[k];
    if (tokens.has(k)) effort.set(k, TOKEN);
    else if (source) effort.set(k, weight(k) * (source.average ? 1 / source.average : HUNT));
    else if (!book.makes[k]) effort.set(k, weight(k) * UNKNOWN);
  }
  /** Whether making these would end up needing `k` itself. */
  function needs(uses: Recipe['uses'], k: Key): boolean {
    const seen = new Set<Key>(), next = uses.map(([u]) => u);
    for (let u = next.pop(); u; u = next.pop()) {
      if (u === k) return true;
      if (seen.has(u)) continue;
      seen.add(u);
      const id = recipe.get(u);
      if (id !== undefined) next.push(...book.recipes[id].uses.map(([v]) => v));
    }
    return false;
  }
  const usable = Object.values(book.recipes).filter((r) => !r.unpacks);
  for (let changed = true; changed;) {
    changed = false;
    for (const r of usable) {
      const total = effortOf(r, effort);
      if (total === Infinity) continue;
      for (const k of Object.keys(r.gives) as Key[]) {
        if (book.sources[k]?.main) continue;
        const now = total / r.gives[k].average;
        if (now >= (effort.get(k) ?? Infinity) * 0.999 || (recipe.get(k) !== r.id && needs(r.uses, k))) continue;
        effort.set(k, now);
        recipe.set(k, r.id);
        changed = true;
      }
    }
  }
  return { effort, recipe };
}

export const effortOf = (r: Recipe, effort: Map<Key, number>) =>
  r.uses.reduce((sum, [k, n]) => sum + (effort.get(k) ?? Infinity) * n, CRAFT + (r.secret ? SECRET : 0));
