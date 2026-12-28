import type { Shelves } from './store.ts';

/** Stands in for the browser's local storage. `room` is how many characters fit. */
export function memory(room = Infinity): Shelves & { room: number } {
  const kept = new Map<string, string>();
  return {
    room,
    get length() { return kept.size; },
    key: (i) => [...kept.keys()][i] ?? null,
    getItem: (k) => kept.get(k) ?? null,
    removeItem: (k) => { kept.delete(k); },
    setItem(k, v) {
      const others = [...kept].reduce((sum, [key, value]) => sum + (key === k ? 0 : value.length), 0);
      if (others + v.length > this.room) throw new Error('QuotaExceededError');
      kept.set(k, v);
    },
  };
}
