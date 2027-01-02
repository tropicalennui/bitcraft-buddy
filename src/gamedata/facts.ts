// What the game data adds to the relay's answers: names, and what each craft takes.
import type { Book } from '../planner/book.ts';
import type { ItemType } from '../shared/model.ts';
import type { Facts } from '../source/rows.ts';
import type { Buildings } from './buildings.ts';
import type { Catalogue } from './items.ts';

/** Your things only need names, so they never wait for the recipes, and still show if the recipes or buildings fail. `fresh` is called once the recipes arrive. */
export function createFacts(items: () => Promise<Catalogue>, buildings: () => Promise<Buildings>, book: () => Promise<Book>) {
  let kinds: Buildings = {}, known: Pick<Book, 'crafts' | 'skills'> | null = null;
  return async (fresh: () => void = () => {}): Promise<Facts> => {
    if (!known) void book().then((b) => { known = b; fresh(); }).catch(() => { /* Grind says so */ });
    const [{ nameOf }] = await Promise.all([items(), buildings().then((b) => { kinds = b; }).catch(() => { /* they're called Storage */ })]);
    return {
      nameOf,
      building: (id) => (kinds[id] ? { name: kinds[id][0], stores: kinds[id][1] } : null),
      skill: (id) => known?.skills[id] ?? null,
      craft: (id) => {
        const one = known?.crafts[id];
        return one ? { actions: one.actions, gives: one.gives.map(([k, quantity]) => {
          const [type, n] = k.split(':') as [ItemType, string];
          return { type, id: Number(n), name: nameOf(type, Number(n)), quantity };
        }) } : null;
      },
    };
  };
}
