import type { AppState } from './model.ts';

type Seen = Pick<AppState, 'snapshot' | 'grind' | 'started'>;
/**
 * The names of what was still being waited for in `before`, and now shows as something to collect on Grind. `opened` is when the page was.
 * What was saved before that is from an earlier visit, so it can't tell what has just finished.
 */
export function finishedWaits(before: Seen | null, now: Seen, opened: number): string[] {
  const { snapshot, grind } = now;
  if (!before?.snapshot || !snapshot || before.snapshot.at < opened || before.snapshot.player.id !== snapshot.player.id || typeof grind === 'string') return [];
  const waiting = new Set(before.started.filter((s) => s.state === 'wait').map((s) => s.id));
  const gives = new Set(now.started.filter((s) => s.state === 'ready' && waiting.has(s.id)).flatMap((s) => s.gives));
  const ready = grind.filter((s) => s.kind === 'collect' && s.word !== 'Fetch' && gives.has(`${s.item.type}:${s.item.id}`));
  return [...new Set(ready.map((s) => s.item.name))];
}
