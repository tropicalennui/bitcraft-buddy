<script lang="ts">
  import type { GoalNow, Item } from '../src/shared/model.ts';
  import { MOST_WANTED } from '../src/planner/goals.ts';
  import { addGoal, findItems } from './api.ts';
  import { about, keyOf } from './items.ts';
  import NameSearch from './NameSearch.svelte';

  let { big = false, changed }: { big?: boolean; changed: (goals: GoalNow[]) => void } = $props();
  let typed = $state('');
  let found = $state<Item[]>([]);
  let chosen = $state<Item | null>(null);
  let quantity = $state<number | null>(1);
  let message = $state('');
  let box: { clear(): void; focus(): void } | null, amount: HTMLInputElement;

  function picked() {
    amount.focus();
    // Setting the number again puts the cursor after it. Number boxes have no other way.
    const now = amount.value;
    amount.value = '';
    amount.value = now;
  }
  async function submit(e: SubmitEvent) {
    e.preventDefault();
    const name = typed.trim().toLowerCase();
    const item = chosen ?? found.find((i) => i.name.toLowerCase() === name);
    if (!item) { message = 'No item with that name.'; box?.focus(); return; }
    const many = Math.min(MOST_WANTED, Math.max(1, Math.floor(quantity ?? 1)));
    try {
      const goals = await addGoal(item, many);
      box?.clear();
      quantity = 1;
      box?.focus();
      changed(goals);
    } catch {
      message = "That didn't work. Try again.";
    }
  }
</script>

<form class="add" class:big onsubmit={submit} novalidate>
  <NameSearch {about} {keyOf} bind:this={box} id={big ? 'want' : undefined} label={big ? '' : 'Add something to make'} find={findItems} {picked} bind:typed bind:found bind:chosen bind:message />
  <input type="number" bind:this={amount} bind:value={quantity} min="1" max={MOST_WANTED} aria-label="How many">
  <button class="go">Add</button>
  <p role="status">{message}</p>
</form>
