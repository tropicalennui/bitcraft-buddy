<script lang="ts">
  import { tick } from 'svelte';
  import { BadBackup, MOST_BYTES, readBackup, type Backup } from '../src/store/backup.ts';
  import { restore, saveBackup } from './api.ts';

  let found = $state.raw<Backup | null>(null);
  let message = $state('');
  let picker: HTMLInputElement, start: HTMLButtonElement, no = $state<HTMLButtonElement>();

  function save() {
    message = '';
    try {
      saveBackup();
    } catch {
      message = "That didn't work. Try again.";
    }
  }
  async function pick() {
    const file = picker.files?.[0];
    found = null;
    message = '';
    if (!file) return;
    try {
      if (file.size > MOST_BYTES) throw new BadBackup('That file is too big to be a backup.');
      found = readBackup(await file.text());
      await tick();
      no?.focus();
    } catch (e) {
      message = e instanceof BadBackup ? e.message : "That file can't be read.";
    }
    // So choosing the same file again still counts as a choice.
    picker.value = '';
  }
  function replace() {
    try {
      restore(found!);
    } catch {
      found = null;
      message = "There isn't enough room to save that. Nothing has changed.";
    }
  }
  function cancel() {
    found = null;
    start.focus();
  }
</script>

<div class="panel">
  <h2>Backup</h2>
  <div class="set"><span>To Do list and settings</span><span>
    <button class="plain" onclick={save}>Save to a file</button>
    <button class="plain" bind:this={start} onclick={() => picker.click()}>Import</button>
  </span></div>
  <input type="file" accept=".json,application/json" hidden bind:this={picker} onchange={pick} aria-label="Backup file">
  {#if found}
    <div class="set" role="group" aria-labelledby="replacing"><span id="replacing">Replace your To Do list and settings with the ones in this file? Its list has {found.goals.length} {found.goals.length === 1 ? 'item' : 'items'}.</span><span>
      <button class="plain" bind:this={no} onclick={cancel}>Cancel</button>
      <button class="plain" onclick={replace}>Replace</button>
    </span></div>
  {/if}
  <div role="status">{#if message}<p>{message}</p>{/if}</div>
</div>
