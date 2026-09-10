/**
 * Map raw error messages to user-friendly strings.
 * Used by toasts and inline error states.
 * ponytail: 7 pattern buckets cover ~all real errors; tail fallback prevents leaking stack traces.
 */

export function friendlyError(e: unknown): string {
  const msg = e instanceof Error ? e.message : String(e);
  if (/network|fetch|Failed to fetch|NetworkError/i.test(msg)) return 'Connection lost — check your internet and try again';
  if (/401|unauthorized/i.test(msg)) return 'Session expired — please log in again';
  if (/403|forbidden/i.test(msg)) return 'Access denied';
  if (/404|not found/i.test(msg)) return 'Not found — try refreshing';
  if (/429|too many/i.test(msg)) return 'Too many requests — wait a moment';
  if (/500|internal server/i.test(msg)) return 'Server error — try again shortly';
  if (/timeout/i.test(msg)) return 'Request timed out — try again';
  return msg.length > 80 ? msg.slice(0, 77) + '…' : msg;
}
