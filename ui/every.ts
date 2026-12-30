/** Runs now and then again after each pause, slower after a failure. Returns the function that stops it. */
export function every<T>(load: () => Promise<T>, done: (fresh: T | null) => void, pause = 15_000): () => void {
  let on = true;
  let timer: ReturnType<typeof setTimeout>;
  const run = async () => {
    const fresh = await load().catch(() => null);
    if (!on) return;
    try {
      done(fresh);
    } catch (e) {
      console.warn(`Could not show the answer: ${e instanceof Error ? e.message : String(e)}`);
    }
    timer = setTimeout(() => void run(), fresh === null ? pause * 4 : pause);
  };
  void run();
  return () => { on = false; clearTimeout(timer); };
}
