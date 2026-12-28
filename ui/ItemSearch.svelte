<script lang="ts">
  import type { Item } from '../src/shared/model.ts';
  import { about } from './items.ts';

  let { find, label = '', id = undefined, picked, typed = $bindable(''), found = $bindable([]), chosen = $bindable(null), message = $bindable('') }: {
    find: (name: string) => Promise<Item[]>; label?: string; id?: string; picked: (item: Item) => void;
    typed?: string; found?: Item[]; chosen?: Item | null; message?: string;
  } = $props();
  const uid = $props.id();
  let open = $state(false);
  let at = $state(0);
  let combo: HTMLDivElement, box: HTMLInputElement;
  let search = 0;

  /** The rest of the highlighted name, shown in grey. */
  const hint = $derived.by(() => {
    const name = open ? found[at]?.name ?? '' : '';
    return typed && name.toLowerCase().startsWith(typed.toLowerCase()) ? name.slice(typed.length) : '';
  });

  async function look() {
    const mine = ++search;
    chosen = null;
    message = '';
    if (!typed.trim()) { found = []; open = false; return; }
    try {
      const items = await find(typed);
      if (mine !== search) return;
      found = items;
      at = 0;
      open = true;
    } catch {
      if (mine !== search) return;
      found = [];
      open = false;
      message = "Can't search right now. Try again in a moment.";
    }
  }
  function choose(item: Item) {
    search++;
    chosen = item;
    typed = item.name;
    open = false;
    picked(item);
  }
  function keys(e: KeyboardEvent) {
    if (!open) return;
    if (e.key === 'Escape') { e.stopPropagation(); open = false; }
    else if (e.key === 'ArrowRight' && hint && box.selectionStart === typed.length) {
      e.preventDefault();
      search++;
      const item = chosen = found[at];
      typed = item.name;
      found = found.filter((i) => i.name.toLowerCase().includes(typed.toLowerCase()));
      at = found.indexOf(item);
    } else if (e.key === 'Enter' && found[at]) { e.preventDefault(); choose(found[at]); }
    else if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && found.length) {
      e.preventDefault();
      chosen = null;
      at = Math.max(0, Math.min(found.length - 1, at + (e.key === 'ArrowDown' ? 1 : -1)));
      document.getElementById(`${uid}-${at}`)?.scrollIntoView({ block: 'nearest' });
    }
  }
  export function clear() {
    search++;
    typed = '';
    found = [];
    chosen = null;
    open = false;
  }
  // The page can update before an answer arrives, and then this may already be gone.
  export const focus = () => box?.focus();
</script>

<svelte:window onclick={(e) => { if (open && e.target instanceof Node && !combo.contains(e.target)) open = false; }} />

<div class="combo" bind:this={combo}>
  <input {id} bind:this={box} bind:value={typed} oninput={look} onkeydown={keys} autocomplete="off" spellcheck="false" maxlength="100"
    placeholder={label || undefined} aria-label={label || undefined}
    role="combobox" aria-expanded={open} aria-controls="{uid}-hits" aria-autocomplete="both" aria-activedescendant={open && found.length ? `${uid}-${at}` : undefined}>
  {#if hint}<div class="ghost" aria-hidden="true"><i>{typed}</i>{hint}</div>{/if}
  <div class="hits" id="{uid}-hits" role="listbox" aria-label="Matching items" hidden={!open}>
    {#each found as item, i (`${item.type}:${item.id}`)}
      <!-- svelte-ignore a11y_click_events_have_key_events (the search box handles the keys) -->
      <div role="option" id="{uid}-{i}" tabindex="-1" aria-selected={i === at} onclick={() => choose(item)}><span>{item.name}</span><span>{about(item)}</span></div>
    {:else}<p>No matches</p>{/each}
  </div>
</div>
