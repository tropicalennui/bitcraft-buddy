// Item names, tiers and rarities.
import type { Item, ItemType } from '../shared/model.ts';
import { fields, isWhole } from '../shared/unchecked.ts';
import type { NameOf } from '../source/shape.ts';
import type { Shelf } from './shelf.ts';
import { createKept } from './download.ts';

/** Name, tier, rarity, and whether players ever see it. */
type Row = [string, number, string, boolean];
type Tables = Record<ItemType, Record<string, Row>>;

export interface Catalogue {
  nameOf: NameOf;
  /** Only things players can ask for. */
  find(type: ItemType, id: number): Item | null;
  /** Anything at all, including internal items. */
  describe(type: ItemType, id: number): Item;
  search(text: string, most?: number): Item[];
}

export function slim(rows: unknown): Record<string, Row> {
  if (!Array.isArray(rows) || !rows.length) throw new Error('Game data is empty');
  return Object.fromEntries(rows.map((row): [string, Row] => {
    const { id, name, tier, rarity, compendium_entry: listed } = fields(row);
    if (!/^\d+$/.test(String(id)) || typeof name !== 'string' || !isWhole(tier) || typeof rarity !== 'string') throw new Error('Game data has an unexpected shape');
    // The game's compendium leaves out internal items. Cargo isn't in it at all, so all of that is offered.
    return [String(id), [name.trim(), tier, rarity, listed !== false && name.trim() !== '']];
  }));
}

const RARITIES = ['Common', 'Uncommon', 'Rare', 'Epic', 'Legendary', 'Mythic'];

export function catalogue(tables: Tables): Catalogue {
  const item = (type: ItemType, id: number, [name, tier, rarity]: Row): Item => ({ type, id, name, tier, rarity: rarity === 'Default' ? 'Common' : rarity });
  const offered = (['Item', 'Cargo'] as const).flatMap((type) => Object.entries(tables[type])
    .filter(([, row]) => row[3]).map(([id, row]) => ({ ...item(type, Number(id), row), low: row[0].toLowerCase() })));
  const nameOf: NameOf = (type, id) => tables[type][id]?.[0] || `Unknown ${type.toLowerCase()} ${id}`;
  offered.sort((a, b) => a.name.localeCompare(b.name, 'en') || RARITIES.indexOf(a.rarity) - RARITIES.indexOf(b.rarity));
  return {
    nameOf,
    describe: (type, id) => item(type, id, [nameOf(type, id), tables[type][id]?.[1] ?? 0, tables[type][id]?.[2] ?? 'Common', false]),
    find(type, id) {
      const row = tables[type][id];
      return row?.[3] ? item(type, id, row) : null;
    },
    /** Names starting with the text come first. */
    search(text, most = 50) {
      const want = text.trim().toLowerCase();
      if (!want) return [];
      const hits = offered.filter((o) => o.low.includes(want));
      return [...hits.filter((o) => o.low.startsWith(want)), ...hits.filter((o) => !o.low.startsWith(want))]
        .slice(0, most).map(({ low: _, ...rest }) => rest);
    },
  };
}

export function createCatalogue(shelf: Shelf, get?: typeof fetch): () => Promise<Catalogue> {
  const load = createKept<Tables>(shelf, 'items', async (download) => {
    const [Item, Cargo] = await Promise.all([download('item_desc'), download('cargo_desc')]);
    return { Item: slim(Item), Cargo: slim(Cargo) };
  }, get);
  let made: Promise<Catalogue> | null = null;
  return () => (made ??= load().then(catalogue).catch((e) => { made = null; throw e; }));
}
