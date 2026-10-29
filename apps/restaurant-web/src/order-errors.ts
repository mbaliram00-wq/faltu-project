/** Order mutation error classification for the restaurant web console. */
export function isStaleOrderVersion(e: unknown): boolean {
  const err = e as { code?: string; details?: { code?: string } } | null;
  if (err?.code === 'STALE_ORDER_VERSION' || err?.details?.code === 'STALE_ORDER_VERSION') return true;
  return e instanceof Error && /stale order version|STALE_ORDER_VERSION/i.test(e.message);
}
