import test from 'node:test';
import assert from 'node:assert/strict';
import { browserShelf } from './shelf.ts';

/** A pretend browser cache, which keeps things by their address. */
function pretendCache() {
  const kept = new Map<string, Response>();
  const cache = {
    match: async (path: string) => kept.get(path)?.clone(),
    keys: async () => [...kept.keys()].map((path) => ({ url: `https://example.com${path}` })),
    delete: async ({ url }: { url: string }) => kept.delete(new URL(url).pathname),
    put: async (path: string, answer: Response) => { kept.set(path, answer); },
  };
  return { kept, caches: { open: async () => cache } };
}

test('saving game data removes older copies of the same kind, and nothing else', async (t) => {
  const { kept, caches } = pretendCache(), before = Object.getOwnPropertyDescriptor(globalThis, 'caches');
  Object.defineProperty(globalThis, 'caches', { value: caches, configurable: true });
  t.after(() => { if (before) Object.defineProperty(globalThis, 'caches', before); else Reflect.deleteProperty(globalThis, 'caches'); });
  const shelf = browserShelf();
  for (const name of ['recipes-5', 'items-2', 'recipes-6']) await shelf.write(name, name);
  assert.deepEqual([...kept.keys()], ['/game-data/items-2.json', '/game-data/recipes-6.json']);
  assert.deepEqual([await shelf.read('recipes-6'), await shelf.read('recipes-5')], ['recipes-6', null]);
});
