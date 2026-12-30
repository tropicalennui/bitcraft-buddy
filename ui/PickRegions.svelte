<script lang="ts">
  import type { Snapshot } from '../src/shared/model.ts';
  import Regions from './Regions.svelte';

  let { snapshot, done }: { snapshot: Snapshot; done: (regions: number[]) => void } = $props();
  let picked = $state<number[]>([]);
  // The region you're in starts ticked.
  const home = $derived(snapshot.player.region);
  const chosen = $derived(picked.length ? picked : home === null ? [] : [home]);
</script>

<main id="hello">
  <div>
    <h1>And where do you keep your treasures?</h1>
    <div class="pick"><Regions places={snapshot.places} {chosen} change={(r: number[]) => { picked = r; }} /></div>
    <button class="btn" onclick={() => done($state.snapshot(chosen))}>Done</button>
  </div>
</main>
