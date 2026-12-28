<script lang="ts">
  import type { GoalNow, Item } from '../src/shared/model.ts';
  import { MOST_WANTED } from '../src/planner/goals.ts';
  import { addGoal, findItems } from './api.ts';
  import { about } from './items.ts';

  let { big = false, changed }: { big?: boolean; changed: (goals: GoalNow[]) => void } = $props();
  const uid = $props.id();
  let typed = $state('');
  let found = $state<Item[]>([]);
  let chosen = $state<Item | null>(null);
  let open = $state(false);
  let at = $state(0);
  let quantity = $state<number | null>(1);
  let message = $state('');
  let combo: HTMLDivElement, box: HTMLInputElement | null, amount: HTMLInputElement;
  let search = 0;

  async function look() {
    const mine = ++search;
    chosen = null;
    message = '';
    if (!typed.trim()) { found = []; open = false; return; }
    try {
      const items = await findItems(typed);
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
    amount.focus();
    // Setting the number again puts the cursor after it. Number boxes have no other way.
    const now = amount.value;
    amount.value = '';
    amount.value = now;
  }
  function keys(e: KeyboardEvent) {
    if (!open) return;
    if (e.key === 'Escape') { e.stopPropagation(); open = false; }
    else if (e.key === 'Enter' && found[at]) { e.preventDefault(); choose(found[at]); }
    else if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && found.length) {
      e.preventDefault();
      at = Math.max(0, Math.min(found.length - 1, at + (e.key === 'ArrowDown' ? 1 : -1)));
      document.getElementById(`${uid}-${at}`)?.scrollIntoView({ block: 'nearest' });
    }
  }
  async function submit(e: SubmitEvent) {
    e.preventDefault();
    const name = typed.trim().toLowerCase();
    const item = chosen ?? found.find((i) => i.name.toLowerCase() === name);
    if (!item) { message = 'No item with that name.'; box?.focus(); return; }
    const many = Math.min(MOST_WANTED, Math.max(1, Math.floor(quantity ?? 1)));
    try {
      const goals = await addGoal(item, many);
      search++;
      typed = '';
      found = [];
      chosen = null;
      open = false;
      quantity = 1;
      // The page can update before this answer arrives, and then this form may already be gone.
      box?.focus();
      changed(goals);
    } catch {
      message = "That didn't work. Try again.";
    }
  }
</script>

<svelte:window onclick={(e) => { if (open && e.target instanceof Node && !combo.contains(e.target)) open = false; }} />

<form class="add" class:big onsubmit={submit} novalidate>
  <div class="combo" bind:this={combo}>
    <input id={big ? 'want' : undefined} bind:this={box} bind:value={typed} oninput={look} onkeydown={keys} autocomplete="off" spellcheck="false" maxlength="100"
      placeholder={big ? undefined : 'Add something to make'} aria-label={big ? undefined : 'Add something to make'}
      role="combobox" aria-expanded={open} aria-controls="{uid}-hits" aria-autocomplete="list" aria-activedescendant={open && found.length ? `${uid}-${at}` : undefined}>
    <div class="hits" id="{uid}-hits" role="listbox" aria-label="Matching items" hidden={!open}>
      {#each found as item, i (`${item.type}:${item.id}`)}
        <!-- svelte-ignore a11y_click_events_have_key_events (the search box handles the keys) -->
        <div role="option" id="{uid}-{i}" tabindex="-1" aria-selected={i === at} onclick={() => choose(item)}><span>{item.name}</span><span>{about(item)}</span></div>
      {:else}<p>No matches</p>{/each}
    </div>
  </div>
  <input type="number" bind:this={amount} bind:value={quantity} min="1" max={MOST_WANTED} aria-label="How many">
  <button class="go">Add</button>
  <p role="status">{message}</p>
</form>
