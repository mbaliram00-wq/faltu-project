import { Worker } from 'node:worker_threads';

export const MAX_ADMIN_REGEX_PATTERNS_PER_PASS = 128;
export const ADMIN_REGEX_WORKER_TIMEOUT_MS = 100;
const MAX_CONCURRENT_ADMIN_REGEX_WORKERS = 4;

type PatternInput = { pattern: string };

export type AdminRegexEvaluation =
  | { status: 'ok'; matched: number[]; invalid: number[] }
  | { status: 'timeout' | 'overloaded' | 'worker_error' };

const WORKER_SOURCE = `
const { parentPort, workerData } = require('node:worker_threads');
const matched = [];
const invalid = [];
for (let index = 0; index < workerData.patterns.length; index += 1) {
  try {
    const matcher = new RegExp(workerData.patterns[index].pattern, workerData.flags);
    if (workerData.text === null || matcher.test(workerData.text)) matched.push(index);
  } catch {
    invalid.push(index);
  }
}
parentPort.postMessage({ matched, invalid });
`;

let activeWorkers = 0;

/**
 * Evaluate administrator-controlled patterns away from the API event loop.
 *
 * The worker is deliberately short-lived and bounded:
 * - at most four concurrent workers per process;
 * - at most 128 patterns in one pass;
 * - a 100 ms wall-clock budget per pass;
 * - capped V8 worker heap/stack.
 *
 * Any capacity, timeout or worker failure is returned as a guard state. Callers
 * must fail closed rather than falling back to the main-thread RegExp engine.
 */
export async function evaluateAdminRegexes(
  patterns: PatternInput[],
  text: string | null,
): Promise<AdminRegexEvaluation> {
  if (patterns.length === 0) return { status: 'ok', matched: [], invalid: [] };
  if (
    patterns.length > MAX_ADMIN_REGEX_PATTERNS_PER_PASS ||
    activeWorkers >= MAX_CONCURRENT_ADMIN_REGEX_WORKERS
  ) {
    return { status: 'overloaded' };
  }

  activeWorkers += 1;
  let worker: Worker;
  try {
    worker = new Worker(WORKER_SOURCE, {
      eval: true,
      workerData: { patterns, text, flags: 'iu' },
      resourceLimits: {
        maxOldGenerationSizeMb: 32,
        maxYoungGenerationSizeMb: 8,
        stackSizeMb: 2,
      },
    });
  } catch {
    activeWorkers -= 1;
    return { status: 'worker_error' };
  }

  return new Promise<AdminRegexEvaluation>((resolve) => {
    let settled = false;
    const timer = setTimeout(() => {
      void finish({ status: 'timeout' });
    }, ADMIN_REGEX_WORKER_TIMEOUT_MS);

    const finish = async (result: AdminRegexEvaluation): Promise<void> => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try {
        await worker.terminate();
      } catch {
        // The worker is already exiting; keep the fail-closed result.
      } finally {
        activeWorkers = Math.max(0, activeWorkers - 1);
        resolve(result);
      }
    };

    worker.once('message', (message: unknown) => {
      if (
        !message ||
        typeof message !== 'object' ||
        !Array.isArray((message as { matched?: unknown }).matched) ||
        !Array.isArray((message as { invalid?: unknown }).invalid)
      ) {
        void finish({ status: 'worker_error' });
        return;
      }
      const result = message as { matched: unknown[]; invalid: unknown[] };
      const matched = result.matched.filter(
        (value): value is number => Number.isInteger(value) && value >= 0 && value < patterns.length,
      );
      const invalid = result.invalid.filter(
        (value): value is number => Number.isInteger(value) && value >= 0 && value < patterns.length,
      );
      void finish({ status: 'ok', matched, invalid });
    });
    worker.once('error', () => {
      void finish({ status: 'worker_error' });
    });
    worker.once('exit', (code) => {
      if (!settled && code !== 0) void finish({ status: 'worker_error' });
      else if (!settled) void finish({ status: 'worker_error' });
    });
  });
}

/** Validate syntax in the same bounded worker used for live matching. */
export async function isAdminRegexPatternValid(pattern: string): Promise<boolean> {
  const result = await evaluateAdminRegexes([{ pattern }], null);
  return result.status === 'ok' && result.invalid.length === 0;
}
