import { MOST_GOALS, MOST_WANTED, keyOf } from '../planner/goals.ts';
import { defaultPrefs, readPrefs, type Prefs } from '../shared/inventory.ts';
import type { Goal, Player, Snapshot } from '../shared/model.ts';

/** The part of the browser's local storage this needs. */
export type Shelves = Pick<Storage, 'getItem' | 'setItem' | 'removeItem' | 'key' | 'length'>;

/** Other sites can share an address with this one, so every name starts the same way. */
const NAME = 'crafting.', GOALS = `${NAME}goals.`;

const isRecord = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x);
const isText = (x: unknown, most: number): x is string => typeof x === 'string' && x !== '' && x.length <= most;
const isPlayerId = (x: unknown): x is string => typeof x === 'string' && /^\d{1,20}$/.test(x);

function readGoal(x: unknown): Goal | null {
  if (!isRecord(x)) return null;
  const { type, id, name, tier, rarity, quantity, finished } = x;
  if ((type !== 'Item' && type !== 'Cargo') || !Number.isSafeInteger(id) || (id as number) < 0) return null;
  if (!isText(name, 200) || !Number.isInteger(tier) || !isText(rarity, 40) || typeof finished !== 'boolean') return null;
  if (!Number.isInteger(quantity) || (quantity as number) < 1 || (quantity as number) > MOST_WANTED) return null;
  return { type, id: id as number, name, tier: tier as number, rarity, quantity: quantity as number, finished };
}

/** Reads a list of goals, dropping anything that doesn't make sense. */
export function readGoals(x: unknown): Goal[] {
  const all = new Map<string, Goal>();
  for (const g of Array.isArray(x) ? x.map(readGoal) : []) if (g && !all.has(keyOf(g))) all.set(keyOf(g), g);
  return [...all.values()].slice(0, MOST_GOALS);
}

/** What the app remembers in this browser: who you are, your last complete set, your goals, and how you like things shown. */
export function openStore(shelves: Shelves) {
  const get = (key: string): unknown => {
    try {
      return JSON.parse(shelves.getItem(key) ?? 'null');
    } catch {
      return null;
    }
  };
  const set = (key: string, value: unknown) => shelves.setItem(key, JSON.stringify(value));
  const store = {
    player(): Player | null {
      const p = get(`${NAME}player`);
      return isRecord(p) && isPlayerId(p.id) && typeof p.name === 'string' ? p as unknown as Player : null;
    },
    // A set saved by an older version may be missing parts, and the next refresh replaces it anyway.
    snapshot(): Snapshot | null {
      const s = get(`${NAME}snapshot`) as Snapshot | null;
      return s?.player && s.places && s.wallet && s.toolbelt && s.gone && s.crafts ? s : null;
    },
    prefs: (): Prefs => readPrefs(get(`${NAME}prefs`)),
    goals: (player: string): Goal[] => readGoals(get(GOALS + player)),
    /** When the relay may next be asked, so reloading the page doesn't ask again. */
    next: () => Number(get(`${NAME}next`)) || 0,
    savePlayer: (p: Player) => set(`${NAME}player`, p),
    saveSnapshot: (s: Snapshot) => set(`${NAME}snapshot`, s),
    savePrefs: (p: Prefs) => set(`${NAME}prefs`, p),
    saveGoals: (player: string, goals: Goal[]) => set(GOALS + player, goals),
    saveNext: (at: number) => set(`${NAME}next`, at),
    /** Starts on a player. What's kept about the last one's things goes. */
    follow(p: Player) {
      for (const key of ['snapshot', 'next']) shelves.removeItem(NAME + key);
      store.savePlayer(p);
    },
    /** Clears everything, including goals for other players. The game data stays, because it's the same for everyone. */
    forget() {
      const all = Array.from({ length: shelves.length }, (_, i) => shelves.key(i));
      for (const key of all) if (key?.startsWith(NAME)) shelves.removeItem(key);
    },
    /** Replaces one player's goals, and the settings. If the browser runs out of room partway, what was there goes back. */
    restore(player: string, prefs: Prefs, goals: Goal[]) {
      const before = store.goals(player);
      store.saveGoals(player, goals);
      try {
        store.savePrefs(prefs);
      } catch (e) {
        store.saveGoals(player, before);
        throw e;
      }
    },
  };
  return store;
}
export type Store = ReturnType<typeof openStore>;
