import { readPrefs, type Prefs } from '../shared/inventory.ts';
import type { Goal } from '../shared/model.ts';
import { fields, isWhole } from '../shared/unchecked.ts';
import { readGoals, type Store } from './store.ts';

const FORMAT = 'crafting-planner-backup';
/** Raise this when an older version of the app couldn't read the file properly. */
const VERSION = 1;
export const MOST_BYTES = 5_000_000;

export interface Backup { prefs: Prefs; goals: Goal[] }

/** Doesn't say who the player is. Inventories are left out too, because they're fetched again anyway. */
export function writeBackup(store: Store, now = new Date()): string {
  const player = store.player();
  if (!player) throw new Error('Nobody is logged in');
  return JSON.stringify({ format: FORMAT, version: VERSION, saved: now.toISOString(), prefs: store.prefs(), goals: store.goals(player.id) }, null, 2);
}

/** Says why in words a player can read, because the message is shown as it is. */
export class BadBackup extends Error {}

/** All or nothing: a file with anything wrong in its goals is refused, rather than quietly losing some. */
export function readBackup(text: string): Backup {
  const bad = () => new BadBackup("That file isn't a backup from this app, or it's damaged.");
  let x: Record<string, unknown>;
  try {
    x = fields(JSON.parse(text));
  } catch {
    throw bad();
  }
  if (x.format !== FORMAT || !isWhole(x.version)) throw bad();
  if (x.version > VERSION) throw new BadBackup('That backup is from a newer version of the app.');
  const goals = readGoals(x.goals);
  if (!Array.isArray(x.goals) || goals.length !== x.goals.length) throw bad();
  return { prefs: readPrefs(x.prefs), goals };
}
