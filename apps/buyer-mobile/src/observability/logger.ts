const isDev = typeof __DEV__ !== 'undefined' && __DEV__;
const PII_KEYS = /phone|mobile|email|address|name|userId|user_id|token|jwt|secret|password|otp|pin|token/i;

function redact(obj: Record<string, unknown>): Record<string, unknown> {
  const redacted: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(obj)) {
    redacted[k] = PII_KEYS.test(k) ? '[REDACTED]' : v;
  }
  return redacted;
}

let _sentry: typeof import('@sentry/react-native') | null = null;
function getSentry() {
  if (!_sentry && !isDev) {
    try { _sentry = require('@sentry/react-native'); } catch { /* not installed */ } // eslint-disable-line @typescript-eslint/no-require-imports
  }
  return _sentry;
}

export function logEvent(name: string, props?: Record<string, unknown>): void {
  const safe = props ? redact(props) : undefined;
  if (isDev) console.log(`[event] ${name}`, safe);
  else getSentry()?.addBreadcrumb({ message: name, data: safe, level: 'info' });
}

export function logError(name: string, err: unknown, props?: Record<string, unknown>): void {
  const msg = err instanceof Error ? err.message : String(err);
  const safe = props ? redact(props) : undefined;
  if (isDev) console.error(`[error] ${name}`, msg, safe);
  else getSentry()?.captureException(err instanceof Error ? err : new Error(msg), { extra: { name, ...safe } });
}
