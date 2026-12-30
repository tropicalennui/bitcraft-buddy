<script lang="ts">
  import type { AppState, GoalNow, Location } from '../src/shared/model.ts';
  import { noFilter, type Filter } from '../src/shared/filter.ts';
  import { ago, regionsOf, type Prefs } from '../src/shared/inventory.ts';
  import { follow, prefs as readPrefs, savePrefs } from './api.ts';
  import FirstOpen from './FirstOpen.svelte';
  import Grind from './Grind.svelte';
  import Icon from './Icon.svelte';
  import Inventory from './Inventory.svelte';
  import PickRegions from './PickRegions.svelte';
  import Settings from './Settings.svelte';
  import Todo from './Todo.svelte';

  type Page = 'todo' | 'grind' | 'tasks' | 'inventory' | 'settings';
  const tabs: [Page, string, boolean][] = [['todo', 'To Do', false], ['grind', 'Grind', false], ['tasks', 'Tasks', true], ['inventory', 'My Inventory', false]];

  let live = $state<AppState | null>(null);
  let prefs = $state<Prefs | null>(null);
  let saved = '';
  let page = $state<Page>('todo');
  let came: Page = 'todo';
  let now = $state(Date.now());
  // Kept here so the profile opens straight away, with the last known answer.
  let place = $state<Location | null>(null);
  // Kept while you visit other pages, but never saved: next time, it could look like steps are missing.
  let filter = $state<Filter>(noFilter());

  const who = $derived(live?.player?.id ?? null);
  const stale = $derived(live?.failing ?? false);
  const age = $derived(live?.snapshot ? ago(now - live.snapshot.at) : '');

  const freshness = $derived(stale ? 'Not live' : age ? `Updated ${age}` : 'Loading');

  // Only asked when there's a choice to make: your own things in more than one region.
  const asking = $derived(prefs?.regions.length === 0 && regionsOf((live?.snapshot?.places ?? []).filter((p) => !p.claim)).length > 1);

  function go(to: Page) {
    if (to === 'settings' && page === 'settings') to = came;
    if (to !== 'settings') came = to;
    page = to;
  }
  $effect(() => follow((s) => {
    live = s;
    now = Date.now();
    // Another tab may have changed the settings. Saving this tab's older ones later would undo that.
    const text = JSON.stringify(readPrefs());
    if (prefs && text !== saved && JSON.stringify(prefs) === saved) {
      saved = text;
      prefs = JSON.parse(text) as Prefs;
    }
  }));
  $effect(() => {
    const t = setInterval(() => { now = Date.now(); }, 1000);
    return () => clearInterval(t);
  });
  // Being forgotten resets how things are shown, so read the settings again.
  $effect(() => {
    void who;
    page = came = 'todo';
    place = null;
    filter = noFilter();
    const p = readPrefs();
    saved = JSON.stringify(p);
    prefs = p;
  });
  $effect(() => {
    if (!prefs) return;
    document.documentElement.style.fontSize = `${prefs.textSize}px`;
    const text = JSON.stringify(prefs);
    if (text === saved) return;
    saved = text;
    savePrefs($state.snapshot(prefs));
  });
</script>

<svelte:head><title>{live?.dev ? 'Dev: ' : ''}Bitcraft Buddy</title></svelte:head>

{#if live && !live.player}
  {#if live.dev}<small id="dev">Dev Environment</small>{/if}
  <FirstOpen />
{:else if live?.snapshot && prefs && asking}
  <PickRegions snapshot={live.snapshot} done={(r: number[]) => { if (prefs) prefs.regions = r; }} />
{:else if live?.player && prefs}
  <header>
    <b>Bitcraft Buddy{#if live.dev} <small>Dev Environment</small>{/if}</b>
    <nav>
      {#each tabs as [id, title, later] (id)}
        <button onclick={() => go(id)} aria-current={page === id ? 'page' : undefined}>{title}{#if later} <small>Later</small>{/if}</button>
      {/each}
    </nav>
    <button id="cog" onclick={() => go('settings')} aria-current={page === 'settings' ? 'page' : undefined}><Icon name="settings" />Settings</button>
  </header>
  <div role="status">
    {#if stale && live.snapshot}<p id="banner"><b>Live data is unavailable.</b> Showing what you had {age}, so amounts may have changed.</p>{/if}
  </div>
  <main>
    {#if page === 'settings'}
      <Settings player={live.player} snapshot={live.snapshot} grind={live.grind} gear={live.gear} professions={live.professions} bind:place {now} bind:prefs />
    {:else if page === 'todo'}
      <Todo goals={live.goals} changed={(goals: GoalNow[]) => { if (live) live.goals = goals; }} />
    {:else if page === 'grind'}
      <Grind grind={live.grind} snapshot={live.snapshot} goals={live.goals} {now} toTodo={() => go('todo')} bind:prefs bind:filter />
    {:else if page !== 'inventory'}
      <section><h1>Tasks</h1><p>Coming later.</p></section>
    {:else if live.snapshot}
      <Inventory snapshot={live.snapshot} bind:prefs />
    {:else}
      <section><h1>My Inventory</h1><p>{stale ? "Can't reach the live data. Still trying." : 'Fetching your things.'}</p></section>
    {/if}
  </main>
  <!-- Out of the way, because a changing time is distracting. Pointing at it, or tabbing to it, shows the words. -->
  <button id="live" class:stale aria-label={freshness}><span>{freshness}</span><Icon name="wait" /></button>
{/if}
