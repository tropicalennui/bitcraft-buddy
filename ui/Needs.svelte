<script lang="ts">
  import Icon from './Icon.svelte';
  let { needs }: { needs: string[] } = $props();
</script>

{#each needs as need (need)}<span class="needs"><Icon name="lock" />Needs {need}</span>{/each}
