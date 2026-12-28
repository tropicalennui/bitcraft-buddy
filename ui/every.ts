/** Runs now and then again after each pause, slower after a failure. Returns the function that stops it. */
export function every<T>(load: () => Promise<T>, done: (fresh: T | null) => void, pause = 15_000): () => void {
  let on = true;
  let timer: ReturnType<typeof setTimeout>;
  const run = async () => {
    const fresh = await load().catch(() => null);
    if (!on) return;
    done(fresh);
    timer = setTimeout(run, fresh === null ? pause * 4 : pause);
  };
  run();
  return () => { on = false; clearTimeout(timer); };
}
