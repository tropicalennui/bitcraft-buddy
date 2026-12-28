<script lang="ts">
  import type { Claim } from '../src/shared/model.ts';
  import { MOST_CLAIMS, setRegion, type Prefs } from '../src/shared/inventory.ts';
  import { findClaims } from './api.ts';

  let { gone, prefs = $bindable() }: { gone: string[]; prefs: Prefs } = $props();
  let typed = $state('');
  let hits = $state<Claim[]>([]);
  let message = $state('');
  let box: HTMLInputElement;
  let search = 0;

  async function look(e: SubmitEvent) {
    e.preventDefault();
    const name = typed.trim(), mine = ++search;
    hits = [];
    message = name.length < 2 ? 'Type at least two letters.' : '';
    if (message) return;
    try {
      const found = await findClaims(name);
      if (mine !== search) return;
      hits = found;
      message = found.length ? '' : 'No claim with that name.';
    } catch {
      if (mine === search) message = "Can't search right now. Try again in a moment.";
    }
  }
  const added = (c: Claim) => prefs.claims.some((x) => x.id === c.id);
  function add(c: Claim) {
    prefs.claims = [...prefs.claims, c];
    // Adding a claim means you want to see it, so its region is tracked too.
    if (c.region !== null && prefs.regions.length) prefs.regions = setRegion(prefs.regions, c.region, true);
  }
  function remove(c: Claim) {
    prefs.claims = prefs.claims.filter((x) => x.id !== c.id);
    box.focus();
  }
  const where = (c: Claim) => (c.region === null ? '' : `Region ${c.region}`);
</script>

<div class="panel">
  <h2>Claims</h2>
  {#each prefs.claims as c (c.id)}
    <div class="set"><span>{c.name} <span class="soft">{gone.includes(c.id) ? 'No longer exists' : where(c)}</span></span><button class="plain" aria-label="Remove {c.name}" onclick={() => remove(c)}>Remove</button></div>
  {/each}
  <form class="tools" onsubmit={look}>
    <input type="search" bind:this={box} bind:value={typed} maxlength="60" placeholder="Find a claim to add" aria-label="Find a claim to add">
    <button class="plain">Search</button>
  </form>
  <div role="status">
    {#each hits as c (c.id)}
      <div class="set"><span>{c.name} <span class="soft">{where(c)}</span></span>
        {#if added(c)}<span>Added</span>{:else}<button class="plain" aria-label="Add {c.name}" disabled={prefs.claims.length >= MOST_CLAIMS} onclick={() => add(c)}>Add</button>{/if}
      </div>
    {/each}
    {#if message}<p>{message}</p>{/if}
  </div>
</div>
