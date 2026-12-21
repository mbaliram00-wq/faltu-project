/** Foreground-only automatic read triggers. Never queues or replays writes. */
export function createForegroundReadGate(initialActive: boolean, refresh: () => void) {
  let active = initialActive;
  let stopped = false;
  return {
    signal(): void {
      if (!stopped && active) refresh();
    },
    setActive(next: boolean): void {
      if (stopped) return;
      const resumed = next && !active;
      active = next;
      if (resumed) refresh();
    },
    stop(): void {
      stopped = true;
    },
  };
}
