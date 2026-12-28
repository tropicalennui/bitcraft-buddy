import type { Key } from '../planner/book.ts';
import { countAll } from '../planner/goals.ts';
import type { Craft, Snapshot } from '../shared/model.ts';
import { EVERY_MS } from './poller.ts';

/** After this long, whatever a craft made has gone somewhere the app can't see, or it was cancelled. */
export const HOLD_MS = 30_000;
/** A set older than this says nothing about what has only just happened. It has to outlast the wait between refreshes. */
const RECENT_MS = EVERY_MS * 1.5;

/**
 * A craft you've just collected can leave the relay's list a little before what it made reaches your inventory.
 * Until it does, this keeps the craft, so it never looks like you have neither.
 */
export function holdLate(last: Snapshot | null, fresh: Snapshot, gives: (c: Craft) => [Key, number][]): Snapshot {
  if (!last || last.player.id !== fresh.player.id || fresh.at - last.at > RECENT_MS) return fresh;
  const before = countAll(last.places), now = countAll(fresh.places), risen = new Map<Key, number>();
  /** Whether you have more of what it makes than last time. Each rise only accounts for one craft. */
  const arrived = (c: Craft) => gives(c).some(([k, n]) => {
    const up = risen.get(k) ?? (now.get(k) ?? 0) - (before.get(k) ?? 0);
    if (up <= 0) return false;
    risen.set(k, up - n);
    return true;
  });
  const listed = new Set(fresh.crafts.map((c) => c.id));
  const late = last.crafts.filter((c) => !listed.has(c.id) && !c.arrived).map((c) => ({ ...c, missing: c.missing ?? fresh.at }))
    .filter((c) => !arrived(c) && fresh.at - c.missing < HOLD_MS);
  // It can also happen the other way round. Then there's nothing to wait for once the craft goes.
  const crafts = fresh.crafts.map((c) => {
    const was = last.crafts.find((o) => o.id === c.id);
    return was?.arrived || (was?.finished && arrived(c)) ? { ...c, arrived: true } : c;
  });
  return { ...fresh, crafts: [...crafts, ...late] };
}
