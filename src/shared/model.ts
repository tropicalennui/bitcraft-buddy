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

/** What the live connection adds. `learned` is null when it isn't known. */
export interface Live { gear: Gear[]; professions: Stack[]; crafts: Record<string, LiveCraft>; learned: number[] | null }

/** One complete set, all fetched together. `at` is when it arrived, in milliseconds. `gone` lists claims that no longer exist. `skills` are levels by name, left out when they aren't known. */
export interface Snapshot { player: Player; places: Place[]; crafts: Craft[]; wallet: Stack[]; toolbelt: Stack[]; gone: string[]; at: number; skills?: Record<string, number> }

export interface Gear { wearing: boolean; items: Stack[] }

/** Coordinates are null indoors. `claim` is null when there isn't one, or it isn't known. */
export interface Location {
  region: number; regionName: string | null; claim: string | null;
  north: number | null; east: number | null; movedAt: number | null;
}

/** What a line of Grind tells you to do. */
export type Word =
  | 'Chop' | 'Mine' | 'Dig' | 'Fish' | 'Catch' | 'Hunt' | 'Buy' | 'Gather'
  | 'Craft' | 'Cook' | 'Unpack' | 'Smelt' | 'Bake' | 'Fire' | 'Weave' | 'Tan' | 'Breed' | 'Grow' | 'Brew' | 'Fertilise' | 'Smoke'
  | 'Fetch' | 'Collect' | 'Wait';

/**
 * One line of Grind. `kind` is the group it's in, and `word` is what it says. `first` is what to do to each place before gathering there, or null. `needs` is what you're missing, like "Carpentry 20" or something to learn. `trains` is the skill that improves by doing it, or empty. `done` is only for a craft you've already started.
 * `until` is when a wait ends, in milliseconds, or null when that isn't known.
 * `shares` is how much of it each goal needs, by keys like `Item:5`.
 * `recipe` is the one used by a craft you haven't started, and `choice` is whether there are others.
 */
export interface StepNow {
  stage: number; kind: 'gather' | 'collect' | 'make' | 'wait'; word: Word; item: Item; quantity: number;
  trains: string; needs: string[]; from: string | null; station: string | null; uses: { name: string; quantity: number }[]; about: boolean;
  first: { how: string; place: string; uses: { name: string; quantity: number }[] } | null;
  until: number | null; queued: boolean; done: number | null; recipe: number | null; choice: boolean;
  shares: { goal: string; quantity: number; uses: { name: string; quantity: number }[] }[];
}

/** One way to make something. `have` is null when it isn't known. `also` tells apart recipes that would otherwise look the same. */
export interface Way {
  id: number; uses: { name: string; quantity: number; have: number | null }[]; makes: number; about: boolean;
  needs: string[]; also: string;
}
/** A recipe you've chosen for an item. */
export interface Chosen { item: Item; recipe: number; uses: string[]; needs: string[] }

/** `failing` means the newest attempt failed, so `snapshot` is older than it should be. `dev` marks the development copy. */
export interface AppState { dev: boolean; player: Player | null; snapshot: Snapshot | null; gear: Gear[] | null; professions: Stack[]; goals: GoalNow[]; grind: StepNow[] | 'loading' | 'failed'; failing: boolean }
