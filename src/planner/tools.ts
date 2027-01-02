import type { Book, Key, Recipe, Tool, ToolNeed } from './book.ts';

/** Your tools. Only the ones on your toolbelt work, so `rest` is what you'd have to get first, nearest first. */
export interface Kit { belt: Key[]; rest: { key: Key; at: string }[] }
type Skills = Record<string, number> | undefined;

/** Whether a recipe turns a tool into a better one of its kind, and can take it off your toolbelt. It can't when the craft needs one of those there too, like a hammer made from a hammer. */
export function takesOff(r: Recipe, used: Key, tools: Tool[]): boolean {
  const kind = tools.find((t) => t.key === used)?.kind;
  return kind !== undefined && r.tool?.[0] !== kind && tools.some((t) => t.kind === kind && r.gives[t.key]);
}

/** The same tool can come in several rarities, and each is made from its own. This is the one that starts from what's on your toolbelt, or else `key`. A better rarity you'd only get by luck doesn't count, because that can take hundreds of tries. */
export function madeFrom(belt: Key[], key: Key, { makes, recipes, tools }: Pick<Book, 'makes' | 'recipes' | 'tools'>): Key {
  const starts = (k: Key, path: Key[]): boolean => (makes[k] ?? []).some((id) => {
    const r = recipes[id];
    return !!r && !r.never && (r.gives[k]?.average ?? 0) >= 1 && r.uses.some(([u]) => !path.includes(u) && takesOff(r, u, tools) && (belt.includes(u) || starts(u, [...path, u])));
  });
  const tool = tools.find((t) => t.key === key), alike = tools.filter((t) => t.kind === tool?.kind && t.level === tool.level);
  return [key, ...alike.map((t) => t.key)].find((k) => starts(k, [k])) ?? key;
}

/** The best level of each kind of tool you have anywhere, leaving out any your skill is too low for. */
export function bestOf(tools: Tool[], { belt, rest }: Kit, skills: Skills): Map<number, number> {
  const mine = new Set([...belt, ...rest.map((r) => r.key)]), best = new Map<number, number>();
  for (const { key, kind, level, skill, needs } of tools) {
    if (mine.has(key) && (skills?.[skill] ?? needs) >= needs) best.set(kind, Math.max(level, best.get(kind) ?? 0));
  }
  return best;
}

/**
 * What a job's tool still takes. `tool` is the one to get, or null when there's a good enough one on your toolbelt. That's one you have somewhere else, and where, or else the lowest that will do.
 * `skill` is what using the lowest one takes. `tools` has the lowest first.
 */
export function toolFor([kind, level]: ToolNeed, tools: Tool[], { belt, rest }: Kit, skills: Skills): { skill: [string, number]; tool: { key: Key; at?: string } | null } | null {
  const good = tools.filter((t) => t.kind === kind && t.level >= level), [lowest] = good;
  if (!lowest) return null;
  // With too low a skill for even the lowest, that's what is missing, and not a tool you have already.
  const able = Math.max(skills?.[lowest.skill] ?? Infinity, lowest.needs), will = new Set(good.filter((t) => t.needs <= able).map((t) => t.key));
  return { skill: [lowest.skill, lowest.needs], tool: belt.some((k) => will.has(k)) ? null : rest.find((r) => will.has(r.key)) ?? { key: lowest.key } };
}
