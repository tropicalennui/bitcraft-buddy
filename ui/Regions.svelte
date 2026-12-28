<script lang="ts">
  import type { Place } from '../src/shared/model.ts';
  import { GROUPS, regionsOf, setRegion } from '../src/shared/inventory.ts';

  let { places, chosen, change }: { places: Place[]; chosen: number[]; change: (regions: number[]) => void } = $props();
  const all = $derived(regionsOf(places));
  // None chosen yet means all of them.
  const on = $derived(chosen.length ? chosen : all.map((r) => r.region));
</script>

{#each all as { region, has } (region)}
  <label class="set">
    <span>Region {region} <span class="soft">{has.map((g) => GROUPS[g]).join(', ')}</span></span>
    <input type="checkbox" checked={on.includes(region)} onchange={(e) => {
      const next = setRegion(on, region, e.currentTarget.checked);
      e.currentTarget.checked = next.includes(region);
      change(next);
    }}>
  </label>
{/each}
