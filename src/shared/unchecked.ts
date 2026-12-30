// For data from outside the app, such as the relay's answers and backup files. It stays "unknown" until it's been checked.

/** What's in an object. Anything else has nothing in it. */
export const fields = (x: unknown): Record<string, unknown> => (typeof x === 'object' && x !== null ? x as Record<string, unknown> : {});
/** What's in a list. Anything else is empty. */
export const list = (x: unknown): unknown[] => (Array.isArray(x) ? x : []);
export const isWhole = (x: unknown): x is number => Number.isInteger(x);
/** A whole number that's small enough to be exact. */
export const isExact = (x: unknown): x is number => Number.isSafeInteger(x);
