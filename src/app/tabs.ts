/** What tabs tell each other. Everything saved is shared already, so most of the time "look again" is enough. */
export type Message<News> = { kind: 'changed' } | { kind: 'hello' } | { kind: 'reload' } | { kind: 'news'; news: News };

export interface Tabs<News> {
  post(message: Message<News>): void;
  listen(hear: (message: Message<News>) => void): void;
  /** Calls `start` whenever this tab becomes the one that talks to the relay, and what that returned when another takes over. */
  lead(start: () => () => void): void;
}

/** What this needs to know about the page. */
export interface Page { visible(): boolean; onVisible(tell: () => void): void; onSaved(tell: () => void): void }
const thisPage: Page = {
  visible: () => document.visibilityState === 'visible',
  onVisible: (tell) => document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') tell(); }),
  // A message can get here before what was saved does. This waits for that, and only hears about other tabs.
  onSaved: (tell) => window.addEventListener('storage', (e) => { if (e.key?.startsWith('crafting.') && e.key !== 'crafting.next') tell(); }),
};

/** Flicking between tabs shouldn't reconnect each time. */
export const SETTLE_MS = 2000;

/**
 * One tab talks to the relay for all of them, so more tabs never mean more requests.
 * Browsers slow down hidden tabs, so one you're looking at takes over from one you aren't.
 */
export function createTabs<News>(name = 'crafting-relay', page: Page = thisPage, locks: LockManager = navigator.locks, channel = new BroadcastChannel(name)): Tabs<News> {
  return {
    post: (message) => channel.postMessage(message),
    listen(hear) {
      channel.onmessage = (e: MessageEvent) => hear(e.data as Message<News>);
      page.onSaved(() => hear({ kind: 'changed' }));
    },
    lead(start) {
      let stop: (() => void) | null = null, queued: AbortController | null = null, taking = false;
      // Never finishes, so the tab keeps the lock until it closes or another tab takes it.
      const begin = () => new Promise<never>(() => { queued = null; taking = false; stop ??= start(); });
      function lost() {
        taking = false;
        stop?.();
        stop = null;
        wait();
      }
      function wait() {
        const mine = queued = new AbortController();
        locks.request(name, { signal: mine.signal }, begin).catch(() => { if (!mine.signal.aborted) lost(); });
      }
      function take() {
        if (stop || taking || !page.visible()) return;
        taking = true;
        queued?.abort();
        locks.request(name, { steal: true }, begin).catch(lost);
      }
      const soon = () => setTimeout(take, SETTLE_MS);
      wait();
      soon();
      page.onVisible(soon);
    },
  };
}
