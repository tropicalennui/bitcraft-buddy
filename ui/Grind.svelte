<script lang="ts">
  import { tick, untrack } from 'svelte';
  import type { AppState, GoalNow, Need, Snapshot, StepNow } from '../src/shared/model.ts';
  import { timeLeft, type Prefs } from '../src/shared/inventory.ts';
  import { isFiltered, narrow, tidy, type Filter } from '../src/shared/filter.ts';
  import { addGoal } from './api.ts';
  import FilterBox from './Filter.svelte';
  import Icon from './Icon.svelte';
  import Needs from './Needs.svelte';
  import { amount, finding, growing, keyOf, making, planting, rarity, readying, tier } from './items.ts';
  import { aloud, say } from './say.svelte.ts';
  import Ways from './Ways.svelte';

  let { grind, snapshot, goals, now, toTodo, prefs = $bindable(), filter = $bindable() }: { grind: AppState['grind']; snapshot: Snapshot | null; goals: GoalNow[]; now: number; toTodo: () => void; prefs: Prefs; filter: Filter } = $props();
  /** The groups, for the filter. */
  const WORDS = { gather: 'Gather', collect: 'Collect', make: 'Make', wait: 'Wait' };
  const all = $derived(typeof grind === 'string' ? [] : grind);
  const steps = $derived(narrow(all, filter));
  const finished = $derived(!all.length || goals.some((g) => g.finished && keyOf(g) === filter.goal));
  // What was picked can run out, such as when the last wait ends. Not while loading, because nothing is there yet.
  $effect(() => {
    if (typeof grind === 'string') return;
    const kept = tidy(filter, grind, goals);
    if (JSON.stringify(kept) !== JSON.stringify(filter)) filter = kept;
  });
  // Only when you change the filter, because the steps themselves change while you play.
  $effect(() => { if (isFiltered(filter)) untrack(() => { if (steps.length) say(`Showing ${steps.length} of ${all.length} steps`); }); });
  const stages = $derived([...new Set(steps.map((s) => s.stage))]);
  const idOf = (s: StepNow) => [s.stage, s.kind, s.item.type, s.item.id, s.from, s.recipe, s.patches?.planted, s.patches && s.uses[0]?.name].join('|');
  let choosing = $state('');
  let page: HTMLElement;
  function choose(s: StepNow, recipe: number) {
    const key = `${s.item.type}:${s.item.id}`;
    choosing = '';
    prefs.recipes = { ...prefs.recipes, [key]: recipe };
    // The row is replaced once the new steps arrive, so the keyboard's place is put back after that.
    setTimeout(() => page?.querySelector<HTMLElement>(`[data-swap="${key}"]`)?.focus());
  }
  /** Goes back to the button that opened it, if that's where you are. */
  function shut() {
    const button = page.querySelector<HTMLElement>('[data-swap][aria-expanded=true]');
    if (button?.closest('li')?.nextElementSibling?.contains(document.activeElement)) button.focus();
    choosing = '';
  }
  const planned = ({ add }: Need) => goals.some((g) => !g.finished && g.type === add?.type && g.id === add.id);
  let problem = $state('');
  async function want(need: Need) {
    const { what, add } = need;
    // Taken away first, so the same message is heard again.
    problem = '';
    await tick();
    try {
      await addGoal(add!, 1, true);
      if (planned(need)) say(`${what} added to To Do`);
      else problem = 'Your To Do list is full.';
    } catch {
      problem = "That didn't work. Try again.";
    }
    // The new steps can replace the row, which would lose the keyboard's place.
    setTimeout(() => { if (document.activeElement === document.body) page?.querySelector<HTMLElement>(`[data-tool="${what}"]`)?.focus(); });
  }
  function more(s: StepNow): string {
    if (s.done !== null) return `already started at ${s.from}, ${Math.floor(s.done * 100)}% done`;
    if (s.patches && s.kind === 'make') return planting(s.patches, s);
    if (s.kind === 'wait') return [growing(s) ?? `in ${s.from}`, s.queued ? 'queued' : s.until !== null && timeLeft(s.until - now)].filter(Boolean).join(', ');
    if (s.first) return readying(s.first);
    if (s.found) return finding(s.found, s.quantity);
    if (s.patches) return growing(s) ?? '';
    return s.from ? `from ${s.from}` : making(s);
  }
</script>

<svelte:window onkeydown={(e: KeyboardEvent) => { if (e.key === 'Escape') shut(); }} />

<section id="grind" bind:this={page}>
  <div class="head">
    <h1>Grind</h1>
    {#if all.length}<FilterBox steps={all} {goals} words={WORDS} bind:filter />{/if}
  </div>
  {#if problem}<p use:aloud={problem}>{problem}</p>{/if}
  {#if !goals.length}
    <p use:aloud>Your To Do list is empty.</p>
    <button class="btn" onclick={toTodo}>Go to To Do</button>
  {:else if grind === 'loading'}
    <p use:aloud>Loading</p>
  {:else if grind === 'failed'}
    <p use:aloud>The recipes couldn't be downloaded. Trying again soon.</p>
  {:else if !steps.length && finished}
    <p id="alldone" use:aloud><span class="done"><Icon name="tick" /></span>No grind left</p>
  {:else if !steps.length}
    <p use:aloud>No matches.</p>
  {/if}
  {#each stages as stage (stage)}
    <h2 class="stage">Stage {stage}</h2>
    <ul>
      {#each steps.filter((s) => s.stage === stage) as s (idOf(s))}
        <li class="step">
          <span class="chip {s.kind}" class:locked={s.needs.length > 0}><Icon name={s.kind} />{s.word}</span>
          <span class="tier">{tier(s.item)}</span>
          <span>
            <b>{s.item.name}</b>
            {#if rarity(s.item)}<span class="soft">{rarity(s.item)}</span>{/if}
            <span class="many">{s.about ? 'about ' : ''}×{amount(s.quantity)}</span>
            <Needs needs={s.needs} add={want} {planned} />
            <span class="soft" class:using={s.uses.length > 0 || s.first}>{more(s)}</span>
          </span>
          {#if s.choice}
            {@const open = choosing === idOf(s)}
            <button class="swap" data-swap="{s.item.type}:{s.item.id}" aria-expanded={open} aria-label="Choose a recipe for {s.item.name}" title="Choose a recipe" onclick={() => { choosing = open ? '' : idOf(s); }}><Icon name="swap" /></button>
          {/if}
        </li>
        {#if s.choice && choosing === idOf(s)}<li><Ways item={s.item} now={s.recipe} hide={prefs.hide} {snapshot} choose={(id: number) => choose(s, id)} /></li>{/if}
      {/each}
    </ul>
  {/each}
</section>
