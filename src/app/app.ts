// Everything the app does between the relay, what's saved in this browser, and the screens.
import type { Catalogue } from '../gamedata/items.ts';
import type { Book } from '../planner/book.ts';
import { addFirst, addGoal, countAll, moveGoal, progress, removeGoal, setQuantity, settle } from '../planner/goals.ts';
import { counted, readPrefs, type Prefs } from '../shared/inventory.ts';
import type { AppState, Goal, GoalNow, Item, Live, Location, Snapshot } from '../shared/model.ts';
import type { News as Heard } from '../source/follow.ts';
import type { GameSource } from '../source/relay.ts';
import type { Backup } from '../store/backup.ts';
import type { Store } from '../store/store.ts';
import { createGrind, kitOf } from './grind.ts';
import { holdHarvests, holdLate } from './late.ts';
import { createPoller } from './poller.ts';
import type { Tabs } from './tabs.ts';

/** What only the tab talking to the relay knows. `of` is the player it's about. */
export interface News { of: string | undefined; live: Live | null; failing: boolean }
type Which = Pick<Item, 'type' | 'id'>;

/** How often to look again at something that's gone but hasn't arrived anywhere yet. */
const LATE_MS = 5000;

/** How often to note that the page is awake. Browsers slow this to once a minute in a tab you aren't looking at. */
const BEAT_MS = 30_000;
/** A gap longer than this means the computer was asleep. */
const ASLEEP_MS = 90_000;

export function createApp({ source, items, book, store, tabs, reload, dev = false }: {
  source: GameSource; items: () => Promise<Catalogue>; book: () => Promise<Book>; store: Store; tabs: Tabs<News>; reload: () => void; dev?: boolean;
}) {
  const screens = new Set<(state: AppState) => void>();
  let failing = false, leading = false, telling = false;
  /** Whether the live connection is working. Until it has spoken, something gone may have been collected long ago. */
  let up = false, polling = false;
  /** Whether following started without knowing the player's region. */
  let lost = false;
  let late: ReturnType<typeof setTimeout> | undefined, pulse: ReturnType<typeof setTimeout> | undefined;
  let awake = 0;
  let live: Live | null = null, about = store.player()?.id, followed = '', unfollow = () => {};
  const grind = createGrind(items, book, () => ({ skills: store.snapshot()?.skills, learned: live?.learned ?? null, kit: kitOf(store.snapshot(), store.prefs()), hide: store.prefs().hide }));

  const owned = () => {
    const snapshot = store.snapshot();
    return snapshot && countAll(counted(snapshot, store.prefs()));
  };
  function look(): Pick<AppState, 'snapshot' | 'goals' | 'grind' | 'started'> {
    const snapshot = store.snapshot(), goals = store.goals(store.player()?.id ?? ''), steps = grind.steps(goals, snapshot, store.prefs(), live);
    const known = typeof steps !== 'string', have = owned();
    return { snapshot, goals: progress(goals, have, known ? steps : []), grind: known && snapshot ? grind.lines(steps, have) : known ? 'loading' : steps, started: grind.started(snapshot, live) };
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
      failing = false;
    }
    if (player) void grind.load().then((changed) => { if (changed) tell(); });
    if (leading) {
      tune();
    }
    tell();
  }
  /** Call after saving anything. */
  function changed() {
    tabs.post({ kind: 'changed' });
    catchUp();
  }
  /** Saves a new set. True when something in it is late: it's gone from one place, and hasn't arrived in another. */
  function keep({ snapshot, live: now }: { snapshot: Snapshot; live: Live | null }, before: Snapshot | null): boolean {
    const region = snapshot.player.region ?? store.player()?.region ?? null, fresh = { ...snapshot, player: { ...snapshot.player, region } };
    // What you left behind in another region isn't late.
    const last = before?.player.region === region ? before : null, steady = up && !!last;
    const set = holdLate(last, fresh, grind.gives);
    const planted = now?.planted ? (steady ? holdHarvests(last, fresh, now.planted, grind.harvest) : now.planted) : before?.planted;
    store.savePlayer(fresh.player);
    // Kept with the rest, so what's in the ground still counts while the page reloads.
    store.saveSnapshot({ ...set, ...(planted && { planted }) });
    saveGoals();
    return set.crafts.some((c) => c.missing) || !!planted?.some((p) => p.missing);
  }
  function tryKeep(heard: Parameters<typeof keep>[0], last: Snapshot | null): boolean {
    try {
      failing = false;
      return keep(heard, last);
    } catch (e) {
      // Usually no room left. The last complete set is still there.
      failing = true;
      console.warn(`Could not save what's new: ${e instanceof Error ? e.message : String(e)}`);
      return false;
    }
  }
  /** The last time we'd have heard about a change. After a sleep, the connection may be gone without saying so, so it stays the same until there's news. */
  function beat(): number {
    const now = Date.now();
    if (now - awake <= ASLEEP_MS) awake = now;
    clearTimeout(pulse);
    pulse = setTimeout(beat, BEAT_MS);
    return awake;
  }
  /** Everything from the live connection, or null when it's down. Then the refresh takes over until it's back. */
  function hear(news: Heard | null, id: string) {
    if (store.player()?.id !== id) return;
    clearTimeout(late);
    const last = store.snapshot();
    if (!news) {
      // Nothing had changed until then, or we'd have heard.
      if (up && last) try { store.saveSnapshot({ ...last, at: beat() }); } catch { /* full */ }
      clearTimeout(pulse);
      up = false;
      if (polling) return;
      polling = true;
      poller.follow(id, store.next());
      return;
    }
    if (polling) poller.follow(null);
    polling = lost = false;
    awake = news.snapshot.at;
    beat();
    // While it's working, what we had was still true a moment ago.
    const waiting = tryKeep(news, up && last ? { ...last, at: news.snapshot.at } : last);
    up = true;
    live = news.live;
    if (waiting) late = setTimeout(() => hear({ ...news, snapshot: { ...news.snapshot, at: beat() } }, id), LATE_MS);
    changed();
    spread();
  }
  /** Keeps the live connection on the right player and claims. It finds the region by itself. */
  function tune() {
    const player = store.player(), want = leading && player ? `${player.id}/${claimsNow()}` : '';
    if (want === followed) return;
    unfollow();
    clearTimeout(late);
    clearTimeout(pulse);
    followed = want;
    lost = player?.region == null;
    up = polling = false;
    poller.follow(null);
    unfollow = want ? source.follow(player!, store.prefs().claims, (news) => hear(news, player!.id)) : () => {};
  }
  /** Claims in other regions wait until you're there. */
  const claimsHere = () => {
    const region = store.player()?.region ?? null;
    return store.prefs().claims.filter((c) => region === null || c.region === null || c.region === region);
  };
  const poller = createPoller((id) => source.load(id, claimsHere()), (fresh, id) => {
    // Another tab may have changed the player while this was on its way.
    if (store.player()?.id !== id) return;
    if (!fresh) failing = true;
    else if (tryKeep({ snapshot: fresh, live: null }, store.snapshot())) poller.soon();
    changed();
    spread();
    // The live connection couldn't tell which region to follow, but now we know.
    if (fresh && lost && store.player()?.region != null) { followed = ''; tune(); }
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
    /** `first` puts it at the top. */
    addGoal: async ({ type, id }: Which, quantity: number, first = false) => {
      const item = (await items()).find(type, id);
      if (!item) throw new Error('No such item');
      return changeGoals((goals, have) => (first ? addFirst : addGoal)(goals, item, quantity, have));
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
