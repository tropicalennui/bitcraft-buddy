<script lang="ts">
  import { CYCLES, nextOrder, ORDER_NAMES, type Cycle, type Order } from '../src/shared/inventory.ts';
  import Icon from './Icon.svelte';

  let { name, now, open, toggle, change }: { name: string; now: Order; open: boolean; toggle: () => void; change: (o: Order) => void } = $props();
  const cycles: [Cycle, string][] = [['name', 'Name'], ['amount', 'Amount']];
  const isOn = (c: Cycle) => (CYCLES[c] as readonly Order[]).includes(now);
</script>

<div class="sorts">
  {#if open}
    {#each cycles as [c, title] (c)}
      {@const say = isOn(c) ? ORDER_NAMES[now] : 'off'}
      <button class:on={isOn(c)} onclick={() => change(nextOrder(c, now))} aria-label="Sort {name} by {c}: {say}" title="{title}: {say}">
        <Icon name={isOn(c) && now !== 'none' ? now : CYCLES[c][0]} />
      </button>
    {/each}
  {/if}
  <button class:has={now !== 'none'} onclick={toggle} aria-expanded={open} aria-label="Sort {name}" title="Sort"><Icon name="filter" /></button>
</div>
