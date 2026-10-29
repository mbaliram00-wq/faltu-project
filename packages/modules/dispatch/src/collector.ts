/**
 * Peak-window batch collector (DELIVERY_MATCHING.md): during peak hours,
 * pending dispatch jobs buffer for a fixed window (500ms) and flush together
 * through the Hungarian batch solver — optimal riders↔orders instead of
 * per-order greedy. Outside peak, jobs solve immediately (no added latency).
 *
 * Pure component — peak predicate, solver and assignment application are
 * injected; the dispatch service wires surge + solveBatchAssignment.
 */
import type { RiderScore } from './matching.js';

export interface BatchJob {
  orderId: string;
  /** Ranked candidates, best-first (the batch solver's cost rows). */
  candidates: RiderScore[];
}

export interface BatchCollectorDeps {
  /** Peak gate — false → jobs solve immediately. */
  isPeak: () => Promise<boolean> | boolean;
  /** Apply a solved batch (assign riders to orders). */
  solve: (jobs: BatchJob[]) => Promise<void> | void;
  /** Doc: 500ms collection window. */
  windowMs?: number;
  now?: () => number;
  /** Called when a timer-triggered flush fails; prevents unhandled rejections. */
  onError?: (error: unknown) => void;
}

export interface BatchStatus {
  peak: boolean;
  pending: number;
  windowMs: number;
  lastFlushAt: string | null;
  lastFlushCount: number;
}

export interface BatchCollector {
  enqueue(job: BatchJob): Promise<void>;
  flush(): Promise<{ assigned: number }>;
  status(): Promise<BatchStatus>;
  /** Ops knob: force/clear peak regardless of the predicate. */
  setPeakOverride(peak: boolean | null): void;
}

export function createBatchCollector(deps: BatchCollectorDeps): BatchCollector {
  const windowMs = deps.windowMs ?? 500;
  const now = deps.now ?? Date.now;
  let peakOverride: boolean | null = null;
  let pending: BatchJob[] = [];
  let timer: ReturnType<typeof setTimeout> | null = null;
  let lastFlushAt: string | null = null;
  let lastFlushCount = 0;

  async function isPeak(): Promise<boolean> {
    if (peakOverride !== null) return peakOverride;
    return Boolean(await deps.isPeak());
  }

  function reportFlushError(error: unknown): void {
    if (deps.onError) {
      deps.onError(error);
      return;
    }
    console.error('[dispatch-batch] asynchronous flush failed', error);
  }

  function scheduleFlush(): void {
    if (timer) return;
    timer = setTimeout(() => {
      timer = null;
      void flush().catch(reportFlushError);
    }, windowMs);
  }

  async function flush(): Promise<{ assigned: number }> {
    if (timer) {
      clearTimeout(timer);
      timer = null;
    }
    const batch = pending;
    pending = [];
    if (batch.length === 0) {
      lastFlushAt = new Date(now()).toISOString();
      lastFlushCount = 0;
      return { assigned: 0 };
    }
    await deps.solve(batch);
    lastFlushAt = new Date(now()).toISOString();
    lastFlushCount = batch.length;
    return { assigned: batch.length };
  }

  return {
    async enqueue(job) {
      if (!(await isPeak())) {
        await deps.solve([job]);
        return;
      }
      pending.push(job);
      scheduleFlush();
    },
    flush,
    async status() {
      return {
        peak: await isPeak(),
        pending: pending.length,
        windowMs,
        lastFlushAt,
        lastFlushCount,
      };
    },
    setPeakOverride(peak) {
      peakOverride = peak;
      if (peak === false && pending.length > 0) {
        void flush().catch(reportFlushError);
      }
    },
  };
}
