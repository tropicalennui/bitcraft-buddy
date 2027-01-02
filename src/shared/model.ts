export type Group = 'you' | 'bank' | 'house' | 'claim' | 'ride';

/** Items and cargo have separate ID ranges, so the type always travels with the ID. */
export type ItemType = 'Item' | 'Cargo';
export interface Stack { type: ItemType; id: number; name: string; quantity: number }

/** Several items can share a name, and only differ in rarity. `tier` is below 1 for things without one. */
export interface Item { type: ItemType; id: number; name: string; tier: number; rarity: string }

/** "Have this many". Goals are in priority order. */
export interface Goal extends Item { quantity: number; finished: boolean }
/** `have` stops at the amount wanted, and is null when it isn't known. `extra` is how many more than that you'll end up with, because crafts come in batches. */
export interface GoalNow extends Goal { have: number | null; extra: { quantity: number; about: boolean } | null }

export interface Claim { id: string; name: string; region: number | null }

export interface Place { id: string; group: Group; name: string; region: number | null; items: Stack[]; claim?: Claim }

/** `id` is a 64-bit entity ID, so it stays a string. `lastActive` is in milliseconds. */
export interface Player { id: string; name: string; region: number | null; online: boolean | null; lastActive: number | null }

/**
 * Something you've started at a station and haven't collected. `done` goes from 0 to 1, but only for crafts you have to keep working on.
 * `missing` is when the relay stopped listing it, while what it made hasn't arrived yet. `arrived` is the opposite.
 */
export interface Craft { id: string; recipe: number; count: number; place: string; passive: boolean; finished: boolean; done: number; gives: Stack[]; missing?: number; arrived?: boolean }
/** `at` is when it started, in milliseconds, once it's going. */
export interface LiveCraft { state: 'queued' | 'going' | 'done'; at: number }

/**
 * Something you've put down in the world, such as a crop. `what` is the game's number for it, and `until` is when it's ready, in milliseconds, or null when that isn't known.
 * `missing` is when it was first seen to be gone, while what it gave hasn't arrived yet.
 */
export interface Planted { id: string; what: number; until: number | null; missing?: number }

/** What the live connection adds. `learned` and `planted` are null when they aren't known. */
export interface Live { gear: Gear[]; professions: Stack[]; crafts: Record<string, LiveCraft>; learned: number[] | null; planted: Planted[] | null }

/** One complete set, all fetched together. `at` is when it arrived, in milliseconds. `gone` lists claims that no longer exist. `skills` are levels by name, and `planted` is the last the live connection said. Both are left out when they aren't known, and `toolbelt` is null. */
export interface Snapshot { player: Player; places: Place[]; crafts: Craft[]; wallet: Stack[]; toolbelt: Stack[] | null; gone: string[]; at: number; skills?: Record<string, number>; planted?: Planted[] }

export interface Gear { wearing: boolean; items: Stack[] }

/** Coordinates are null indoors. `claim` is null when there isn't one, or it isn't known. */
export interface Location {
  region: number; regionName: string | null; claim: string | null;
  north: number | null; east: number | null; movedAt: number | null;
}

/** What a line of Grind tells you to do. */
export type Word =
  | 'Chop' | 'Mine' | 'Dig' | 'Fish' | 'Catch' | 'Hunt' | 'Buy' | 'Fill' | 'Gather'
  | 'Craft' | 'Cook' | 'Unpack' | 'Smelt' | 'Bake' | 'Fire' | 'Weave' | 'Tan' | 'Breed' | 'Grow' | 'Brew' | 'Fertilise' | 'Smoke' | 'Plant'
  | 'Fetch' | 'Collect' | 'Harvest' | 'Wait';

/** What a planted crop needs done to it. */
export type How = 'fertilise' | 'water';
/** `how` is only for what goes on a crop after it's planted. */
export interface Use { name: string; quantity: number; how?: How }
/** Planted spots. `planted` is whether they're in the ground already, and `rounds` is how many times to plant and harvest. */
export interface Patches { count: number; rounds: number; planted: boolean }

/** Something you're missing, like "Carpentry 20", something to learn, or a tool. `at` is where you have it already, and `add` is a tool that can go on To Do instead. */
export interface Need { what: string; at?: string; add?: Pick<Item, 'type' | 'id'> }

/**
 * One line of Grind. `kind` is the group it's in, and `word` is what it says. `first` is what to do to each place before gathering there, or null. `needs` is what you're missing. `trains` is the skill that improves by doing it, or empty. `done` is only for a craft you've already started.
 * `until` is when a wait ends, in milliseconds, or null when that isn't known.
 * `shares` is how much of it each goal needs, by keys like `Item:5`.
 * `found` is where to find something, or null. `each` is how many a whole one gives, or null when it's a rare find.
 * `patches` is only for crops.
 * `recipe` is the one used by a craft, started or not, and `choice` is whether there are others.
 */
export interface StepNow {
  stage: number; kind: 'gather' | 'collect' | 'make' | 'wait'; word: Word; item: Item; quantity: number;
  trains: string; needs: Need[]; from: string | null; station: string | null; uses: Use[]; about: boolean;
  first: { how: string; place: string; uses: { name: string; quantity: number }[] } | null;
  found: { place: string; each: number | null; sure: boolean } | null; patches: Patches | null;
  until: number | null; queued: boolean; done: number | null; recipe: number | null; choice: boolean;
  shares: { goal: string; quantity: number; uses: Use[]; patches: Patches | null }[];
}

/** One way to make something. `have` is null when it isn't known. `also` tells apart recipes that would otherwise look the same. */
export interface Way {
  id: number; uses: { name: string; quantity: number; have: number | null }[]; makes: number; about: boolean;
  needs: Need[]; also: string;
}
/** A recipe you've chosen for an item. */
export interface Chosen { item: Item; recipe: number; uses: string[]; needs: Need[] }

/** A craft or crop you've started. `state` is `started` while it still needs something from you. `gives` has keys like `Item:5`. */
export interface Started { id: string; state: 'started' | 'wait' | 'ready'; gives: string[] }

/** `failing` means the newest attempt failed, so `snapshot` is older than it should be. `dev` marks the development copy. */
export interface AppState { dev: boolean; player: Player | null; snapshot: Snapshot | null; gear: Gear[] | null; professions: Stack[]; goals: GoalNow[]; grind: StepNow[] | 'loading' | 'failed'; started: Started[]; failing: boolean }
