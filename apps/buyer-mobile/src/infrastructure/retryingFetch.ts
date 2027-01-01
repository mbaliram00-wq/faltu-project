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

export function isTransientStatus(status: number): boolean {
  return TRANSIENT_STATUSES.includes(status);
}

/**
 * A generic transport cannot know whether the server committed a write. Only a
 * request that carries an owner-bound idempotency key may be replayed; any
 * other mutation is attempted once and its outcome handed back untouched.
 */
function isReplayableMutation(
  input: Parameters<typeof globalThis.fetch>[0],
  init?: Parameters<typeof globalThis.fetch>[1],
): boolean {
  const method = (
    init?.method ?? (typeof Request !== 'undefined' && input instanceof Request ? input.method : 'GET')
  ).toUpperCase();
  if (method === 'GET' || method === 'HEAD') return true;
  const headers = init?.headers;
  if (!headers) return false;
  const entries: [string, string][] =
    headers instanceof Headers
      ? Array.from(headers.entries())
      : Array.isArray(headers)
        ? headers.map(([k, v]) => [String(k), String(v)])
        : Object.entries(headers as Record<string, string>);
  return entries.some(([k, v]) => k.toLowerCase() === 'idempotency-key' && v.length > 0);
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
    // only a keyed mutation (owner-bound Idempotency-Key) or a read is retried.
    const replayable = isReplayableMutation(input, init);
    const attempts = replayable ? maxRetries : 0;
    const signal = init?.signal ?? (typeof Request !== 'undefined' && input instanceof Request ? input.signal : undefined);

    return (async () => {
      for (let attempt = 0; attempt <= attempts; attempt++) {
        if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
        try {
          const res = await fetchFn(
            input instanceof URL ? input.toString() : input,
            init,
          );
          if (signal?.aborted || res.ok || !isTransientStatus(res.status)) {
            return res;
          }
          if (attempt === attempts) {
            // Unkeyed mutation: the server's transient response is the outcome.
            if (!replayable) return res;
            throw new Error(`HTTP ${res.status} ${res.statusText}`);
          }
          lastError = new Error(`HTTP ${res.status} ${res.statusText}`);
        } catch (e) {
          lastError = e;
          if (signal?.aborted || !isTransientError(e) || attempt === attempts) throw e;
        }

        if (attempt < attempts) {
          await new Promise<void>((resolve) => {
            const finish = () => {
              clearTimeout(timer);
              signal?.removeEventListener('abort', finish);
              resolve();
            };
            const timer = setTimeout(finish, baseDelayMs * 2 ** attempt);
            signal?.addEventListener('abort', finish, { once: true });
            if (signal?.aborted) finish();
          });
        }
      }
      throw lastError;
    })() as ReturnType<typeof globalThis.fetch>;
  };
}
