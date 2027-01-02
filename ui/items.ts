import type { Item, StepNow } from '../src/shared/model.ts';

/** Items and cargo are numbered separately, so the type is part of it. */
export const keyOf = (i: Item) => `${i.type}:${i.id}`;
/** What's growing, or ready to harvest. */
export const growing = ({ kind, patches }: Pick<StepNow, 'kind' | 'patches'>) => patches && `${patchesOf(patches.count)}${kind === 'wait' ? ' growing' : ''}`;
/** Rarity only shows when it isn't the usual one. M is for things without a tier. */
export const rarity = (i: Item) => (i.rarity === 'Common' ? '' : i.rarity);
/** Things can share a name and only differ in rarity. */
export const called = (i: Item) => [i.name, rarity(i)].filter(Boolean).join(', ');
export const tier = (i: Item) => (i.tier > 0 ? `T${i.tier}` : 'M');
export const about = (i: Item) => [rarity(i), tier(i)].filter(Boolean).join(' ');
export const amount = (n: number) => n.toLocaleString('en-AU');
/** What to do to each place before gathering there. */
export const readying = ({ how, place, uses }: NonNullable<StepNow['first']>) => `${how} each ${place} with ${uses.map((u) => `${amount(u.quantity)} ${u.name}`).join(', ')}`;
/** Some names are already for several, like Seeds or Wild Grains. */
const several = (name: string, n: number) => (n === 1 || name.endsWith('s') ? name : `${name}${/(?:sh|ch|x)$/.test(name) ? 'es' : 's'}`);
/** Which wild plant to look for, and about how many it takes. */
export function finding({ place, each, sure }: NonNullable<StepNow['found']>, quantity: number): string {
  if (each === null) return `a rare find from ${several(place, 2)}`;
  const n = Math.ceil(quantity / each - 1e-9);
  return `from ${sure ? '' : 'about '}${amount(n)} ${several(place, n)}`;
}
const patchesOf = (n: number) => `${amount(n)} ${n === 1 ? 'patch' : 'patches'}`;
/** How many patches to plant, then what to do to them in order. Ones in the ground already only say what's left to do. */
export function planting({ count, rounds, planted }: NonNullable<StepNow['patches']>, { station, uses }: Pick<StepNow, 'station' | 'uses'>): string {
  const steps = uses.map(({ name, quantity, how }) => `${how ? `${how} with ` : ''}${amount(quantity)} ${how === 'water' ? several(name, quantity) : name}`);
  if (steps.length > 1) steps.push(`then ${steps.pop()}`);
  const where = planted ? `${patchesOf(count)} already planted` : `on ${station}, ${patchesOf(count)}${rounds > 1 ? ` in about ${amount(rounds)} rounds` : ''}`;
  return `${where}: ${steps.join(', ')}`;
}
/** Where to make something, and what goes in. A no-break space keeps each amount with the end of its name. */
export const making = ({ station, uses }: Pick<StepNow, 'station' | 'uses'>) => [
  station && `at ${/^[aeiou]/i.test(station) ? 'an' : 'a'} ${station}`,
  uses.length > 0 && `using ${uses.map((u) => `${u.name}\u00a0×${amount(u.quantity)}`).join(', ')}`,
].filter(Boolean).join(', ');
