<script lang="ts">
  import { pictures, type IconName } from './icons.ts';

  let { name }: { name: IconName } = $props();
</script>

<!-- eslint-disable-next-line svelte/no-at-html-tags -- only the fixed pictures in icons.ts, never text from outside -->
<svg viewBox="0 0 24 24" aria-hidden="true">{@html pictures[name]}</svg>
