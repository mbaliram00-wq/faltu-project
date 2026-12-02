const TRANSIENT_STATUSES = [408, 429, 500, 502, 503, 504];

const TRANSIENT_PATTERNS = [
  'network', 'timeout', 'fetch', 'econnrefused', 'enotfound',
  'etimedout', 'econnreset', 'socket', 'connect', 'refused', 'reset',
];

function isTransientError(err: unknown): boolean {
  if (err instanceof Error) {
    const msg = err.message.toLowerCase();
    return TRANSIENT_PATTERNS.some((p) => msg.includes(p));
  }
  return false;
}

function isTransientStatus(status: number): boolean {
  return TRANSIENT_STATUSES.includes(status);
}

export interface RetryOptions {
  maxRetries?: number;
  baseDelayMs?: number;
}

export function withRetry(
  fetchFn: typeof globalThis.fetch,
  opts: RetryOptions = {},
): typeof globalThis.fetch {
  const { maxRetries = 1, baseDelayMs = 300 } = opts;

  return function retryingFetch(
    input: Parameters<typeof globalThis.fetch>[0],
    init?: Parameters<typeof globalThis.fetch>[1],
  ): ReturnType<typeof globalThis.fetch> {
    let lastError: unknown;
    // A generic transport cannot know whether the server committed a write, so
    // an unkeyed mutation is never resent. Reads keep the bounded retry.
    const carried = typeof Request !== 'undefined' && input instanceof Request ? input.method : 'GET';
    const method = (init?.method ?? carried).toUpperCase();
    const retryable = method === 'GET' || method === 'HEAD';

    return (async () => {
      for (let attempt = 0; attempt <= maxRetries; attempt++) {
        try {
          const res = await fetchFn(
            input instanceof URL ? input.toString() : input,
            init,
          );
          if (res.ok || !isTransientStatus(res.status) || !retryable) {
            return res;
          }
          if (attempt === maxRetries) {
            throw new Error(`HTTP ${res.status} ${res.statusText}`);
          }
          lastError = new Error(`HTTP ${res.status} ${res.statusText}`);
        } catch (e) {
          lastError = e;
          if (!retryable || !isTransientError(e) || attempt === maxRetries) throw e;
        }

        if (attempt < maxRetries) {
          await new Promise<void>((r) => setTimeout(r, baseDelayMs * 2 ** attempt));
        }
      }
      throw lastError;
    })() as ReturnType<typeof globalThis.fetch>;
  };
}
