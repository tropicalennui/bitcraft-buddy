<script lang="ts">
  import type { Claim } from '../src/shared/model.ts';
  import { byRegion, MOST_CLAIMS, setRegion, type Prefs } from '../src/shared/inventory.ts';
  import { findClaims, MOST_SHOWN } from './api.ts';
  import Icon from './Icon.svelte';
  import NameSearch from './NameSearch.svelte';

  /** `home` is the region you're in, or null when it isn't known. */
  let { gone, home, prefs = $bindable() }: { gone: string[]; home: number | null; prefs: Prefs } = $props();
  let typed = $state('');
  let found = $state<Claim[]>([]);
  let message = $state('');
  let everywhere = $state(false);
  let far = $state.raw<Claim[]>([]);
  let box: { clear(): void; focus(): void };

  // The relay always sends every region, so looking in the others doesn't ask it again.
  const others = $derived(far.filter((c) => c.name.toLowerCase().includes(typed.trim().toLowerCase())));
  const more = $derived(others.length && !everywhere ? { label: `Show other regions (${others.length})`, show } : null);

  async function find(name: string) {
    const all = byRegion(await findClaims(name), prefs.regions.length ? prefs.regions : home === null ? [] : [home]);
    if (name === typed.trim()) far = all.far;
    return [...all.near.slice(0, MOST_SHOWN), ...(everywhere ? all.far.slice(0, MOST_SHOWN) : [])];
  }
  function show() {
    everywhere = true;
    found = [...found, ...others.slice(0, MOST_SHOWN)];
    box.focus();
  }
  const added = (c: Claim) => prefs.claims.some((x) => x.id === c.id);
  function add(c: Claim) {
    box.clear();
    box.focus();
    if (added(c)) return;
    if (prefs.claims.length >= MOST_CLAIMS) { message = `You can have ${MOST_CLAIMS} claims at most. Remove one first.`; return; }
    prefs.claims = [...prefs.claims, { ...c }];
    // Adding a claim means you want to see it, so its region is tracked too.
    if (c.region !== null && prefs.regions.length) prefs.regions = setRegion(prefs.regions, c.region, true);
  }
  function remove(c: Claim) {
    prefs.claims = prefs.claims.filter((x) => x.id !== c.id);
    box.focus();
  }
  const where = (c: Claim) => (c.region === null ? '' : `Region ${c.region}`);
  const about = (c: Claim) => [where(c), added(c) ? 'added' : ''].filter(Boolean).join(', ');
</script>

<div class="panel" id="claims">
  <h2>Claims</h2>
  <NameSearch bind:this={box} label="Find a claim to add" {find} {about} wait={350} least={2} none={more ? `No matches in your region${prefs.regions.length > 1 ? 's' : ''}` : 'No matches'} {more} picked={add} bind:typed bind:found bind:message />
  <p role="status">{message}</p>
  {#each prefs.claims as c (c.id)}
    <div class="set">
      <span>{c.name} <span class="soft">{gone.includes(c.id) ? 'No longer exists' : where(c)}</span></span>
      <span class="acts"><button aria-label="Remove {c.name}" title="Remove this claim" onclick={() => remove(c)}><Icon name="shut" /></button></span>
    </div>
  {/each}
</div>
