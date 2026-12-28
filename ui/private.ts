/**
 * Whether this looks like a private window, where everything is forgotten when it closes.
 * Only Firefox gives it away, by refusing private file storage. Other browsers hide it, so false can also mean "can't tell".
 */
export const isPrivate = (): Promise<boolean> =>
  navigator.storage?.getDirectory?.().then(() => false, (e) => e instanceof DOMException && e.name === 'SecurityError') ?? Promise.resolve(false);
