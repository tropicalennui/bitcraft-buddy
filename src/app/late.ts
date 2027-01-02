import type { Key } from '../planner/book.ts';
import { countAll } from '../planner/goals.ts';
import type { Craft, Planted, Snapshot } from '../shared/model.ts';
import { EVERY_MS } from './poller.ts';

/** After this long, whatever a craft made has gone somewhere the app can't see, or it was cancelled. */
export const HOLD_MS = 30_000;
/** A set older than this says nothing about what has only just happened. It has to outlast the wait between refreshes. */
const RECENT_MS = EVERY_MS * 1.5;

/** Says whether you have more of something than last time. Each rise only accounts for one craft or harvest. */
function arrivals(last: Snapshot, fresh: Snapshot): (gives: [Key, number][]) => boolean {
  const before = countAll(last.places), now = countAll(fresh.places), risen = new Map<Key, number>();
  return (gives) => gives.some(([k, n]) => {
    const up = risen.get(k) ?? (now.get(k) ?? 0) - (before.get(k) ?? 0);
    if (up <= 0) return false;
    risen.set(k, up - n);
    return true;
  });
}
/** Whether `last` is recent enough, and about the same player, to say what has only just happened. */
const follows = (last: Snapshot, fresh: Snapshot) => last.player.id === fresh.player.id && fresh.at - last.at <= RECENT_MS;

/**
 * A craft you've just collected can leave the relay's list a little before what it made reaches your inventory.
 * Until it does, this keeps the craft, so it never looks like you have neither.
 */
export function holdLate(last: Snapshot | null, fresh: Snapshot, gives: (c: Craft) => [Key, number][]): Snapshot {
  if (!last || !follows(last, fresh)) return fresh;
  const came = arrivals(last, fresh), arrived = (c: Craft) => came(gives(c));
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

/** The same for a crop you've just harvested. `now` is what's in the ground, and `gives` is empty for anything that isn't a crop. */
export function holdHarvests(last: Snapshot | null, fresh: Snapshot, now: Planted[], gives: (p: Planted) => [Key, number][]): Planted[] {
  if (!last?.planted || !follows(last, fresh)) return now;
  const there = new Set(now.map((p) => p.id)), came = arrivals(last, fresh);
  const late = last.planted.filter((p) => !there.has(p.id)).map((p) => ({ ...p, missing: p.missing ?? fresh.at }))
    .filter((p) => { const all = gives(p); return all.length > 0 && !came(all) && fresh.at - p.missing < HOLD_MS; });
  return [...now, ...late];
}

/**
 * What's in the ground, to go with amounts from the last refresh. The live connection is ahead of those. So something harvested
 * since then still counts, and something planted since doesn't yet, because its seeds are still in the amounts. How far along each one is changes straight away.
 */
export function plantedThen({ planted, at }: Snapshot, now: Planted[] | null | undefined): Planted[] {
  if (!planted || !now) return planted ?? now ?? [];
  const there = new Map(now.map((p) => [p.id, p]));
  return planted.map((p) => there.get(p.id) ?? { ...p, missing: p.missing ?? at });
}
