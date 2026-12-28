import type { Catalogue } from '../gamedata/items.ts';
import type { Book, Key } from '../planner/book.ts';
import { createPlanner, type Coming, type Step } from '../planner/plan.ts';
import { counted, placeLabel, type Prefs } from '../shared/inventory.ts';
import type { Craft, Goal, ItemType, Live, Snapshot, StepNow } from '../shared/model.ts';

/** What a started craft will give you. The live connection knows best how far along it is, when there is one. */
function comingFrom(c: Craft, book: Book, live: Live | null): Coming[] {
  const recipe = book.recipes[c.recipe], now = live?.crafts[c.id];
  const gives = recipe
    ? (Object.entries(recipe.gives) as [Key, { average: number; sure: boolean }][]).map(([key, g]) => ({ key, quantity: Math.floor(g.average * c.count + 1e-9), about: !g.sure }))
    : c.gives.map((i) => ({ key: `${i.type}:${i.id}` as Key, quantity: i.quantity, about: false }));
  const state = c.finished || now?.state === 'done' ? 'ready' : c.passive ? 'wait' : 'started';
  const until = now?.state === 'going' && recipe?.seconds ? now.at + recipe.seconds * 1000 : null;
  return gives.filter((g) => g.quantity > 0).map((g) => ({ ...g, state, place: `the ${c.place}`, trains: recipe?.trains ?? '', until, queued: now?.state === 'queued', done: c.done }));
}

const NO_BOOK: Book = { recipes: {}, makes: {}, sources: {}, tiers: {}, currency: [] };

/** Loads the recipes, then turns goals and what you own into the lines on Grind. */
export function createGrind(items: () => Promise<Catalogue>, book: () => Promise<Book>) {
  let ready: { all: Catalogue; recipes: Book; plan: ReturnType<typeof createPlanner> } | null = null;
  let loading: Promise<boolean> | null = null, failed = false;
  return {
    /** What a craft makes, and how many. Without the recipes, it's what the relay says. */
    gives: (c: Craft): [Key, number][] => comingFrom(c, ready?.recipes ?? NO_BOOK, null).map((g) => [g.key, g.quantity]),
    /** Safe to call often. True when the recipes have just arrived, or just failed to. */
    load(): Promise<boolean> {
      if (ready) return Promise.resolve(false);
      return loading ??= Promise.all([items(), book()]).then(([all, b]) => {
        ready = { all, recipes: b, plan: createPlanner(b) };
      }).catch((e) => {
        failed = true;
        console.warn(`Recipes failed to load: ${e instanceof Error ? e.message : e}`);
      }).then(() => { loading = null; return true; });
    },
    steps(goals: Goal[], snapshot: Snapshot | null, prefs: Prefs, live: Live | null): Step[] | 'loading' | 'failed' {
      if (!ready) return failed ? 'failed' : 'loading';
      if (!snapshot) return 'loading';
      const { recipes, plan } = ready, places = counted(snapshot.places, prefs);
      const piles = places.map((p) => ({
        place: placeLabel(p, places), onYou: p.group === 'you', has: new Map(p.items.map((i) => [`${i.type}:${i.id}` as Key, i.quantity])),
      }));
      return plan(goals, piles, snapshot.crafts.flatMap((c) => comingFrom(c, recipes, live)));
    },
    /** Adds names, and marks the skills that are too low. */
    lines(steps: Step[], snapshot: Snapshot): StepNow[] {
      if (!ready) return [];
      const { all, recipes } = ready;
      const describe = (k: Key) => { const [type, id] = k.split(':'); return all.describe(type as ItemType, Number(id)); };
      return steps.map((s): StepNow => {
        const level = snapshot.skills?.[s.skill];
        return {
          stage: s.stage, kind: s.kind === 'finish' ? 'make' : s.kind, item: describe(s.key), quantity: s.quantity, skill: s.skill, trains: s.trains,
          needs: level !== undefined && level < s.level ? s.level : null,
          from: 'from' in s ? s.from : null,
          station: s.kind === 'make' ? recipes.recipes[s.recipe]?.station ?? null : null,
          uses: s.kind === 'make' ? s.uses.map(([k, quantity]) => ({ name: describe(k).name, quantity })) : [],
          about: 'about' in s && s.about,
          until: s.kind === 'wait' ? s.until : null, queued: s.kind === 'wait' && s.queued, done: s.kind === 'finish' ? s.done : null,
        };
      });
    },
  };
}
