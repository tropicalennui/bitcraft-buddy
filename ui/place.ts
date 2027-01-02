/** The closest one before, or the first when there isn't one. */
export const closest = <T>(all: T[], before: Set<T>): T | undefined => all.findLast((x) => before.has(x)) ?? all[0];

/** Where the keyboard goes when what it was on is gone: to the `same` button or box somewhere else, to the `closest` one, or only `beside` that. */
export function whereTo({ keys, typing, same }: { keys: boolean; typing: boolean; same: boolean }): 'nowhere' | 'same' | 'closest' | 'beside' {
  // Someone using a mouse isn't looking for it, and the page shouldn't move under them.
  if (!keys) return 'nowhere';
  if (same) return 'same';
  // The next letter or space would press a button, or go into another box.
  return typing ? 'beside' : 'closest';
}

const controls = (inside: Element) => [...inside.querySelectorAll<HTMLElement>('button:not(:disabled), input:not(:disabled)')].filter((x) => x.checkVisibility());
const nameOf = (x: Element) => x.getAttribute('aria-label') ?? x.textContent.trim();
const isText = (x: Element) => x instanceof HTMLInputElement && x.type !== 'checkbox';

/** Puts the keyboard on something that isn't a button or box, until it moves on. */
function rest(on: HTMLElement) {
  if (on.hasAttribute('tabindex')) return;
  on.tabIndex = -1;
  on.addEventListener('blur', () => { on.removeAttribute('tabindex'); }, { once: true });
}

/**
 * Browsers forget where the keyboard is when that button or box goes away, or moves, and start again from the top.
 * This puts it back. Returns the function that stops it.
 */
export function keepPlace(page: HTMLElement): () => void {
  let place: { at: HTMLElement; inside: Element[]; before: Set<HTMLElement>; clicked: boolean } | null = null;
  /** Whether the keyboard was used last, and not a mouse or finger. */
  let keys = true;
  const nowhere = () => !document.activeElement || document.activeElement === document.body;
  const press = () => { keys = true; }, point = () => { keys = false; };

  function arrive({ target }: FocusEvent) {
    if (!(target instanceof HTMLElement)) return;
    const inside: Element[] = [];
    for (let x = target.parentElement; x; x = x.parentElement) inside.push(x);
    const before = controls(page).filter((x) => x.compareDocumentPosition(target) & Node.DOCUMENT_POSITION_FOLLOWING);
    place = { at: target, inside, before: new Set(before), clicked: !keys };
  }
  /** Leaving on purpose, such as by clicking on nothing, isn't losing your place. Checked later, because a row that moves is also left for a moment. */
  function leave({ target }: FocusEvent) {
    setTimeout(() => { if (place?.at === target && place.at.isConnected && nowhere() && document.hasFocus()) place = null; });
  }
  /** The best thing left to be on. `main` itself is for when nothing else is. */
  function nextTo({ at, inside, before }: NonNullable<typeof place>, main: HTMLElement): HTMLElement | null {
    const name = nameOf(at), same = name ? closest(controls(main).filter((x) => x.tagName === at.tagName && nameOf(x) === name), before) : undefined;
    const to = whereTo({ keys, typing: isText(at), same: !!same });
    if (to === 'nowhere') return null;
    if (to === 'same') return same!;
    const around = [...inside.filter((x) => main.contains(x)), main].map(controls).find((all) => all.length) ?? [], near = closest(around, before);
    if (to === 'closest' && near) return near;
    const beside = near?.parentElement ?? main;
    rest(beside);
    return beside;
  }
  function put(changes: MutationRecord[]) {
    if (!place || !nowhere()) return;
    const old = place, { at, clicked } = old, options = { preventScroll: clicked };
    if (at.isConnected) {
      if (changes.some((c) => [...c.removedNodes].some((n) => n.contains(at)))) at.focus(options);
      return;
    }
    place = null;
    const main = page.querySelector('main');
    if (main) nextTo(old, main)?.focus(options);
  }

  const watch = new MutationObserver(put);
  watch.observe(page, { childList: true, subtree: true });
  page.addEventListener('focusin', arrive);
  page.addEventListener('focusout', leave);
  window.addEventListener('keydown', press, true);
  window.addEventListener('pointerdown', point, true);
  return () => {
    watch.disconnect();
    page.removeEventListener('focusin', arrive);
    page.removeEventListener('focusout', leave);
    window.removeEventListener('keydown', press, true);
    window.removeEventListener('pointerdown', point, true);
  };
}
