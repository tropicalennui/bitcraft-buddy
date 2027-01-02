import type { Word } from '../shared/model.ts';

/** What the game calls gathering, where we say the same or something close. Anything else is Gather, so new or odd words never reach the screen. */
const GATHERING = new Map<unknown, Word>([['Chop', 'Chop'], ['Mine', 'Mine'], ['Chip', 'Mine'], ['Dig', 'Dig'], ['Dig Up', 'Dig'], ['Fish', 'Fish'], ['Net Fish', 'Fish'], ['Catch', 'Catch']]);
export const gatherWord = (phrase: unknown): Word => GATHERING.get(phrase) ?? 'Gather';

/** One word for each station that works by itself, so it always points to the same place. */
const BY_ITSELF = new Map<string | undefined, Word>([
  ['Smelter', 'Smelt'], ['Oven', 'Bake'], ['Kiln', 'Fire'], ['Loom', 'Weave'], ['Tanning Tub', 'Tan'], ['Animal Hutch', 'Breed'], ['Farming Field', 'Grow'], ['Cask', 'Brew'],
  ['Orchard', 'Fertilise'], ['Maple Tree Orchard', 'Fertilise'], ['Apiary', 'Smoke'],
]);
/** `station` is its plain name, without a tier. Filling a bucket at a Well is the Cooking skill too, so the station decides. */
export function craftWord(station: string | undefined, { unpacks, passive }: { unpacks: boolean; passive: boolean }): Word {
  if (unpacks) return 'Unpack';
  if (passive) return BY_ITSELF.get(station) ?? 'Craft';
  return station === 'Cooking Station' ? 'Cook' : station === 'Well' ? 'Fill' : 'Craft';
}
