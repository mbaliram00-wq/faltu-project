/** Coalesce background refreshes without delaying explicit operator actions. */
export function createRefreshQueue(run: () => Promise<void>, onError: (error: unknown) => void) {
  let running = false;
  let pending = false;
  async function drain(): Promise<void> {
    if (running) return;
    running = true;
    try {
      while (pending) {
        pending = false;
        try { await run(); } catch (error) { onError(error); }
      }
    } finally {
      running = false;
    }
  }
  return {
    request(): Promise<void> {
      pending = true;
      return drain();
    },
    clear(): void { pending = false; },
  };
}
