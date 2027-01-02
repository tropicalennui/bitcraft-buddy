import type { GoalNow, StepNow } from './model.ts';

export type Kind = StepNow['kind'];
/** What Grind is narrowed down to. `goal` is a key like `Item:5`. Nothing picked means everything shows. */
export interface Filter { goal: string | null; kinds: Kind[]; skills: string[] }
export const noFilter = (): Filter => ({ goal: null, kinds: [], skills: [] });
export const isFiltered = ({ goal, kinds, skills }: Filter) => goal !== null || kinds.length + skills.length > 0;

const KINDS: Kind[] = ['gather', 'collect', 'make', 'wait'];
const keyOf = ({ type, id }: { type: string; id: number }) => `${type}:${id}`;

/** Only the steps for one goal, with only as much as it needs. */
const forGoal = (steps: StepNow[], goal: string | null): StepNow[] => (goal === null ? steps : steps.flatMap((s) => {
  const mine = s.shares.find((o) => o.goal === goal);
  return mine ? [{ ...s, quantity: mine.quantity, uses: mine.uses, patches: mine.patches }] : [];
}));

/** What there is to pick from. Collecting and waiting only have a skill when it's for a crop. */
export function choices(steps: StepNow[], { goal }: Filter): { kinds: Kind[]; skills: string[] } {
  const some = forGoal(steps, goal);
  return {
    kinds: KINDS.filter((k) => some.some((s) => s.kind === k)),
    skills: [...new Set(some.map((s) => s.trains).filter(Boolean))].sort(),
  };
}

export const narrow = (steps: StepNow[], { goal, kinds, skills }: Filter): StepNow[] =>
  forGoal(steps, goal).filter((s) => (!kinds.length || kinds.includes(s.kind)) && (!skills.length || skills.includes(s.trains)));

/** Drops anything picked that's no longer there, so it can't keep hiding steps. A finished goal stays until it's removed. */
export function tidy(filter: Filter, steps: StepNow[], goals: GoalNow[]): Filter {
  const goal = goals.some((g) => keyOf(g) === filter.goal) ? filter.goal : null, { kinds, skills } = choices(steps, { ...filter, goal });
  return { goal, kinds: filter.kinds.filter((k) => kinds.includes(k)), skills: filter.skills.filter((s) => skills.includes(s)) };
}
