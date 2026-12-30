<script lang="ts">
  import type { Action } from 'svelte/action';
  import type { GoalNow, StepNow } from '../src/shared/model.ts';
  import { choices, isFiltered, noFilter, type Filter, type Kind } from '../src/shared/filter.ts';
  import Icon from './Icon.svelte';
  import { skillIcon } from './icons.ts';
  import { keyOf, rarity } from './items.ts';

  let { steps, goals, words, filter = $bindable() }: { steps: StepNow[]; goals: GoalNow[]; words: Record<Kind, string>; filter: Filter } = $props();
  let open = $state(false);
  let box: HTMLElement, button: HTMLElement;
  const there = $derived(choices(steps, filter));
  const wants = $derived(goals.filter((g) => !g.finished || keyOf(g) === filter.goal));
  const picked = $derived(goals.find((g) => keyOf(g) === filter.goal));
  const called = (g: GoalNow) => [g.name, rarity(g) && `(${rarity(g)})`].filter(Boolean).join(' ');
  const flip = <T,>(all: T[], one: T): T[] => (all.includes(one) ? all.filter((x) => x !== one) : [...all, one]);

  /** The button that was pressed is gone afterwards, so the keyboard goes back to the filter. */
  function drop(change: Partial<Filter>) {
    filter = { ...filter, ...change };
    button.focus();
  }
  /** Switches a row to icons only when the words don't fit on one line. */
  const fit: Action<HTMLElement, unknown> = (row) => {
    const measure = () => {
      row.classList.remove('mini');
      row.classList.toggle('mini', row.scrollWidth > row.clientWidth);
    };
    const watch = new ResizeObserver(measure);
    watch.observe(row);
    return { update: measure, destroy: () => watch.disconnect() };
  };
</script>

<svelte:window
  onclick={(e: MouseEvent) => { if (!e.composedPath().includes(box)) open = false; }}
  onkeydown={(e: KeyboardEvent) => { if (e.key === 'Escape' && open) { open = false; button.focus(); } }} />

<!-- Closes when the keyboard moves on, so it never covers where you are. -->
<div class="filter" bind:this={box} onfocusout={(e) => { if (e.relatedTarget instanceof Node && !box.contains(e.relatedTarget)) open = false; }}>
  <button class="swap" bind:this={button} aria-expanded={open} aria-label="Filter" title="Filter" onclick={() => { open = !open; }}><Icon name="filter" /></button>
  {#if open}
    <div class="pop">
      {#if wants.length > 1}
        <div class="frow">
          <b>To Do</b>
          <div class="filters names" role="group" aria-label="Filter by To Do item">
            {#each wants as g (keyOf(g))}
              <button aria-pressed={filter.goal === keyOf(g)} onclick={() => { filter = { ...filter, goal: filter.goal === keyOf(g) ? null : keyOf(g) }; }}>{called(g)}</button>
            {/each}
          </div>
        </div>
      {/if}
      <div class="frow">
        <b>Action</b>
        <div class="filters" role="group" aria-label="Filter by action" use:fit={there}>
          {#each there.kinds as k (k)}
            <button class={k} aria-pressed={filter.kinds.includes(k)} aria-label={words[k]} title={words[k]} onclick={() => { filter = { ...filter, kinds: flip(filter.kinds, k) }; }}><Icon name={k} /><span>{words[k]}</span></button>
          {/each}
        </div>
      </div>
      {#if there.skills.length}
        <div class="frow">
          <b>Skill</b>
          <div class="filters" role="group" aria-label="Filter by skill" use:fit={there}>
            {#each there.skills as s (s)}
              <button aria-pressed={filter.skills.includes(s)} aria-label={s} title={s} onclick={() => { filter = { ...filter, skills: flip(filter.skills, s) }; }}><Icon name={skillIcon(s)} /><span>{s}</span></button>
            {/each}
          </div>
        </div>
      {/if}
    </div>
  {/if}
</div>
{#if picked}{@render off(called(picked), '', () => drop({ goal: null }))}{/if}
{#each filter.kinds as k (k)}{@render off(words[k], k, () => drop({ kinds: flip(filter.kinds, k) }))}{/each}
{#each filter.skills as s (s)}{@render off(s, '', () => drop({ skills: flip(filter.skills, s) }))}{/each}
{#if isFiltered(filter) && Number(!!filter.goal) + filter.kinds.length + filter.skills.length > 1}
  <button class="clear" onclick={() => drop(noFilter())}>Clear</button>
{/if}

{#snippet off(name: string, colour: string, remove: () => void)}
  <button class="picked {colour}" aria-label="Stop filtering by {name}" title="Stop filtering by {name}" onclick={remove}><span>{name}</span><Icon name="shut" /></button>
{/snippet}
