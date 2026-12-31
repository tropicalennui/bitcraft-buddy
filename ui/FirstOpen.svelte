<script lang="ts">
  import type { Player } from '../src/shared/model.ts';
  import { ago } from '../src/shared/inventory.ts';
  import { choosePlayer, findPlayers } from './api.ts';
  import Icon from './Icon.svelte';
  import { isPrivate } from './private.ts';

  let typed = $state('');
  let found = $state<Player[]>([]);
  let at = $state(-1);
  let message = $state('');
  let box: HTMLInputElement;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let search = 0;

  const hint = $derived.by(() => {
    const name = found.length === 1 ? found[0]?.name ?? '' : '';
    return typed && name.length > typed.length && name.toLowerCase().startsWith(typed.toLowerCase()) ? name.slice(typed.length) : '';
  });
  const about = (p: Player) => [
    p.region === null ? '' : `Region ${p.region}`,
    p.online ? 'online now' : p.lastActive ? `last online ${ago(Date.now() - p.lastActive)}` : '',
  ].filter(Boolean).join(', ');

  // Waits for a pause in typing, so the relay gets one search and not one per letter.
  function changed() {
    clearTimeout(timer);
    const mine = ++search, name = typed.trim();
    message = '';
    const still = found.filter((p) => p.name.toLowerCase().startsWith(name.toLowerCase()));
    found = name.length < 2 ? [] : still;
    at = -1;
    if (name.length < 2) return;
    timer = setTimeout(() => void ask(name, mine), 350);
  }
  async function ask(name: string, mine: number) {
    try {
      const players = await findPlayers(name);
      if (mine !== search) return;
      found = players;
      at = players.length === 1 ? 0 : -1;
      message = players.length ? '' : 'Nobody by that name.';
    } catch {
      if (mine === search) message = "Can't search right now. Try again in a moment.";
    }
  }
  function choose(p: Player) {
    try {
      choosePlayer(p);
    } catch {
      message = "That didn't work. Try again.";
    }
  }
  function keys(e: KeyboardEvent) {
    const n = found.length, [first] = found, player = found[at];
    if (!first) return;
    if (e.key === 'ArrowRight' && hint && box.selectionStart === typed.length) {
      e.preventDefault();
      typed = first.name;
      at = 0;
    } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      at = e.key === 'ArrowDown' ? (at + 1) % n : (at < 1 ? n : at) - 1;
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (player) choose(player);
      else at = 0;
    } else if (e.key === 'Escape') found = [];
  }
  let hidden = $state(false);
  $effect(() => { box.focus(); void isPrivate().then((yes) => { hidden = yes; }); });
</script>

<main id="hello">
  <div>
    <h1><label for="who">And who might you be, tiny crafter?</label></h1>
    <div class="combo">
      <input id="who" bind:this={box} bind:value={typed} oninput={changed} onkeydown={keys} autocomplete="off" spellcheck="false" maxlength="40"
        role="combobox" aria-expanded={found.length > 0} aria-controls="found" aria-autocomplete="both" aria-activedescendant={at < 0 ? undefined : `player-${at}`}>
      {#if hint}<div class="ghost" aria-hidden="true"><i>{typed}</i>{hint}</div>{/if}
      <div id="found" class:open={found.length > 0} role="listbox" aria-label="Matching players">
        {#each found as p, i (p.id)}
          <!-- svelte-ignore a11y_click_events_have_key_events (the search box handles the keys) -->
          <div role="option" id="player-{i}" tabindex="-1" aria-selected={i === at} onclick={() => choose(p)}><b>{p.name}</b><span>{about(p)}</span></div>
        {/each}
      </div>
    </div>
    <p role="status">{message}</p>
    <div role="status">{#if hidden}<p class="warn"><Icon name="warn" />This is a private window, so your To Do list and settings will be lost when you close it.</p>{/if}</div>
  </div>
</main>
