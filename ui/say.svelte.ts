import { tick } from 'svelte';
import type { Action } from 'svelte/action';

/** What screen readers have just been told. App.svelte keeps it on the page, where nobody sees it. */
export const said = $state<{ id: number; text: string }[]>([]);
let last = 0;

/** Tells screen readers something once, without interrupting them. */
export function say(text: string) {
  const id = ++last;
  said.push({ id, text });
  // Long enough to be noticed, and then it's out of the way.
  setTimeout(() => { said.splice(said.findIndex((s) => s.id === id), 1); }, 5000);
}

/**
 * For a message on the page: says it when it appears. Give it whatever the words depend on, and it also says the new ones when that changes.
 * Without that, later changes stay silent.
 */
export const aloud: Action<HTMLElement, unknown> = (message) => {
  const words = () => message.textContent.trim();
  let heard = words();
  say(heard);
  return {
    update() {
      // The words themselves only change after this.
      void tick().then(() => {
        if (words() === heard) return;
        heard = words();
        say(heard);
      });
    },
  };
};
