<script lang="ts">
  import { tick } from 'svelte';
  import { forget, saveBackup } from './api.ts';
  import Icon from './Icon.svelte';

  let asking = $state(false);
  let message = $state('');
  let start = $state<HTMLButtonElement>(), no = $state<HTMLButtonElement>();

  async function ask() {
    asking = true;
    await tick();
    no?.focus();
  }
  async function cancel() {
    asking = false;
    message = '';
    await tick();
    start?.focus();
  }
  function save() {
    message = '';
    try {
      saveBackup();
    } catch {
      message = "That didn't work. Try again.";
    }
  }
</script>

{#if asking}
  <div class="set" role="group" aria-labelledby="forgetting"><span id="forgetting">Forget you? This removes your To Do list and settings from this browser.</span><span>
    <button class="plain" bind:this={no} onclick={cancel}>Cancel</button>
    <button class="plain" onclick={save}>Save to a file</button>
    <button class="plain" onclick={forget}>Forget me</button>
  </span></div>
  <div role="status">{#if message}<p>{message}</p>{/if}</div>
{:else}
  <div class="out"><button id="forget" bind:this={start} onclick={ask}><Icon name="leave" />Forget me</button></div>
{/if}
