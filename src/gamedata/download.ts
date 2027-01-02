// Game data from the community BitCraft_GameData project, at a fixed commit.
// Each browser downloads it from there on first use. Never committed or hosted here: it has its own licence.
import type { Shelf } from './shelf.ts';

const COMMIT = 'fcf048c9f886782a82f6923b83dcfecb626ac93e';
const url = (file: string) => `https://raw.githubusercontent.com/BitCraftToolBox/BitCraft_GameData/${COMMIT}/static/${file}.json`;

/** After a failed download, how long before trying again. */
const AGAIN_MS = 30_000;

export type Row = Record<string, unknown>;
export type Download = (file: string) => Promise<Row[]>;

/** Loads one prepared file, making it from the originals the first time. */
export function createKept<T>(shelf: Shelf, name: string, make: (download: Download) => Promise<T>, get: typeof fetch = fetch): () => Promise<T> {
  const file = `${name}-${COMMIT.slice(0, 12)}`;
  let loading: Promise<T> | null = null, failedAt: number | null = null;
  const download: Download = async (part) => {
    const res = await get(url(part), { signal: AbortSignal.timeout(120_000) });
    if (!res.ok) throw new Error(`Game data download answered ${res.status}`);
    const rows: unknown = await res.json();
    if (!Array.isArray(rows) || !rows.length) throw new Error('Game data is empty');
    return rows as Row[];
  };
  async function kept(): Promise<T | null> {
    try {
      return JSON.parse(await shelf.read(file) ?? 'null') as T | null;
    } catch {
      return null; // damaged, or the browser won't say: fetch it again
    }
  }
  const load = async () => await kept() ?? shelf.alone(file, async () => {
    // Another tab may have fetched it while this one waited.
    const already = await kept();
    if (already) return already;
    const made = await make(download);
    await shelf.write(file, JSON.stringify(made)).catch((e) => console.warn(`Game data could not be kept: ${e instanceof Error ? e.message : e}`));
    return made;
  });
  // A failed download is forgotten after a while, so it's tried again, but not with every change.
  return () => {
    if (failedAt !== null && Date.now() - failedAt >= AGAIN_MS) loading = failedAt = null;
    return loading ??= load().catch((e) => { failedAt = Date.now(); throw e; });
  };
}
