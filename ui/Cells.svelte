<script lang="ts">
  import type { Stack } from '../src/shared/model.ts';

  let { items, plain = false }: { items: Stack[]; plain?: boolean } = $props();
</script>

<ul class="cells">
  {#each items as i, n (n)}<li><div><span>{i.name}</span>{#if !plain}<b>{i.quantity.toLocaleString('en-AU')}</b>{/if}</div></li>{/each}
</ul>
