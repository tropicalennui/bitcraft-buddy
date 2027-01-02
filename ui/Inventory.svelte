<script lang="ts">
  import type { Group, Place, Snapshot } from '../src/shared/model.ts';
  import { findItems, GROUPS, placeLabel, sorted, tracked, type Order, type Prefs } from '../src/shared/inventory.ts';
  import Cells from './Cells.svelte';
  import Icon from './Icon.svelte';
  import { aloud } from './say.svelte.ts';
  import Sorter from './Sorter.svelte';

  let { snapshot, prefs = $bindable() }: { snapshot: Snapshot; prefs: Prefs } = $props();
  let query = $state('');
  let sorting = $state<string | null>(null);

  // Empty places never show, and what's on you can't be switched off.
  const places = $derived(tracked(snapshot, prefs));
  const filled = $derived(places.filter((p) => p.items.length));
  const groups = $derived((Object.keys(GROUPS) as Group[]).filter((g) => filled.some((p) => p.group === g)));
  const shown = $derived(groups.filter((g) => g === 'you' || !prefs.off.includes(g)));
  const mixed = $derived(Object.keys(prefs.own).length > 0);
  const hits = $derived(query.trim() ? sorted(findItems(places, query), prefs.sort) : null);

  const orderOf = (p: Place): Order => prefs.own[p.id] ?? prefs.sort;
  const label = (p: Place) => placeLabel(p, places);
  function sortAll(o: Order) { prefs.sort = o; prefs.own = {}; }
  function sortOne(p: Place, o: Order) {
    const { [p.id]: _, ...rest } = prefs.own;
    prefs.own = o === prefs.sort ? rest : { ...rest, [p.id]: o };
  }
  const flip = (g: Group) => { prefs.off = prefs.off.includes(g) ? prefs.off.filter((x) => x !== g) : [...prefs.off, g]; };
  const open = (id: string) => { sorting = sorting === id ? null : id; };
  const amount = (n: number) => n.toLocaleString('en-AU');
</script>

<svelte:window onclick={(e: MouseEvent) => { if (sorting && e.target instanceof Element && e.target.isConnected && !e.target.closest('.sorts')) sorting = null; }}
  onkeydown={(e: KeyboardEvent) => { if (e.key === 'Escape') sorting = null; }} />

<div id="inv">
  <section>
    <h1>My Inventory</h1>
    <div class="tools">
      <input type="search" bind:value={query} placeholder="Find an item" aria-label="Find an item">
      <Sorter name="everything" now={mixed ? 'none' : prefs.sort} open={sorting === 'all'} toggle={() => open('all')} change={sortAll} />
      {#if shown.length < groups.length}<button class="plain" onclick={() => { prefs.off = []; }}>Show all</button>{/if}
    </div>
    {#if hits}
      {#each hits as h (`${h.type}:${h.id}`)}
        <div class="hit">
          <div class="row"><h3>{h.name}</h3><b>{amount(h.quantity)} in total</b></div>
          <ul>{#each h.at as { place, quantity } (place.id)}<li><b>{amount(quantity)}</b> {label(place)}</li>{/each}</ul>
        </div>
      {:else}<p use:aloud>No matches.</p>{/each}
    {:else}
      {#each shown as g (g)}
        <h2 class="stage {g}"><Icon name={g} />{GROUPS[g]}</h2>
        {#each filled.filter((p) => p.group === g) as p (p.id)}
          <div class="place {g}">
            <div class="ptop"><h3>{label(p)}</h3><Sorter name={label(p)} now={orderOf(p)} open={sorting === p.id} toggle={() => open(p.id)} change={(o: Order) => sortOne(p, o)} /></div>
            <Cells items={sorted(p.items, orderOf(p))} />
          </div>
        {/each}
      {:else}<p use:aloud>Your pockets and storage are empty.</p>{/each}
    {/if}
  </section>
  <aside aria-label="Show or hide">
    {#each groups.filter((g) => g !== 'you') as g (g)}
      <button class={g} onclick={() => flip(g)} aria-pressed={shown.includes(g)} aria-label={GROUPS[g]} title="{shown.includes(g) ? 'Hide' : 'Show'} {GROUPS[g].toLowerCase()}"><Icon name={g} /></button>
    {/each}
  </aside>
</div>
