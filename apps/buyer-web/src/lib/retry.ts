/**
 * Retry a network call with exponential backoff.
 * ponytail: 3 attempts max, jittered, abortable. Used for non-idempotent reads.
 */

export interface RetryOpts {
  maxAttempts?: number;
  baseDelay?: number;
  maxDelay?: number;
  signal?: AbortSignal;
  shouldRetry?: (e: unknown) => boolean;
}

export async function retry<T>(fn: () => Promise<T>, opts: RetryOpts = {}): Promise<T> {
  const maxAttempts = opts.maxAttempts ?? 3;
  const baseDelay = opts.baseDelay ?? 200;
  const maxDelay = opts.maxDelay ?? 2000;
  const shouldRetry = opts.shouldRetry ?? defaultShouldRetry;
  let lastErr: unknown;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    if (opts.signal?.aborted) throw new DOMException('Aborted', 'AbortError');
    try {
      return await fn();
    } catch (e) {
      lastErr = e;
      if (attempt === maxAttempts || !shouldRetry(e)) throw e;
      const delay = Math.min(maxDelay, baseDelay * 2 ** (attempt - 1)) * (0.5 + Math.random() * 0.5);
      await new Promise((r) => setTimeout(r, delay));
    }
  }
  throw lastErr;
}

function defaultShouldRetry(e: unknown): boolean {
  const msg = e instanceof Error ? e.message : String(e);
  return /network|fetch|timeout|503|502|500/i.test(msg);
}
