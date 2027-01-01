import type { Item, StepNow } from '../src/shared/model.ts';

/** Items and cargo are numbered separately, so the type is part of it. */
export const keyOf = (i: Item) => `${i.type}:${i.id}`;
/** Rarity only shows when it isn't the usual one. M is for things without a tier. */
export const rarity = (i: Item) => (i.rarity === 'Common' ? '' : i.rarity);
export const tier = (i: Item) => (i.tier > 0 ? `T${i.tier}` : 'M');
export const about = (i: Item) => [rarity(i), tier(i)].filter(Boolean).join(' ');
export const amount = (n: number) => n.toLocaleString('en-AU');
/** What to do to each place before gathering there. */
export const readying = ({ how, place, uses }: NonNullable<StepNow['first']>) => `${how} each ${place} with ${uses.map((u) => `${amount(u.quantity)} ${u.name}`).join(', ')}`;
/** Where to make something, and what goes in. A no-break space keeps each amount with the end of its name. */
export const making = ({ station, uses }: Pick<StepNow, 'station' | 'uses'>) => [
  station && `at ${/^[aeiou]/i.test(station) ? 'an' : 'a'} ${station}`,
  uses.length > 0 && `using ${uses.map((u) => `${u.name}\u00a0×${amount(u.quantity)}`).join(', ')}`,
].filter(Boolean).join(', ');
