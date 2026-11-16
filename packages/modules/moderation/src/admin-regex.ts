import { Worker } from 'node:worker_threads';
import { AppError } from '@faltu/utils/error';

export const MAX_ADMIN_REGEX_PATTERNS_PER_PASS = 128;
export const ADMIN_REGEX_WORKER_TIMEOUT_MS = 100;
export const ADMIN_REGEX_WORKER_STARTUP_TIMEOUT_MS = 1_000;
export const ADMIN_REGEX_QUEUE_WAIT_TIMEOUT_MS = 2_500;
export const MAX_ADMIN_REGEX_PATTERN_LENGTH = 256;
export const MAX_CONCURRENT_ADMIN_REGEX_WORKERS = 4;
export const MAX_QUEUED_ADMIN_REGEX_WORKERS = 8;

type PatternInput = { pattern: string };

export type AdminRegexMetricEvent =
  | 'worker_started'
  | 'worker_queued'
  | 'queue_admitted'
  | 'capacity_rejected'
  | 'queue_timeout'
  | 'pattern_limit'
  | 'execution_timeout'
  | 'worker_error'
  | 'completed'
  | 'slot_released';

export interface AdminRegexMetric {
  event: AdminRegexMetricEvent;
  activeWorkers: number;
  queuedWorkers: number;
  durationMs?: number;
  queueWaitMs?: number;
}

/** Metrics use a closed event vocabulary and contain no content, IDs or patterns. */
export type AdminRegexMetricObserver = (metric: AdminRegexMetric) => void;

export function moderationRegexCapacityError(): AppError {
  return new AppError(
    503,
    'MODERATION_CAPACITY',
    'Moderation is temporarily at capacity; retry shortly',
    { retryAfterSec: 3 },
    { 'Retry-After': '3' },
  );
}

export type AdminRegexEvaluation =
  | { status: 'ok'; matched: number[]; invalid: number[] }
  | { status: 'timeout' | 'overloaded' | 'pattern_limit' | 'worker_error' };

const WORKER_SOURCE = `
const { parentPort, workerData } = require('node:worker_threads');
parentPort.postMessage({ type: 'ready' });
setImmediate(() => {
  const matched = [];
  const invalid = [];
  for (let index = 0; index < workerData.patterns.length; index += 1) {
    try {
      const matcher = new RegExp(workerData.patterns[index], workerData.flags);
      if (workerData.text === null || matcher.test(workerData.text)) matched.push(index);
    } catch {
      invalid.push(index);
    }
  }
  parentPort.postMessage({ type: 'result', matched, invalid });
});
`;

let activeWorkers = 0;

interface QueueWaiter {
  queuedAt: number;
  timer: ReturnType<typeof setTimeout>;
  observer?: AdminRegexMetricObserver;
  resolve: (queueWaitMs: number | null) => void;
}

const workerQueue: QueueWaiter[] = [];

function notify(
  observer: AdminRegexMetricObserver | undefined,
  event: AdminRegexMetricEvent,
  extra: Pick<AdminRegexMetric, 'durationMs' | 'queueWaitMs'> = {},
): void {
  if (!observer) return;
  try {
    observer({
      event,
      activeWorkers,
      queuedWorkers: workerQueue.length,
      ...extra,
    });
  } catch {
    // Telemetry must never affect moderation decisions or worker admission.
  }
}

/**
 * Reserve one bounded worker slot. FIFO waiters are admitted directly when a
 * slot finishes; queued work is capped and expires instead of accumulating.
 */
async function acquireWorkerSlot(
  observer?: AdminRegexMetricObserver,
): Promise<number | null> {
  if (activeWorkers < MAX_CONCURRENT_ADMIN_REGEX_WORKERS && workerQueue.length === 0) {
    activeWorkers += 1;
    notify(observer, 'worker_started');
    return 0;
  }

  if (workerQueue.length >= MAX_QUEUED_ADMIN_REGEX_WORKERS) {
    notify(observer, 'capacity_rejected');
    return null;
  }

  return new Promise<number | null>((resolve) => {
    const waiter: QueueWaiter = {
      queuedAt: Date.now(),
      timer: setTimeout(() => {
        const index = workerQueue.indexOf(waiter);
        if (index < 0) return;
        workerQueue.splice(index, 1);
        notify(observer, 'queue_timeout', { queueWaitMs: Math.max(0, Date.now() - waiter.queuedAt) });
        resolve(null);
      }, ADMIN_REGEX_QUEUE_WAIT_TIMEOUT_MS),
      observer,
      resolve,
    };
    workerQueue.push(waiter);
    notify(observer, 'worker_queued');
  });
}

/**
 * Release a slot or hand it directly to the oldest waiter. The active count
 * remains reserved during a hand-off, so the process cap cannot be exceeded.
 */
function releaseWorkerSlot(observer?: AdminRegexMetricObserver): void {
  const next = workerQueue.shift();
  if (next) {
    clearTimeout(next.timer);
    const queueWaitMs = Math.max(0, Date.now() - next.queuedAt);
    notify(next.observer, 'queue_admitted', { queueWaitMs });
    // The active slot is transferred to this waiter without changing the count.
    next.resolve(queueWaitMs);
    return;
  }

  activeWorkers = Math.max(0, activeWorkers - 1);
  notify(observer, 'slot_released');
}

/**
 * Evaluate administrator-controlled patterns away from the API event loop.
 *
 * The worker and admission queue are deliberately bounded:
 * - at most four concurrent workers and eight queued passes per process;
 * - a queued pass waits at most 2.5 seconds for admission;
 * - at most 128 patterns in one pass and 256 characters per pattern;
 * - a 1 second startup ceiling and 100 ms regex-execution budget;
 * - capped V8 worker heap/stack.
 *
 * Capacity exhaustion is distinct from a policy result. Callers should return
 * a retryable service-capacity error; timeout, invalid patterns and worker
 * failures must remain fail-closed. Never fall back to main-thread RegExp.
 */
export async function evaluateAdminRegexes(
  patterns: PatternInput[],
  text: string | null,
  observer?: AdminRegexMetricObserver,
): Promise<AdminRegexEvaluation> {
  if (patterns.length === 0) return { status: 'ok', matched: [], invalid: [] };
  if (patterns.length > MAX_ADMIN_REGEX_PATTERNS_PER_PASS) {
    notify(observer, 'pattern_limit');
    return { status: 'pattern_limit' };
  }

  const invalidInput = new Set<number>();
  const safePatterns: { pattern: string; sourceIndex: number }[] = [];
  patterns.forEach((entry, sourceIndex) => {
    if (
      typeof entry.pattern !== 'string' ||
      entry.pattern.length === 0 ||
      entry.pattern.length > MAX_ADMIN_REGEX_PATTERN_LENGTH
    ) {
      invalidInput.add(sourceIndex);
    } else {
      safePatterns.push({ pattern: entry.pattern, sourceIndex });
    }
  });
  if (safePatterns.length === 0) {
    return { status: 'ok', matched: [], invalid: [...invalidInput] };
  }

  const queueWaitMs = await acquireWorkerSlot(observer);
  if (queueWaitMs === null) return { status: 'overloaded' };
  if (queueWaitMs > 0) notify(observer, 'worker_started', { queueWaitMs });

  const workerStartedAt = Date.now();
  let worker: Worker;
  try {
    worker = new Worker(WORKER_SOURCE, {
      eval: true,
      workerData: { patterns: safePatterns.map((entry) => entry.pattern), text, flags: 'i' },
      resourceLimits: {
        maxOldGenerationSizeMb: 32,
        maxYoungGenerationSizeMb: 8,
        stackSizeMb: 2,
      },
    });
  } catch {
    notify(observer, 'worker_error', { durationMs: Date.now() - workerStartedAt });
    releaseWorkerSlot(observer);
    return { status: 'worker_error' };
  }

  return new Promise<AdminRegexEvaluation>((resolve) => {
    let settled = false;
    let startupTimer: ReturnType<typeof setTimeout> | undefined;
    let executionTimer: ReturnType<typeof setTimeout> | undefined;

    const finish = async (result: AdminRegexEvaluation): Promise<void> => {
      if (settled) return;
      settled = true;
      if (startupTimer) clearTimeout(startupTimer);
      if (executionTimer) clearTimeout(executionTimer);
      try {
        await worker.terminate();
      } catch {
        // The worker is already exiting; keep the fail-closed result.
      } finally {
        const durationMs = Math.max(0, Date.now() - workerStartedAt);
        if (result.status === 'ok') notify(observer, 'completed', { durationMs });
        else if (result.status === 'timeout') {
          notify(observer, 'execution_timeout', { durationMs });
        } else {
          notify(observer, 'worker_error', { durationMs });
        }
        releaseWorkerSlot(observer);
        resolve(result);
      }
    };

    startupTimer = setTimeout(() => {
      void finish({ status: 'worker_error' });
    }, ADMIN_REGEX_WORKER_STARTUP_TIMEOUT_MS);

    worker.on('message', (message: unknown) => {
      if (!message || typeof message !== 'object') {
        void finish({ status: 'worker_error' });
        return;
      }
      const event = message as { type?: unknown; matched?: unknown; invalid?: unknown };
      if (event.type === 'ready') {
        if (startupTimer) clearTimeout(startupTimer);
        executionTimer = setTimeout(() => {
          void finish({ status: 'timeout' });
        }, ADMIN_REGEX_WORKER_TIMEOUT_MS);
        return;
      }
      if (
        event.type !== 'result' ||
        !Array.isArray(event.matched) ||
        !Array.isArray(event.invalid)
      ) {
        void finish({ status: 'worker_error' });
        return;
      }

      const matched = event.matched
        .filter(
          (value): value is number =>
            Number.isInteger(value) && value >= 0 && value < safePatterns.length,
        )
        .map((index) => safePatterns[index]!.sourceIndex);
      const invalid = [
        ...invalidInput,
        ...event.invalid
          .filter(
            (value): value is number =>
              Number.isInteger(value) && value >= 0 && value < safePatterns.length,
          )
          .map((index) => safePatterns[index]!.sourceIndex),
      ].sort((a, b) => a - b);
      void finish({ status: 'ok', matched, invalid });
    });
    worker.once('error', () => {
      void finish({ status: 'worker_error' });
    });
    worker.once('exit', () => {
      if (!settled) void finish({ status: 'worker_error' });
    });
  });
}

/** Validate syntax in the same bounded worker used for live matching. */
export async function isAdminRegexPatternValid(pattern: string): Promise<boolean> {
  const result = await evaluateAdminRegexes([{ pattern }], null);
  if (result.status === 'overloaded') throw moderationRegexCapacityError();
  return result.status === 'ok' && result.invalid.length === 0;
}
