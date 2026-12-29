import type { Item } from '../src/shared/model.ts';

/** Items and cargo are numbered separately, so the type is part of it. */
export const keyOf = (i: Item) => `${i.type}:${i.id}`;
/** Rarity only shows when it isn't the usual one. M is for things without a tier. */
export const rarity = (i: Item) => (i.rarity === 'Common' ? '' : i.rarity);
export const tier = (i: Item) => (i.tier > 0 ? `T${i.tier}` : 'M');
export const about = (i: Item) => [rarity(i), tier(i)].filter(Boolean).join(' ');
export const amount = (n: number) => n.toLocaleString('en-AU');
