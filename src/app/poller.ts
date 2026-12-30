import type { Snapshot } from '../shared/model.ts';

/** The relay asks apps to keep what they fetch for at least a minute: https://relay.bitcraftsync.app/llms.txt */
export const EVERY_MS = 60_000;
/** The relay asks for at least this long after a failure. */
export const RETRY_MS = 30_000;
export const SLOWEST_MS = 5 * 60_000;
/** However much is happening, never refresh more often than this. */
export const SOONEST_MS = 5_000;

/**
 * Refreshes one player's complete set once a minute, only while a screen is open.
 * After a failure the whole set slows down together, so amounts always match each other.
 */
export function createPoller(load: (id: string) => Promise<Snapshot>, report: (fresh: Snapshot | null, id: string) => void, remember: (nextAt: number) => void = () => {}) {
  let last = 0;
  let player: string | null = null;
  let watchers = 0, failures = 0, nextAt = 0, turn = 0;
  let busy = false;
  let timer: ReturnType<typeof setTimeout> | undefined;

  function plan() {
    clearTimeout(timer);
    if (player && watchers > 0 && !busy) timer = setTimeout(() => void refresh(), Math.max(0, nextAt - Date.now()));
  }
  async function refresh() {
    const mine = turn, id = player!;
    busy = true;
    last = Date.now();
    nextAt = last + EVERY_MS;
    remember(nextAt);
    let fresh: Snapshot | null = null;
    try {
      fresh = await load(id);
    } catch (e) {
      console.warn(`Refresh failed: ${e instanceof Error ? e.message : String(e)}`);
    }
    if (mine !== turn) return; // the player changed while this was on its way
    busy = false;
    failures = fresh ? 0 : failures + 1;
    if (failures) nextAt = Date.now() + Math.min(SLOWEST_MS, RETRY_MS * 2 ** (failures - 1));
    remember(nextAt);
    try {
      report(fresh, id);
    } catch (e) {
      console.warn(`Could not show the refresh: ${e instanceof Error ? e.message : String(e)}`);
    }
    plan();
  }
  return {
    /** Asks straight away, or carries on from an earlier wait. A clock that has moved can't make that wait any longer than usual. */
    follow(id: string | null, notBefore = 0) {
      turn++;
      player = id;
      busy = false;
      failures = 0;
      nextAt = Math.min(notBefore, Date.now() + SLOWEST_MS);
      plan();
    },
    /** Something changed, so don't wait the full minute. After a failure, the relay still gets its rest. */
    soon() {
      if (failures) return;
      nextAt = Math.min(nextAt, Math.max(Date.now() + 1000, last + SOONEST_MS));
      plan();
    },
    /** Call when a screen opens. Returns the function to call when it closes. */
    watch() {
      watchers++;
      plan();
      let open = true;
      return () => {
        if (!open) return;
        open = false;
        watchers--;
        plan();
      };
    },
  };
}
