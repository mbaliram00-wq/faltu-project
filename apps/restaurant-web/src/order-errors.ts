/** Order mutation error classification for the restaurant web console. */
export function isStaleOrderVersion(error: unknown): boolean {
  const queue: unknown[] = [error];
  const visited = new Set<object>();

  while (queue.length > 0) {
    const value = queue.shift();
    if (!value || typeof value !== 'object') continue;
    if (visited.has(value)) continue;
    visited.add(value);

    const row = value as {
      code?: unknown;
      message?: unknown;
      details?: unknown;
      error?: unknown;
      cause?: unknown;
    };
    if (row.code === 'STALE_ORDER_VERSION') return true;
    if (
      typeof row.message === 'string' &&
      /stale order version|STALE_ORDER_VERSION/i.test(row.message)
    ) return true;

    if (row.details !== undefined) queue.push(row.details);
    if (row.error !== undefined) queue.push(row.error);
    if (row.cause !== undefined) queue.push(row.cause);
  }

  return false;
}
