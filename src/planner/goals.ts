import type { Goal, GoalNow, Item, ItemType, Place } from '../shared/model.ts';
import type { Step } from './plan.ts';

type Key = { type: ItemType; id: number };
export const keyOf = ({ type, id }: Key) => `${type}:${id}`;
const same = (a: Key, b: Key) => a.type === b.type && a.id === b.id;

export const MOST_GOALS = 200;
export const MOST_WANTED = 1_000_000;

/** How many of each item there are, across all the places given. */
export function countAll(places: Place[]): Map<string, number> {
  const all = new Map<string, number>();
  for (const { items } of places) for (const i of items) all.set(keyOf(i), (all.get(keyOf(i)) ?? 0) + i.quantity);
  return all;
}

/** A goal is finished once you have enough. It stays finished after that, even when the items are used up. */
export const settle = (goals: Goal[], owned: Map<string, number>): Goal[] =>
  goals.map((g) => (!g.finished && (owned.get(keyOf(g)) ?? 0) >= g.quantity ? { ...g, finished: true } : g));

/** `owned` is null when it isn't known, and then so is `have`: never "you have none". */
export const progress = (goals: Goal[], owned: Map<string, number> | null, steps: Step[] = []): GoalNow[] =>
  goals.map((g) => ({ ...g, have: owned && Math.min(g.quantity, owned.get(keyOf(g)) ?? 0), extra: owned && !g.finished ? surplus(g, owned, steps) : null }));

/** What's left over after the planned crafts and the ones already under way, once everything else on the list has had its share. */
function surplus(goal: Goal, owned: Map<string, number>, steps: Step[]): GoalNow['extra'] {
  const key = keyOf(goal), makes = steps.filter((s) => s.kind === 'make'), mine = makes.filter((s) => s.key === key);
  const made = mine.reduce((sum, s) => sum + s.quantity, 0);
  const used = makes.flatMap((s) => s.uses).reduce((sum, [k, n]) => sum + (k === key ? n : 0), 0);
  const coming = steps.filter((s) => s.key === key && (s.kind === 'wait' || s.kind === 'finish' || (s.kind === 'collect' && s.coming))).reduce((sum, s) => sum + s.quantity, 0);
  const quantity = (owned.get(key) ?? 0) + coming + made - used - goal.quantity;
  return made && quantity > 0 ? { quantity, about: mine.some((s) => s.about) } : null;
}

/**
 * Adding an item that's already a goal raises its amount.
 * A finished goal starts again from what's still there, so items you've already used aren't made twice.
 */
export function addGoal(goals: Goal[], item: Item, quantity: number, owned: Map<string, number> | null): Goal[] {
  const old = goals.find((g) => same(g, item));
  if (!old) return goals.length < MOST_GOALS ? [...goals, { ...item, quantity, finished: false }] : goals;
  const base = old.finished && owned ? Math.min(old.quantity, owned.get(keyOf(item)) ?? 0) : old.quantity;
  return goals.map((g) => (g === old ? { ...g, quantity: Math.min(MOST_WANTED, base + quantity), finished: false } : g));
}

/** Adds it at the top, where it gets its materials first. */
export function addFirst(goals: Goal[], item: Item, quantity: number, owned: Map<string, number> | null): Goal[] {
  const all = addGoal(goals, item, quantity, owned);
  return [...all.filter((g) => same(g, item)), ...removeGoal(all, item)];
}

/** Asking for more than a finished goal had starts it again. Asking for less leaves it finished. */
export const setQuantity = (goals: Goal[], key: Key, quantity: number): Goal[] =>
  goals.map((g) => (same(g, key) ? { ...g, quantity, finished: g.finished && quantity <= g.quantity } : g));

export const removeGoal = (goals: Goal[], key: Key): Goal[] => goals.filter((g) => !same(g, key));

/** Swaps a goal with the one above or below. At the end of the list, nothing changes. */
export function moveGoal(goals: Goal[], key: Key, by: -1 | 1): Goal[] {
  const from = goals.findIndex((g) => same(g, key)), goal = goals[from], other = goals[from + by];
  if (!goal || !other) return goals;
  return goals.map((g) => (g === goal ? other : g === other ? goal : g));
}
