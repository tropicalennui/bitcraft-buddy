/** Where prepared game data is kept between visits. */
export interface Shelf {
  read(name: string): Promise<string | null>;
  write(name: string, text: string): Promise<void>;
  /** Runs one piece of work at a time for each name, across every tab. */
  alone<T>(name: string, work: () => Promise<T>): Promise<T>;
}

const CACHE = 'crafting-game-data';
const path = (name: string) => `/game-data/${name}.json`;

/** The browser's own cache. It's too big for local storage, and losing it only means downloading it again. */
export const browserShelf = (): Shelf => ({
  async read(name) {
    const found = await (await caches.open(CACHE)).match(path(name));
    return found ? found.text() : null;
  },
  async write(name, text) {
    const cache = await caches.open(CACHE), [kept = name] = name.split('-'), kind = path(kept).replace('.json', '-');
    for (const old of await cache.keys()) if (new URL(old.url).pathname.startsWith(kind)) await cache.delete(old);
    await cache.put(path(name), new Response(text, { headers: { 'content-type': 'application/json' } }));
  },
  alone: (name, work) => navigator.locks.request(`crafting-${name}`, work),
});
