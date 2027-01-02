<script lang="ts">
  import { tick } from 'svelte';
  import type { GoalNow } from '../src/shared/model.ts';
  import { MOST_WANTED } from '../src/planner/goals.ts';
  import { changeGoal, moveGoal, removeGoal } from './api.ts';
  import AddGoal from './AddGoal.svelte';
  import Icon from './Icon.svelte';
  import { amount, called, rarity, tier } from './items.ts';
  import { say } from './say.svelte.ts';

  let { goals, changed }: { goals: GoalNow[]; changed: (goals: GoalNow[]) => void } = $props();
  let page: HTMLElement;
  let message = $state('');
  const idOf = (g: GoalNow) => `${g.type}:${g.id}`;
  // A finished one counts as all there, even after you've used the items.
  const reached = (g: GoalNow) => (g.finished ? g.quantity : g.have);
  const find = (selector: string) => page.querySelector<HTMLElement>(selector);

  async function go(change: () => GoalNow[]) {
    message = '';
    try {
      changed(change());
      await tick();
      return true;
    } catch {
      message = "That didn't work. Try again.";
      return false;
    }
  }
  // Rows move or disappear, so the keyboard's place is put back by hand.
  async function first(now: GoalNow[]) {
    changed(now);
    await tick();
    find('.combo input')?.focus();
  }
  async function move(g: GoalNow, way: 'up' | 'down') {
    if (!(await go(() => moveGoal(g, way)))) return;
    const row = `[data-goal="${idOf(g)}"]`;
    // Never land on Remove instead, where another press would delete it.
    (find(`${row} .${way}:not(:disabled)`) ?? find(row))?.focus();
  }
  async function remove(g: GoalNow, i: number) {
    if (!(await go(() => removeGoal(g)))) return;
    say(`${called(g)} removed from To Do`);
    (page.querySelectorAll<HTMLElement>('.shut')[Math.min(i, goals.length - 1)] ?? find('.combo input'))?.focus();
  }
  function resize(g: GoalNow, box: HTMLInputElement) {
    const quantity = Math.min(MOST_WANTED, Math.max(1, Math.floor(box.valueAsNumber) || 1));
    box.value = String(quantity);
    if (quantity !== g.quantity) void go(() => changeGoal(g, quantity));
  }
</script>

<section id="todo" bind:this={page}>
  <h1>To Do</h1>
  {#if !goals.length}
    <div id="first"><label for="want">What do you want to make?</label><AddGoal big changed={first} /></div>
  {:else}
    <AddGoal {changed} />
    <ul>
      {#each goals as g, i (idOf(g))}
        <li class="want" data-goal={idOf(g)} tabindex="-1">
          <h3>{#if g.finished}<span class="done" role="img" aria-label="Finished"><Icon name="tick" /></span>{/if}{g.name}<span class="tier">{tier(g)}</span>{#if rarity(g)}<span class="soft">{rarity(g)}</span>{/if}</h3>
          {#if g.extra}<span class="surplus">Makes {g.extra.about ? 'about ' : ''}{amount(g.extra.quantity)} extra</span>{/if}
          <label class="count">{#if reached(g) !== null}{amount(reached(g)!)} of{/if} <input type="number" min="1" max={MOST_WANTED} value={g.quantity} onchange={(e) => resize(g, e.currentTarget)} aria-label="How many {called(g)}"></label>
          <div class="acts">
            <button class="up" disabled={i === 0} onclick={() => move(g, 'up')} aria-label="Move {called(g)} up" title="Move up"><Icon name="up" /></button>
            <button class="down" disabled={i === goals.length - 1} onclick={() => move(g, 'down')} aria-label="Move {called(g)} down" title="Move down"><Icon name="down" /></button>
            <button class="shut" onclick={() => remove(g, i)} aria-label="Remove {called(g)}" title="Remove"><Icon name="shut" /></button>
          </div>
        </li>
      {/each}
    </ul>
  {/if}
  <p role="status">{message}</p>
</section>
