import { Worker } from 'node:worker_threads';

export const MAX_ADMIN_REGEX_PATTERNS_PER_PASS = 128;
export const ADMIN_REGEX_WORKER_TIMEOUT_MS = 100;
export const ADMIN_REGEX_WORKER_STARTUP_TIMEOUT_MS = 1_000;
export const MAX_ADMIN_REGEX_PATTERN_LENGTH = 256;
const MAX_CONCURRENT_ADMIN_REGEX_WORKERS = 4;

type PatternInput = { pattern: string };

export type AdminRegexEvaluation =
  | { status: 'ok'; matched: number[]; invalid: number[] }
  | { status: 'timeout' | 'overloaded' | 'worker_error' };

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

/**
 * Evaluate administrator-controlled patterns away from the API event loop.
 *
 * The worker is deliberately short-lived and bounded:
 * - at most four concurrent workers per process;
 * - at most 128 patterns in one pass;
 * - a 1 second worker-startup budget and a 100 ms regex-execution budget per pass;
 * - a 256-character maximum for each administrator-controlled pattern;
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

  activeWorkers += 1;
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
    activeWorkers -= 1;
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
        activeWorkers = Math.max(0, activeWorkers - 1);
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
  return result.status === 'ok' && result.invalid.length === 0;
}
