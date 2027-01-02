import type { Key, Recipe } from './book.ts';

/**
 * The patches behind a step. `ground` lists the ones already planted, by ID, so the same one is never counted twice.
 * `again` means it's planted with the seeds an earlier one gave back. `rounds` is filled in at the end.
 */
export interface Field { count: number; ground: string[]; again: boolean; rounds: number }

const TINY = 1e-9;

export const newField = (count: number, again = false): Field => ({ count, ground: [], again, rounds: 1 });
export const inGround = (id: string): Field => ({ count: 1, ground: [id], again: false, rounds: 1 });

export function joinFields(a: Field | undefined, b: Field | undefined): Field | undefined {
  if (!a || !b) return a ?? b;
  const ground = [...new Set([...a.ground, ...b.ground])];
  return { count: ground.length || a.count + b.count, ground, again: a.again || b.again, rounds: 1 };
}

/** How many times to plant and harvest, when there aren't enough seeds for every patch at once. Each harvest gives back more than it took. */
export function roundsOf(patches: number, seeds: number, { uses: [start], grow }: Pick<Recipe, 'uses' | 'grow'>): number {
  const each = start?.[1] ?? 0, gain = grow && start?.[0] === grow.own[0] ? grow.returns - each : 0;
  if (!(gain > 0) || !each) return 1;
  let rounds = 0;
  for (let left = patches, have = Math.max(seeds, each); left > 0; rounds++) {
    const now = Math.min(left, Math.floor(have / each + TINY));
    left -= now;
    have += now * gain;
  }
  return Math.max(1, rounds);
}

/** The recipes that grow more of their own seeds, by seed. Ones that hardly give any extra are left out, because making the seeds is quicker. */
export const regrowing = (recipes: Recipe[]): Map<Key, Recipe> => new Map(recipes.flatMap((r): [Key, Recipe][] =>
  (r.grow && r.uses[0]?.[0] === r.grow.own[0] && r.grow.returns - r.grow.own[1] >= 1 ? [[r.grow.own[0], r]] : [])));
