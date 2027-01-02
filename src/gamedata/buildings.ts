// What each kind of building is called, and whether it's for storage.
import { fields, list } from '../shared/unchecked.ts';
import { createKept, type Row } from './download.ts';
import type { Shelf } from './shelf.ts';

/** By the game's number for it. */
export type Buildings = Record<number, [name: string, stores: boolean]>;

/** Storage for items, and for cargo. */
const STORAGE: unknown[] = [3, 4];
export const slimBuildings = (rows: Row[]): Buildings => Object.fromEntries(rows.map((r) => {
  if (!/^\d+$/.test(String(r.id)) || typeof r.name !== 'string') throw new Error('Game data has an unexpected shape');
  return [Number(r.id), [r.name.trim(), list(r.functions).some((f) => STORAGE.includes(fields(f).function_type))]];
}));

export const createBuildings = (shelf: Shelf, get?: typeof fetch) => createKept(shelf, 'buildings-1', async (download) => slimBuildings(await download('building_desc')), get);
