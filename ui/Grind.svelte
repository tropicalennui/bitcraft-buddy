<script lang="ts">
  import type { AppState, StepNow } from '../src/shared/model.ts';
  import { timeLeft } from '../src/shared/inventory.ts';
  import Icon from './Icon.svelte';
  import { amount, rarity, tier } from './items.ts';

  let { grind, empty, now, toTodo }: { grind: AppState['grind']; empty: boolean; now: number; toTodo: () => void } = $props();
  const WORDS = { gather: 'Gather', collect: 'Collect', make: 'Make', wait: 'Wait' };
  const steps = $derived(typeof grind === 'string' ? [] : grind);
  const stages = $derived([...new Set(steps.map((s) => s.stage))]);
  const idOf = (s: StepNow) => [s.kind, s.item.type, s.item.id, s.from].join('|');
  function more(s: StepNow): string {
    if (s.done !== null) return `already started at ${s.from}, ${Math.floor(s.done * 100)}% done`;
    if (s.kind === 'wait') return [`in ${s.from}`, s.queued ? 'queued' : s.until !== null && timeLeft(s.until - now)].filter(Boolean).join(', ');
    if (s.from) return `from ${s.from}`;
    const uses = s.uses.map((u) => `${u.name} ×${amount(u.quantity)}`).join(', ');
    return s.station ? `at ${/^[aeiou]/i.test(s.station) ? 'an' : 'a'} ${s.station}, using ${uses}` : uses;
  }
</script>

<section id="grind">
  <h1>Grind</h1>
  {#if empty}
    <p>Your To Do list is empty.</p>
    <button class="btn" onclick={toTodo}>Go to To Do</button>
  {:else if grind === 'loading'}
    <p>Loading</p>
  {:else if grind === 'failed'}
    <p>The recipes couldn't be downloaded. Trying again soon.</p>
  {:else if !steps.length}
    <p id="alldone"><span class="done"><Icon name="tick" /></span>No grind left</p>
  {/if}
  {#each stages as stage (stage)}
    <h2 class="stage">Stage {stage}</h2>
    <ul>
      {#each steps.filter((s) => s.stage === stage) as s (idOf(s))}
        <li class="step">
          <span class="chip {s.kind}" class:locked={s.needs !== null}><Icon name={s.kind} />{WORDS[s.kind]}</span>
          <span>{s.trains}</span>
          <span class="tier">{tier(s.item)}</span>
          <span>
            <b>{s.item.name}</b>
            {#if rarity(s.item)}<span class="soft">{rarity(s.item)}</span>{/if}
            {s.about ? 'about ' : ''}×{amount(s.quantity)}
            {#if s.needs !== null}<span class="needs"><Icon name="lock" />Needs {s.skill} {s.needs}</span>{/if}
            <span class="soft">{more(s)}</span>
          </span>
        </li>
      {/each}
    </ul>
  {/each}
</section>
