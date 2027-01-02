<script lang="ts">
  import type { Item, Snapshot, Way } from '../src/shared/model.ts';
  import { canMake } from '../src/shared/inventory.ts';
  import { waysToMake } from './api.ts';
  import Icon from './Icon.svelte';
  import Needs from './Needs.svelte';
  import { amount } from './items.ts';
  import { aloud } from './say.svelte.ts';

  let { item, now, hide, snapshot, choose }: { item: Pick<Item, 'type' | 'id' | 'name'>; now: number | null; hide: boolean; snapshot: Snapshot | null; choose: (recipe: number) => void } = $props();
  // What you own changes with each refresh.
  const all = $derived.by(() => { void snapshot; return waysToMake(item); });
  // The one in use always shows, so it never looks like nothing is chosen.
  const ways = $derived(hide ? all.filter((w) => canMake(w.needs) || w.id === now) : all);
  const hidden = $derived(all.length - ways.length);
  /** Twice as many as fit without scrolling. */
  const MANY = 11;
  let typed = $state('');
  const shown = $derived.by(() => {
    const words = typed.toLowerCase().split(/\s+/).filter(Boolean);
    return ways.filter((w) => { const text = [...w.uses.map((u) => u.name), w.also].join(' ').toLowerCase(); return words.every((word) => text.includes(word)); });
  });
  const detail = (w: Way) => [
    `Makes ${w.about ? 'about ' : ''}${amount(w.makes)}`,
    w.uses.every((u) => u.have !== null) && `You have ${w.uses.map((u) => `${amount(u.have!)} ${u.name}`).join(', ')}`,
    w.also,
  ].filter(Boolean).join('. ');
</script>

<div class="choose" role="group" aria-label="Recipes for {item.name}">
  {#if ways.length > MANY}<input type="search" bind:value={typed} maxlength="60" autocomplete="off" placeholder="Find an ingredient" aria-label="Find an ingredient">{/if}
  <div class="ways">
    {#each shown as w (w.id)}
      <button aria-pressed={w.id === now} onclick={() => choose(w.id)}>
        <span class="mark" class:on={w.id === now}>{#if w.id === now}<Icon name="tick" />{/if}</span>
        <span class="what">
          <span><b>{w.uses.map((u) => `${u.name} ×${amount(u.quantity)}`).join(', ')}</b><span class="detail">{detail(w)}</span></span>
          <Needs needs={w.needs} />
        </span>
      </button>
    {:else}<p use:aloud>No matches</p>{/each}
  </div>
  {#if hidden}<p class="hid">{hidden} hidden, because you can't make {hidden === 1 ? 'it' : 'them'}</p>{/if}
</div>
