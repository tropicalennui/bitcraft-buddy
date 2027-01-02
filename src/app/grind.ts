import type { Catalogue } from '../gamedata/items.ts';
import { givenBy, type Book, type Given, type Key, type Recipe, type ToolNeed } from '../planner/book.ts';
import { createPlanner, isGathering, type Coming, type Step } from '../planner/plan.ts';
import { bestOf, madeFrom, toolFor, type Kit } from '../planner/tools.ts';
import { canMake, counted, placeLabel, type Prefs } from '../shared/inventory.ts';
import { plantedThen } from './late.ts';
import type { Chosen, Craft, Goal, Item, ItemType, Live, Need, Patches, Planted, Snapshot, Started, StepNow, Use, Way, Word } from '../shared/model.ts';

/** What a started craft will give you. The live connection knows best how far along it is, when there is one. */
function comingFrom(c: Craft, book: Book, live: Live | null): Coming[] {
  const recipe = book.recipes[c.recipe], now = live?.crafts[c.id];
  const gives: Pick<Coming, 'key' | 'quantity' | 'about'>[] = recipe
    ? (Object.entries(recipe.gives) as [Key, Given][]).map(([key, g]) => ({ key, quantity: Math.floor(g.average * c.count + 1e-9), about: !g.sure }))
    : c.gives.map((i) => ({ key: `${i.type}:${i.id}`, quantity: i.quantity, about: false }));
  const state = c.finished || now?.state === 'done' ? 'ready' : c.passive ? 'wait' : 'started';
  const until = now?.state === 'going' && recipe?.seconds ? now.at + recipe.seconds * 1000 : null;
  return gives.filter((g) => g.quantity > 0).map((g) => ({ ...g, state, place: `the ${c.place}`, word: recipe?.word ?? 'Craft', trains: recipe?.trains ?? '', until, queued: now?.state === 'queued', done: c.done, recipe: c.recipe }));
}

/** What something planted will give you, when it's a crop. One that's gone was harvested, unless it hadn't started growing. Extras like straw are down to luck, so they only count once you have them. */
function plantedFrom({ id, what, until, missing }: Planted, { patches, recipes }: Book): Coming[] {
  const patch = patches[what], recipe = patch && recipes[patch.recipe], grow = recipe?.grow;
  if (!patch || !grow) return [];
  if (missing && patch.state === 'started') return [];
  const { done } = patch, state = missing ? 'ready' : patch.state, { word, trains, uses } = recipe;
  const one = { state, place: '', about: true, word, trains, until: state === 'wait' ? until : null, queued: false, done: 0, patch: { id, recipe: recipe.id, uses: uses.slice(done) } };
  return [{ ...one, key: grow.crop, quantity: givenBy(recipe, grow.crop).average }, { ...one, key: grow.own[0], quantity: grow.returns }];
}

/** What the step says to do. Only things you've started are collected or harvested, and what's in storage is fetched. */
function wordOf(s: Step, { recipes, sources }: Book): Word {
  switch (s.kind) {
    case 'gather': return sources[s.key]?.word ?? 'Gather';
    case 'collect': return s.field ? 'Harvest' : s.coming ? 'Collect' : 'Fetch';
    case 'wait': return 'Wait';
    case 'finish': return s.word;
    case 'make': return recipes[s.recipe]?.word ?? 'Craft';
  }
}

/** What to do with each ingredient. Only crops say, and what's been done already is missing from the front. */
function howOf(s: Step, recipe: Recipe | undefined): Use['how'][] {
  const all: Use['how'][] = recipe?.grow ? [undefined, ...recipe.grow.how] : [];
  return s.kind === 'make' ? all.slice(-s.uses.length) : [];
}
const patchesOf = ({ field }: Pick<Step, 'field'>): Patches | null => (field ? { count: field.count, rounds: field.rounds, planted: field.ground.length > 0 } : null);

/** What it takes to harvest something, which is what it took to plant it. */
const cropOf = (k: Key, { recipes }: Book) => Object.values(recipes).find(({ grow }) => grow && (grow.crop === k || grow.own[0] === k));
/** Only what you do yourself takes a tool. */
function toolOf(s: Step, book: Book): ToolNeed | undefined {
  switch (s.kind) {
    case 'gather': return book.sources[s.key]?.tool;
    case 'collect': return s.field && cropOf(s.key, book)?.tool;
    case 'make': case 'finish': return book.recipes[s.recipe ?? 0]?.tool;
    case 'wait': return undefined;
  }
}
/** Your tools, or null when it isn't known what's on your toolbelt. */
export function kitOf(snapshot: Snapshot | null, prefs: Prefs): Kit | null {
  if (!snapshot?.toolbelt) return null;
  const places = counted(snapshot, prefs), near = ['you', 'ride'], far = (p: (typeof places)[number]) => (near.indexOf(p.group) + 3) % 3;
  const keys = (stacks: Snapshot['wallet']) => stacks.map((i): Key => `${i.type}:${i.id}`);
  return { belt: keys(snapshot.toolbelt), rest: places.toSorted((a, b) => far(a) - far(b)).flatMap((p) => keys(p.items).map((key) => ({ key, at: placeLabel(p, places) }))) };
}

type Owned = Map<string, number> | null;
const MOST_FOUND = 50;
const NO_BOOK: Book = { recipes: {}, makes: {}, sources: {}, tiers: {}, currency: [], knowledge: {}, patches: {}, crafts: {}, skills: {}, tools: [] };
/** Levels, what's been learned, and your tools, when they're known. `hide` leaves out recipes that take more than that. */
export interface Maker { skills: Snapshot['skills']; learned: number[] | null; kit: Kit | null; hide: boolean }

/** Loads the recipes, then turns goals and what you own into the lines on Grind. */
export function createGrind(items: () => Promise<Catalogue>, book: () => Promise<Book>, maker: () => Maker) {
  let ready: { all: Catalogue; recipes: Book } | null = null, latest: { about: string; planner: ReturnType<typeof createPlanner> } | null = null;
  let loading: Promise<boolean> | null = null, failed = false;
  /** Worked out once for each kind and level, because there are far more recipes than those. */
  const using = new WeakMap<Kit, Map<string, ReturnType<typeof toolFor>>>();
  function toolNow(tool: ToolNeed, kit: Kit, skills: Snapshot['skills']) {
    const all = using.get(kit) ?? new Map<string, ReturnType<typeof toolFor>>(), key = tool.join();
    using.set(kit, all);
    if (!all.has(key)) {
      const job = toolFor(tool, ready!.recipes.tools, kit, skills);
      all.set(key, job && { ...job, tool: job.tool?.at === undefined && job.tool ? { key: madeFrom(kit.belt, job.tool.key, ready!.recipes) } : job.tool });
    }
    return all.get(key) ?? null;
  }
  const describe = (k: Key) => { const [type, id] = k.split(':'); return ready!.all.describe(type as ItemType, Number(id)); };
  /** Things can share a name and only differ in rarity. */
  const called = ({ name, rarity }: Item) => (rarity === 'Common' ? name : `${name} (${rarity})`);
  /** What's missing. Nothing is when it isn't known. */
  function lacking({ skill, level, learn = [], tool }: Pick<Recipe, 'skill' | 'level'> & { learn?: number[]; tool?: ToolNeed | undefined }, { skills, learned, kit }: Maker): Need[] {
    const { knowledge } = ready!.recipes, job = tool && kit && toolNow(tool, kit, skills), takes = new Map([[skill, level]]);
    if (job) takes.set(job.skill[0], Math.max(job.skill[1], takes.get(job.skill[0]) ?? 0));
    return [
      ...[...takes].filter(([name, n]) => (skills?.[name] ?? n) < n).map(([name, n]) => ({ what: `${name} ${n}` })),
      ...(learned ? learn.filter((id) => !learned.includes(id)).map((id) => ({ what: knowledge[id] ?? 'something to learn' })) : []),
      ...(job?.tool ? [needTool(job.tool)] : []),
    ];
  }
  /** One that players can't make or gather, like a Cooking Pot, is only named. */
  function needTool({ key, at }: { key: Key; at?: string }): Need {
    const { name: what, type, id } = describe(key);
    if (at !== undefined) return { what, at };
    const { makes, recipes, sources } = ready!.recipes;
    return { what, ...((sources[key] || makes[key]?.some((r) => recipes[r] && !recipes[r].never)) && { add: { type, id } }) };
  }
  const can = (r: Recipe, me: Maker) => canMake(lacking(r, me));
  /** Finding the simplest recipes takes a moment, so it's only done again when what you can make has changed. */
  function plannerFor(me: Maker) {
    const { recipes } = ready!, learned = me.learned?.filter((id) => id in recipes.knowledge).sort((a, b) => a - b);
    // Only the best ones matter here, so moving a tool to your toolbelt changes nothing.
    const best = me.hide && me.kit ? bestOf(recipes.tools, me.kit, me.skills) : null;
    const able = (r: Recipe) => canMake(lacking({ ...r, tool: undefined }, me)) && (!best || !r.tool || (best.get(r.tool[0]) ?? -1) >= r.tool[1]);
    const about = JSON.stringify([learned, me.hide && me.skills, best && [...best].sort(([a], [b]) => a - b)]);
    if (latest?.about !== about) {
      latest = { about, planner: createPlanner(recipes, { last: (r) => (me.learned ? r.learn.some((id) => !me.learned!.includes(id)) : r.learn.length > 0), can: (r) => !me.hide || able(r) }) };
    }
    return latest.planner;
  }
  /** Opening a package only counts as a choice while you have one. */
  const open = (k: Key, owned: Owned, planner: ReturnType<typeof plannerFor>): Recipe[] => planner.waysOf(k).filter((r) => !r.never && (!r.unpacks || r.uses.every(([u]) => owned?.get(u))));
  return {
    /** What a craft makes, and how many. Without the recipes, it's what the relay says. */
    gives: (c: Craft): [Key, number][] => comingFrom(c, ready?.recipes ?? NO_BOOK, null).map((g) => [g.key, g.quantity]),
    /** The same for a crop that's been harvested, and nothing for anything else. */
    harvest: (p: Planted): [Key, number][] => plantedFrom(p, ready?.recipes ?? NO_BOOK).map((g) => [g.key, g.quantity]),
    /** Safe to call often. True when the recipes have just arrived, or just failed to. */
    load(): Promise<boolean> {
      if (ready) return Promise.resolve(false);
      return loading ??= Promise.all([items(), book()]).then(([all, b]) => {
        ready = { all, recipes: b };
      }).catch((e) => {
        failed = true;
        console.warn(`Recipes failed to load: ${e instanceof Error ? e.message : e}`);
      }).then(() => { loading = null; return true; });
    },
    steps(goals: Goal[], snapshot: Snapshot | null, prefs: Prefs, live: Live | null): Step[] | 'loading' | 'failed' {
      if (!ready) return failed ? 'failed' : 'loading';
      if (!snapshot) return 'loading';
      const { recipes } = ready, places = counted(snapshot, prefs);
      const piles = places.map((p) => ({
        // What's in a cart, raft or mount travels with you, so it never needs fetching.
        place: placeLabel(p, places), onYou: p.group === 'you' || p.group === 'ride', has: new Map(p.items.map((i): [Key, number] => [`${i.type}:${i.id}`, i.quantity])),
      }));
      return plannerFor(maker()).plan(goals, piles, [...snapshot.crafts.flatMap((c) => comingFrom(c, recipes, live)), ...plantedThen(snapshot, live?.planted).flatMap((p) => plantedFrom(p, recipes))], prefs.recipes, {
        place: 'Toolbelt', onYou: false, has: new Map((snapshot.toolbelt ?? []).map((i): [Key, number] => [`${i.type}:${i.id}`, i.quantity])),
      });
    },
    /** What you've started, and how far along it is. What's gone is left out, because that was collected or removed. */
    started(snapshot: Snapshot | null, live: Live | null): Started[] {
      if (!ready || !snapshot) return [];
      const { recipes } = ready;
      const all = [...snapshot.crafts.map((c) => ({ of: c, gives: comingFrom(c, recipes, live) })), ...plantedThen(snapshot, live?.planted).map((p) => ({ of: p, gives: plantedFrom(p, recipes) }))];
      return all.flatMap(({ of, gives: [first, ...more] }) => (first && !of.missing ? [{ id: of.id, state: first.state, gives: [first, ...more].map((g) => g.key) }] : []));
    },
    /** Adds names, and marks what you can't make yet. */
    lines(steps: Step[], owned: Owned): StepNow[] {
      if (!ready) return [];
      const { recipes } = ready, me = maker(), planner = plannerFor(me);
      const named = (uses: [Key, number][], how: Use['how'][] = []) => uses.map(([k, quantity], i): Use => ({ name: describe(k).name, quantity, ...(how[i] && { how: how[i] }) }));
      /** What to do to each place before gathering there. */
      function firstOf(s: Step): StepNow['first'] {
        const first = s.kind === 'gather' && recipes.sources[s.key]?.first;
        return first ? { ...first, uses: named(first.uses) } : null;
      }
      const canChoose = (s: Step & { kind: 'make' }) => !s.field?.ground.length && open(s.key, owned, planner).filter((r) => r.id === s.recipe || !me.hide || can(r, me)).length > 1;
      const foundOf = (s: Step): StepNow['found'] => (s.kind === 'gather' && recipes.sources[s.key]?.found) || null;
      /** What only some kinds of step have. */
      function extrasOf(s: Step): Pick<StepNow, 'about' | 'from' | 'until' | 'queued' | 'done' | 'recipe' | 'choice'> {
        const about = 'about' in s && s.about, none = { about, from: null, until: null, queued: false, done: null, recipe: null, choice: false };
        switch (s.kind) {
          case 'gather': return none;
          case 'collect': return { ...none, from: s.from || null };
          case 'wait': return { ...none, from: s.from || null, until: s.until, queued: s.queued };
          case 'finish': return { ...none, from: s.from, done: s.done, recipe: s.recipe ?? null };
          case 'make': return { ...none, recipe: s.recipe, choice: canChoose(s) };
        }
      }
      return steps.map((s): StepNow => {
        const recipe = s.kind === 'make' ? recipes.recipes[s.recipe] : undefined, how = howOf(s, recipe), word = wordOf(s, recipes), patches = patchesOf(s);
        return {
          stage: s.stage, kind: isGathering(word) ? 'gather' : s.kind === 'finish' ? 'make' : s.kind, word, item: describe(s.key), quantity: s.quantity, trains: s.trains,
          needs: lacking({ skill: s.skill, level: s.level, learn: recipe?.learn ?? [], tool: toolOf(s, recipes) }, me),
          station: recipe?.station ?? null,
          uses: s.kind === 'make' ? named(s.uses, how) : [], shares: s.shares.map((o) => ({ goal: o.goal, quantity: o.quantity, uses: named(o.uses, how), patches: patchesOf(o) })),
          first: firstOf(s), patches, found: foundOf(s), ...extrasOf(s),
        };
      });
    },
    /** The ways to make something. Ones you can make come first, and of those, ones you have everything for. */
    ways(k: Key, owned: Owned): Way[] {
      if (!ready) return [];
      const me = maker(), some = open(k, owned, plannerFor(me));
      const looks = (r: Recipe) => JSON.stringify([r.uses, r.gives[k]]);
      const all = some.map((r): Way & { ready: boolean } => {
        const twins = some.filter((o) => looks(o) === looks(r)), extras = (Object.keys(r.gives) as Key[]).filter((g) => g !== k);
        const also = twins.length < 2 ? '' : [
          twins.some((t) => t.station !== r.station) && r.station && `Made at: ${r.station}`,
          extras.length > 0 && `Also makes ${extras.slice(0, 3).map((g) => called(describe(g))).join(', ')}`,
        ].filter(Boolean).join('. ');
        return {
          id: r.id, needs: lacking(r, me), makes: givenBy(r, k).average, about: !givenBy(r, k).sure, also,
          uses: r.uses.map(([u, quantity]) => ({ name: called(describe(u)), quantity, have: owned && (owned.get(u) ?? 0) })),
          ready: r.uses.every(([u, n]) => (owned?.get(u) ?? 0) >= n),
        };
      });
      // Some are in the game twice, with nothing to tell them apart.
      const text = (w: Way) => JSON.stringify([w.uses, w.makes, w.about, w.also, w.needs]);
      const once = all.filter((w, i) => all.findIndex((o) => text(o) === text(w)) === i);
      const rank = (w: (typeof once)[number]) => (canMake(w.needs) ? 0 : 2) + (w.ready ? 0 : 1);
      return once.sort((a, b) => rank(a) - rank(b)).map(({ ready: _, ...w }) => w);
    },
    /** Items by name, where there's more than one way to make them. `all` also counts the ways that are hidden. */
    findChoices(text: string, owned: Owned, all = false): Item[] {
      if (!ready) return [];
      const me = maker(), planner = plannerFor(me), shown = (r: Recipe) => all || !me.hide || can(r, me);
      return ready.all.search(text, Infinity).filter((i) => open(`${i.type}:${i.id}`, owned, planner).filter(shown).length > 1).slice(0, MOST_FOUND);
    },
    /** Leaves out any the game no longer has. */
    chosen(saved: Prefs['recipes']): Chosen[] {
      const me = maker();
      return (Object.entries(saved) as [Key, number][]).flatMap(([k, id]) => {
        const recipe = ready?.recipes.makes[k]?.includes(id) && ready.recipes.recipes[id];
        return recipe && !recipe.never ? [{ item: describe(k), recipe: id, uses: recipe.uses.map(([u]) => called(describe(u))), needs: lacking(recipe, me) }] : [];
      }).sort((a, b) => a.item.name.localeCompare(b.item.name, 'en'));
    },
  };
}
