<script lang="ts">
  import type { Gear, Location, Snapshot, Stack } from '../src/shared/model.ts';
  import { ago } from '../src/shared/inventory.ts';
  import { loadLocation } from './api.ts';
  import Cells from './Cells.svelte';
  import { every } from './every.ts';
  import Icon from './Icon.svelte';
  import { aloud } from './say.svelte.ts';

  let { snapshot, gear, professions, now, place = $bindable() }: { snapshot: Snapshot | null; gear: Gear[] | null; professions: Stack[]; now: number; place: Location | null } = $props();
  let failed = $state(false);
  let picked = $state<number | null>(null);

  const worn = $derived(gear ? Math.max(0, gear.findIndex((g) => g.wearing)) : 0);
  const at = $derived(picked !== null && gear && picked < gear.length ? picked : worn);
  const items = $derived(gear?.[at]?.items ?? []);

  // Runs only while the profile is open, because asking makes the relay keep track of where you are.
  $effect(() => every(loadLocation, (fresh) => {
    failed = !fresh;
    if (fresh) place = fresh;
  }));
</script>

<div class="part">
  <h3>Location</h3>
  {#if place}
    <dl>
      <div><dt>Region</dt><dd>{place.regionName ? `${place.regionName} (${place.region})` : place.region}</dd></div>
      {#if place.claim}<div><dt>Town or claim</dt><dd>{place.claim}</dd></div>{/if}
      {#if place.north !== null}<div><dt>Coordinates</dt><dd>N {place.north}, E {place.east}</dd></div>{/if}
      {#if place.movedAt !== null}<div><dt>Last moved</dt><dd>{ago(now - place.movedAt)}</dd></div>{/if}
    </dl>
    {#if failed}<p use:aloud>Can't refresh this right now.</p>{/if}
  {:else}<p use:aloud={failed} class="hold">{failed ? "Can't reach this right now." : 'Fetching.'}</p>{/if}
</div>
{#if snapshot?.wallet.length}<div class="part"><h3>Wallet</h3><Cells items={snapshot.wallet} /></div>{/if}
{#if gear}
  <div class="part">
    <div class="pre">
      <h3>Equipment presets</h3>
      <div id="presets" role="group" aria-label="Equipment presets">
        {#each gear.keys() as i (i)}
          <button aria-pressed={i === at} aria-label="Preset {i + 1}{i === worn ? ', wearing' : ''}" title={i === worn ? 'Wearing' : undefined} onclick={() => { picked = i; }}>{i + 1}{#if i === worn}<Icon name="tick" />{/if}</button>
        {/each}
      </div>
    </div>
    {#if items.length}<Cells {items} plain />{:else}<p use:aloud>Nothing in this one.</p>{/if}
  </div>
{/if}
{#if professions.length}<div class="part"><h3>Professions</h3><Cells items={professions} plain /></div>{/if}
{#if snapshot?.toolbelt?.length}<div class="part"><h3>Toolbelt</h3><Cells items={snapshot.toolbelt} plain /></div>{/if}
