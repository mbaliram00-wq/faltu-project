const RETRYABLE_HTTP_STATUSES = new Set([408, 429, 500, 502, 503, 504]);

const TRANSIENT_ERROR_PATTERNS = [
  'network',
  'fetch',
  'econnrefused',
  'enotfound',
  'etimedout',
  'econnreset',
  'socket',
  'connect',
  'refused',
  'reset',
  'timeout',
  'aborted',
];

/** True only for failures that may succeed unchanged when retried later. */
export function isRetryableCartError(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error ?? '');
  const normalized = message.toLowerCase();
  if (TRANSIENT_ERROR_PATTERNS.some((pattern) => normalized.includes(pattern))) return true;

  const status = normalized.match(/\bhttp\s+(\d{3})\b/);
  return status ? RETRYABLE_HTTP_STATUSES.has(Number(status[1])) : false;
}
