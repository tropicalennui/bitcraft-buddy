<script lang="ts">
  import type { AppState, Gear, Location, Player, Snapshot, Stack } from '../src/shared/model.ts';
  import { regionsOf, TEXT_SIZE, type Prefs } from '../src/shared/inventory.ts';
  import { version } from '../package.json';
  import Backup from './Backup.svelte';
  import Claims from './Claims.svelte';
  import Counts from './Counts.svelte';
  import Forget from './Forget.svelte';
  import Icon from './Icon.svelte';
  import Profile from './Profile.svelte';
  import Recipes from './Recipes.svelte';
  import Regions from './Regions.svelte';

  let { player, snapshot, grind, gear, professions, now, place = $bindable(), prefs = $bindable() }: {
    player: Player; snapshot: Snapshot | null; grind: AppState['grind']; gear: Gear[] | null; professions: Stack[]; now: number; place: Location | null; prefs: Prefs;
  } = $props();
  let open = $state(false);
  const size = (by: number) => { prefs.textSize = Math.min(TEXT_SIZE.max, Math.max(TEXT_SIZE.min, prefs.textSize + by)); };
</script>

<section id="settings">
  <h1>Settings</h1>
  <div class="panel">
    <div class="row">
      <h2><button class="fold" aria-expanded={open} aria-controls="more" onclick={() => { open = !open; }}><Icon name="fold" />{player.name}</button></h2>
      {#if player.online !== null}<span class="status" class:online={player.online}>{player.online ? 'Online' : 'Offline'}</span>{/if}
    </div>
    <div id="more" hidden={!open}>
      {#if open}
        <Profile {snapshot} {gear} {professions} {now} bind:place />
        <Forget />
      {/if}
    </div>
  </div>
  {#if snapshot && regionsOf(snapshot.places).length > 1}
    <div class="panel"><h2>Regions to track</h2><Regions places={snapshot.places} home={snapshot.player.region} chosen={prefs.regions} change={(r: number[]) => { prefs.regions = r; }} /></div>
  {/if}
  <Claims gone={snapshot?.gone ?? []} home={snapshot?.player.region ?? player.region} bind:prefs />
  <Recipes {grind} {snapshot} bind:prefs />
  {#if snapshot}<Counts {snapshot} bind:prefs />{/if}
  <div class="panel">
    <h2>Display</h2>
    <!-- Switching one off properly would lose the keyboard's place. -->
    <div class="set"><span>Text size</span><span>
      <button class="plain" onclick={() => size(-1)} aria-disabled={prefs.textSize <= TEXT_SIZE.min} aria-label="A−, smaller text">A−</button>
      <button class="plain" onclick={() => size(1)} aria-disabled={prefs.textSize >= TEXT_SIZE.max} aria-label="A+, bigger text">A+</button>
    </span></div>
  </div>
  <Backup />
  <p id="version" class="soft">Version {version}<br>A fan project, not made or approved by Clockwork Labs</p>
</section>
