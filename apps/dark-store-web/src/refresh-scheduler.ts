export interface RefreshScheduler {
  schedule(): void;
  start(): void;
  finish(): void;
  dispose(): void;
}

/**
 * Debounces realtime refresh requests and allows only one queued follow-up
 * while a refresh is running. A refresh started manually consumes any timer
 * already queued because that request will observe the latest server state.
 */
export function createRefreshScheduler(run: () => void, delayMs = 180): RefreshScheduler {
  let timer: ReturnType<typeof setTimeout> | null = null;
  let inFlight = false;
  let queued = false;

  const schedule = (): void => {
    queued = true;
    if (inFlight) return;
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => {
      timer = null;
      if (inFlight) {
        queued = true;
        return;
      }
      queued = false;
      run();
    }, delayMs);
  };

  const start = (): void => {
    inFlight = true;
    if (timer) {
      clearTimeout(timer);
      timer = null;
      queued = false;
    }
  };

  const finish = (): void => {
    inFlight = false;
    if (!queued) return;
    queued = false;
    schedule();
  };

  const dispose = (): void => {
    if (timer) clearTimeout(timer);
    timer = null;
    queued = false;
    inFlight = false;
  };

  return { schedule, start, finish, dispose };
}
