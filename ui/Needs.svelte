<script lang="ts">
  import type { Need } from '../src/shared/model.ts';
  import Icon from './Icon.svelte';

  /** With `add`, a tool you don't have is a button that puts it on To Do. `planned` says whether it's there already. */
  let { needs, add, planned = () => false }: { needs: Need[]; add?: (need: Need) => void; planned?: (need: Need) => boolean } = $props();
</script>

{#each needs as need (need.what)}
  {#if add && need.add}
    {@const there = planned(need)}
    <!-- It stays a button afterwards, so the keyboard keeps its place. -->
    <button class="needs" data-tool={need.what} aria-disabled={there} aria-label={there ? undefined : `Needs ${need.what}. Add it to To Do`} title={there ? undefined : `Add ${need.what} to To Do`} onclick={() => { if (!there) add(need); }}>
      <Icon name="lock" />{there ? `${need.what} is on To Do` : `Needs ${need.what}`}{#if !there}<Icon name="plus" />{/if}
    </button>
  {:else}<span class="needs"><Icon name="lock" />Needs {need.what}{need.at ? `, in ${need.at}` : ''}</span>{/if}
{/each}
