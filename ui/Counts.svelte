<script lang="ts">
  import type { Group, Place, Snapshot } from '../src/shared/model.ts';
  import { GROUPS, placeLabel, tracked, type Prefs } from '../src/shared/inventory.ts';
  import Icon from './Icon.svelte';

  let { snapshot, prefs = $bindable() }: { snapshot: Snapshot; prefs: Prefs } = $props();
  const places = $derived(tracked(snapshot.places, prefs));
  const groups = $derived((Object.keys(GROUPS) as Group[]).map((g) => ({ g, own: places.filter((p) => p.group === g) })).filter(({ own }) => own.length));

  function count(some: Place[], on: boolean) {
    const ids = some.map((p) => p.id), rest = prefs.skip.filter((id) => !ids.includes(id));
    prefs.skip = on ? rest : [...rest, ...ids];
  }
</script>

<div class="panel">
  <h2>Inventories to count</h2>
  {#each groups as { g, own } (g)}
    {#if own.length > 1 || g === 'house' || g === 'claim'}
      <label class="set all {g}"><span><Icon name={g} />{GROUPS[g]}</span><input type="checkbox" checked={own.every((p) => !prefs.skip.includes(p.id))} onchange={(e) => count(own, e.currentTarget.checked)}></label>
    {/if}
    {#each own as p (p.id)}
      <label class="set"><span>{placeLabel(p, places)}</span><input type="checkbox" checked={!prefs.skip.includes(p.id)} onchange={(e) => count([p], e.currentTarget.checked)}></label>
    {/each}
  {/each}
</div>
