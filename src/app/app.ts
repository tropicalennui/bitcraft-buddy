// Everything the app does between the relay, what's saved in this browser, and the screens.
import type { Catalogue } from '../gamedata/items.ts';
import type { Book } from '../planner/book.ts';
import { addGoal, countAll, moveGoal, progress, removeGoal, setQuantity, settle } from '../planner/goals.ts';
import { counted, readPrefs, type Prefs } from '../shared/inventory.ts';
import type { AppState, Goal, GoalNow, Item, Live, Location, Planted, Snapshot } from '../shared/model.ts';
import type { GameSource } from '../source/relay.ts';
import type { Backup } from '../store/backup.ts';
import type { Store } from '../store/store.ts';
import { createGrind } from './grind.ts';
import { holdHarvests, holdLate } from './late.ts';
import { createPoller } from './poller.ts';
import type { Tabs } from './tabs.ts';

/** What only the tab talking to the relay knows. `of` is the player it's about. */
export interface News { of: string | undefined; live: Live | null; failing: boolean }
type Which = Pick<Item, 'type' | 'id'>;

/** Whether the crafts that run by themselves are different ones from last time. */
const otherCrafts = (snapshot: Snapshot | null, live: Live) =>
  !!snapshot && snapshot.crafts.filter((c) => c.passive && !c.missing).map((c) => c.id).sort().join() !== Object.keys(live.crafts).sort().join();

/** Whether anything was planted, harvested, or moved on a stage. Not knowing what was there before doesn't count. */
function otherPlants(before: Planted[] | null | undefined, now: Planted[] | null): boolean {
  const all = (planted: Planted[]) => planted.map((p) => `${p.id} ${p.what}`).sort().join();
  return !!before && !!now && all(before) !== all(now);
}

export function createApp({ source, items, book, store, tabs, reload, dev = false }: {
  source: GameSource; items: () => Promise<Catalogue>; book: () => Promise<Book>; store: Store; tabs: Tabs<News>; reload: () => void; dev?: boolean;
}) {
  const screens = new Set<(state: AppState) => void>();
  let failing = false, leading = false, telling = false;
  /** Whether what's saved as planted has matched the live connection. Until then, something gone may have been harvested long ago. */
  let sure = false;
  let live: Live | null = null, about = store.player()?.id, followed = '', asked = '', unfollow = () => {};
  const grind = createGrind(items, book, () => ({ skills: store.snapshot()?.skills, learned: live?.learned ?? null, hide: store.prefs().hide }));

  const owned = () => {
    const snapshot = store.snapshot();
    return snapshot && countAll(counted(snapshot.places, store.prefs()));
  };
  function look(): Pick<AppState, 'snapshot' | 'goals' | 'grind'> {
    const snapshot = store.snapshot(), goals = store.goals(store.player()?.id ?? ''), steps = grind.steps(goals, snapshot, store.prefs(), live);
    const known = typeof steps !== 'string', have = owned();
    return { snapshot, goals: progress(goals, have, known ? steps : []), grind: known && snapshot ? grind.lines(steps, have) : known ? 'loading' : steps };
  }
  const state = (): AppState => ({ dev, player: store.player(), gear: live?.gear ?? null, professions: live?.professions ?? [], ...look(), failing });
  /** Several things often change together, so the screens hear about them once. */
  function tell() {
    if (telling) return;
    telling = true;
    queueMicrotask(() => {
      telling = false;
      if (!screens.size) return;
      const now = state();
      for (const update of screens) update(now);
    });
  }
  const spread = () => tabs.post({ kind: 'news', news: { of: about, live, failing } });

  /** Saves the goals after a change to them, or to what you own, ticking off any that are finished. */
  function saveGoals(change: (goals: Goal[], have: ReturnType<typeof owned>) => Goal[] = (goals) => goals) {
    const player = store.player(), have = owned();
    if (!player) return;
    const before = store.goals(player.id), changed = change(before, have), after = have ? settle(changed, have) : changed;
    if (JSON.stringify(after) !== JSON.stringify(before)) store.saveGoals(player.id, after);
  }
  const claimsNow = () => store.prefs().claims.map((c) => c.id).join();

  /** Catches up with what's saved, which any tab may have changed. */
  function catchUp() {
    const player = store.player();
    if (player?.id !== about) {
      about = player?.id;
      live = null;
      sure = false;
      failing = false;
    }
    if (player) void grind.load().then((changed) => { if (changed) tell(); });
    if (leading) {
      // A new player or claim shouldn't wait for the next refresh.
      const want = player ? `${player.id}/${claimsNow()}` : '';
      if (want !== asked) {
        asked = want;
        poller.follow(player?.id ?? null);
      }
      tune();
    }
    tell();
  }
  /** Call after saving anything. */
  function changed() {
    tabs.post({ kind: 'changed' });
    catchUp();
  }
  /** The first refresh can arrive before the live connection does. Then what's planted is added to it, or checked against it. */
  function pair({ planted }: Live) {
    const snapshot = store.snapshot();
    if (!snapshot || !planted || otherPlants(snapshot.planted, planted)) return;
    sure = true;
    if (snapshot.planted) return;
    // It's saved with the next refresh anyway, so it's no loss if there's no room.
    try { store.saveSnapshot({ ...snapshot, planted }); } catch { /* full */ }
  }
  /** Keeps the live connection on the right player and region. */
  function tune() {
    const player = store.player();
    const want = leading && player && player.region !== null ? `${player.id}@${player.region}` : '';
    if (want === followed) return;
    unfollow();
    followed = want;
    unfollow = want ? source.follow(player!, (fresh) => {
      // The first answer after opening or taking over may already differ from the last refresh.
      const plants = otherPlants((live ?? store.snapshot())?.planted, fresh.planted);
      const moved = live ? JSON.stringify(fresh.crafts) !== JSON.stringify(live.crafts) : otherCrafts(store.snapshot(), fresh);
      live = fresh;
      pair(fresh);
      if (moved || plants) poller.soon();
      spread();
      tell();
    }) : () => {};
  }
  const poller = createPoller((id) => source.load(id, store.prefs().claims), (fresh, id) => {
    // Another tab may have changed the player while this was on its way.
    if (store.player()?.id !== id) return;
    failing = !fresh;
    if (fresh) {
      try {
        const last = store.snapshot(), set = holdLate(last, fresh, grind.gives), now = live?.planted;
        store.savePlayer(fresh.player);
        // Kept with the rest, so what's in the ground still counts while the page reloads.
        const planted = now ? (sure ? holdHarvests(last, fresh, now, grind.harvest) : now) : last?.planted;
        store.saveSnapshot({ ...set, ...(planted && { planted }) });
        sure = !!now;
        if (set.crafts.some((c) => c.missing) || planted?.some((p) => p.missing)) poller.soon();
        saveGoals();
      } catch (e) {
        // Usually no room left. The last complete set is still there.
        failing = true;
        console.warn(`Could not save the refresh: ${e instanceof Error ? e.message : String(e)}`);
      }
    }
    changed();
    spread();
  }, (at) => {
    // Only saves a request after a reload, so it's no loss if there's no room for it.
    try { store.saveNext(at); } catch { /* full */ }
  });

  tabs.listen((message) => {
    if (message.kind === 'reload') reload();
    else if (message.kind === 'changed') catchUp();
    else if (message.kind === 'hello') { if (leading) spread(); }
    else if (!leading && message.news.of === about) {
      ({ live, failing } = message.news);
      tell();
    }
  });
  tabs.post({ kind: 'hello' });
  tabs.lead(() => {
    leading = true;
    const player = store.player();
    asked = player ? `${player.id}/${claimsNow()}` : '';
    // Carries on from the last refresh, whichever tab made it.
    poller.follow(player?.id ?? null, store.next());
    const rest = poller.watch();
    catchUp();
    return () => {
      leading = false;
      rest();
      tune();
    };
  });
  catchUp();

  const goalsNow = (): GoalNow[] => look().goals;
  function changeGoals(change: Parameters<typeof saveGoals>[0]): GoalNow[] {
    saveGoals(change);
    changed();
    return goalsNow();
  }
  return {
    /** Calls back now and after every change. Returns the function that stops it. */
    follow: (update: (state: AppState) => void) => {
      screens.add(update);
      tell();
      return () => { screens.delete(update); };
    },
    choosePlayer: ({ id, name }: { id: string; name: string }) => {
      store.follow({ id, name, region: null, online: null, lastActive: null });
      changed();
    },
    forget: () => {
      store.forget();
      changed();
    },
    location: async (): Promise<Location> => {
      const player = store.player();
      if (!player) throw new Error('Nobody is logged in');
      return source.location(player);
    },
    addGoal: async ({ type, id }: Which, quantity: number) => {
      const item = (await items()).find(type, id);
      if (!item) throw new Error('No such item');
      return changeGoals((goals, have) => addGoal(goals, item, quantity, have));
    },
    changeGoal: (which: Which, quantity: number) => changeGoals((goals) => setQuantity(goals, which, quantity)),
    removeGoal: (which: Which) => changeGoals((goals) => removeGoal(goals, which)),
    moveGoal: (which: Which, way: 'up' | 'down') => changeGoals((goals) => moveGoal(goals, which, way === 'up' ? -1 : 1)),
    prefs: (): Prefs => store.prefs(),
    waysToMake: ({ type, id }: Which) => grind.ways(`${type}:${id}`, owned()),
    findChoices: (name: string, all?: boolean) => grind.findChoices(name, owned(), all),
    chosenRecipes: (recipes: Prefs['recipes']) => grind.chosen(recipes),
    savePrefs: (prefs: Prefs) => {
      store.savePrefs(readPrefs(prefs));
      // Which places count may have changed, and that decides how much you have.
      saveGoals();
      changed();
    },
    /** Every tab starts again, so none of them carries on with the old settings. */
    restore: ({ prefs, goals }: Backup) => {
      const player = store.player();
      if (!player) throw new Error('Nobody is logged in');
      store.restore(player.id, prefs, goals);
      tabs.post({ kind: 'reload' });
      reload();
    },
  };
}
export type App = ReturnType<typeof createApp>;
