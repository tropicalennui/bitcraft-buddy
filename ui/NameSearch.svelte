<script lang="ts" generics="T extends { id: string | number; name: string }">
  /**
   * A box that suggests names in a drop-down as you type. `wait` is how long to pause before searching, for names that come from the relay.
   * `more` adds a last row that finds more, such as in other regions.
   */
  let { find, about, keyOf = (x) => String(x.id), label = '', id = undefined, wait = 0, least = 1, none = 'No matches', more = null, picked,
    typed = $bindable(''), found = $bindable([]), chosen = $bindable(null), message = $bindable('') }: {
    find: (name: string) => Promise<T[]> | T[]; about: (x: T) => string; keyOf?: (x: T) => string; label?: string; id?: string;
    wait?: number; least?: number; none?: string; more?: { label: string; show: () => void } | null; picked: (x: T) => void;
    typed?: string; found?: T[]; chosen?: T | null; message?: string;
  } = $props();
  const uid = $props.id();
  let open = $state(false);
  let at = $state(0);
  let combo: HTMLDivElement, box: HTMLInputElement;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let search = 0;

  const rows = $derived(found.length + (more ? 1 : 0));
  /** The rest of the highlighted name, shown in grey. */
  const hint = $derived.by(() => {
    const name = open ? found[at]?.name ?? '' : '';
    return typed && name.toLowerCase().startsWith(typed.toLowerCase()) ? name.slice(typed.length) : '';
  });

  function look() {
    clearTimeout(timer);
    const mine = ++search, name = typed.trim();
    chosen = null;
    message = '';
    // What still matches stays up while waiting for the answer.
    found = name.length < least ? [] : found.filter((x) => x.name.toLowerCase().includes(name.toLowerCase()));
    at = 0;
    if (!found.length) open = false;
    if (name.length < least) return;
    if (wait) timer = setTimeout(() => void ask(name, mine), wait);
    else void ask(name, mine);
  }
  async function ask(name: string, mine: number) {
    try {
      const answer = await find(name);
      if (mine !== search) return;
      found = answer;
      at = 0;
      open = true;
    } catch {
      if (mine !== search) return;
      found = [];
      open = false;
      message = "Can't search right now. Try again in a moment.";
    }
  }
  function stop() {
    clearTimeout(timer);
    search++;
  }
  function choose(item: T) {
    stop();
    chosen = item;
    typed = item.name;
    open = false;
    picked(item);
  }
  /** Fills in the rest of the highlighted name. */
  function complete() {
    const item = found[at];
    if (!item) return;
    stop();
    chosen = item;
    typed = item.name;
    found = found.filter((i) => i.name.toLowerCase().includes(typed.toLowerCase()));
    at = found.indexOf(item);
  }
  /** Moves on to the first of the new ones. */
  function showMore() {
    at = found.length;
    more?.show();
  }
  function keys(e: KeyboardEvent) {
    if (!open) return;
    const item = found[at];
    if (e.key === 'Escape') { e.stopPropagation(); open = false; }
    else if (e.key === 'ArrowRight' && hint && box.selectionStart === typed.length) { e.preventDefault(); complete(); }
    else if (e.key === 'Enter' && (item || more)) {
      e.preventDefault();
      if (item) choose(item);
      else showMore();
    }
    else if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && rows) {
      e.preventDefault();
      chosen = null;
      at = Math.max(0, Math.min(rows - 1, at + (e.key === 'ArrowDown' ? 1 : -1)));
      document.getElementById(`${uid}-${at}`)?.scrollIntoView({ block: 'nearest' });
    }
  }
  export function clear() {
    stop();
    typed = '';
    found = [];
    chosen = null;
    open = false;
  }
  // The page can update before an answer arrives, and then this may already be gone.
  export const focus = () => box?.focus();
</script>

<svelte:window onclick={(e: MouseEvent) => { if (open && !e.composedPath().includes(combo)) open = false; }} />

<div class="combo" bind:this={combo}>
  <input {id} bind:this={box} bind:value={typed} oninput={look} onkeydown={keys} autocomplete="off" spellcheck="false" maxlength="100"
    placeholder={label || undefined} aria-label={label || undefined}
    role="combobox" aria-expanded={open} aria-controls="{uid}-hits" aria-autocomplete="both" aria-activedescendant={open && rows ? `${uid}-${at}` : undefined}>
  {#if hint}<div class="ghost" aria-hidden="true"><i>{typed}</i>{hint}</div>{/if}
  <div class="hits" id="{uid}-hits" role="listbox" aria-label="Matching names" hidden={!open}>
    {#each found as item, i (keyOf(item))}
      <!-- svelte-ignore a11y_click_events_have_key_events (the search box handles the keys) -->
      <div role="option" id="{uid}-{i}" tabindex="-1" aria-selected={i === at} onclick={() => choose(item)}><span>{item.name}</span><span>{about(item)}</span></div>
    {:else}<p>{none}</p>{/each}
    {#if more}
      <!-- svelte-ignore a11y_click_events_have_key_events (the search box handles the keys) -->
      <div role="option" id="{uid}-{found.length}" tabindex="-1" aria-selected={at === found.length} class="more" onclick={showMore}>{more.label}</div>
    {/if}
  </div>
</div>
