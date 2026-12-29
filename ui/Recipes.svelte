<script lang="ts">
  import { tick } from 'svelte';
  import type { AppState, Chosen, Item, Snapshot } from '../src/shared/model.ts';
  import type { Prefs } from '../src/shared/inventory.ts';
  import { chosenRecipes, findChoices } from './api.ts';
  import Icon from './Icon.svelte';
  import Needs from './Needs.svelte';
  import { about, keyOf as idOf, rarity } from './items.ts';
  import NameSearch from './NameSearch.svelte';
  import Ways from './Ways.svelte';

  let { grind, snapshot, prefs = $bindable() }: { grind: AppState['grind']; snapshot: Snapshot | null; prefs: Prefs } = $props();
  const called = (i: Item) => [i.name, rarity(i)].filter(Boolean).join(', ');
  let setting = $state<Item | null>(null);
  let message = $state('');
  // Touch screens can't show what a button does, so this says it for a moment.
  let said = $state('');
  let clock: ReturnType<typeof setTimeout>;
  const does = $derived(`${prefs.hide ? 'Show' : 'Hide'} recipes I can't make`);
  function look() {
    prefs.hide = !prefs.hide;
    said = `Recipes you can't make are ${prefs.hide ? 'hidden' : 'shown'}`;
    clearTimeout(clock);
    clock = setTimeout(() => { said = ''; }, 5000);
  }
  let panel: HTMLElement;
  let box = $state<{ clear(): void; focus(): void }>();
  const saved = $derived.by(() => { void grind; return chosenRecipes(prefs.recipes); });
  const rows = $derived<(Omit<Chosen, 'recipe'> & { recipe: number | null })[]>(
    setting && !saved.some((s) => idOf(s.item) === idOf(setting!)) ? [{ item: setting, recipe: null, uses: [], needs: [] }, ...saved] : saved);

  let none = $state('No matches');
  async function find(name: string) {
    const some = await findChoices(name);
    none = prefs.hide && !some.length && (await findChoices(name, true)).length ? 'No matches. Some are hidden.' : 'No matches';
    return some;
  }
  async function picked(item: Item) {
    setting = item;
    box?.clear();
    await tick();
    panel.querySelector<HTMLElement>('.choose input, .choose button')?.focus();
  }
  async function choose(item: Item, recipe: number) {
    prefs.recipes = { ...prefs.recipes, [idOf(item)]: recipe };
    setting = null;
    await tick();
    panel.querySelector<HTMLElement>(`[data-swap="${idOf(item)}"]`)?.focus();
  }
  function forget(item: Item) {
    const { [idOf(item)]: _, ...rest } = prefs.recipes;
    prefs.recipes = rest;
    setting = null;
    box?.focus();
  }
</script>

<div class="panel" id="recipes" bind:this={panel}>
  <div class="top"><h2>Recipe Defaults</h2><span class="said" role="status">{said}</span><button class="eye" aria-label={does} title={does} onclick={look}><Icon name={prefs.hide ? 'hidden' : 'shown'} /></button></div>
  {#if grind === 'loading'}
    <p>Loading</p>
  {:else if grind === 'failed'}
    <p>The recipes couldn't be downloaded. Trying again soon.</p>
  {:else}
    <NameSearch {none} {about} keyOf={idOf} bind:this={box} label="Find an item" {find} {picked} bind:message />
    <p role="status">{message}</p>
    {#each rows as { item, recipe, uses, needs } (idOf(item))}
      {@const open = setting !== null && idOf(setting) === idOf(item)}
      <div class="set">
        <span><b>{item.name}</b>{#if rarity(item)} <span class="soft">{rarity(item)}</span>{/if}<Needs {needs} />{#if uses.length}<span class="detail">{uses.join(' + ')}</span>{/if}</span>
        <span class="acts">
          <button class="swap" data-swap={idOf(item)} aria-expanded={open} aria-label="Choose a recipe for {called(item)}" title="Choose a recipe" onclick={() => { setting = open ? null : item; }}><Icon name="swap" /></button>
          {#if recipe !== null}<button aria-label="Forget the choice for {called(item)}" title="Forget this choice" onclick={() => forget(item)}><Icon name="shut" /></button>{/if}
        </span>
      </div>
      {#if open}<Ways {item} now={recipe} hide={prefs.hide} {snapshot} choose={(id) => choose(item, id)} />{/if}
    {/each}
  {/if}
</div>
