import { randomUUID } from 'node:crypto';
import type { Request } from 'express';

/**
 * Preserve supported distributed trace IDs without trusting arbitrary headers
 * as log data. An invalid/oversized ID is never echoed back to the client.
 */
const CORRELATION_ID_PATTERN = /^[A-Za-z0-9._:-]{1,128}$/;

export function resolveCorrelationId(
  headers: Record<string, unknown>,
  createId: () => string = randomUUID,
): string {
  for (const candidate of [headers['x-correlation-id'], headers['x-request-id']]) {
    if (typeof candidate === 'string' && CORRELATION_ID_PATTERN.test(candidate)) {
      return candidate;
    }
  }
  return createId();
}

/**
 * Route templates are developer-controlled; originalUrl and req.path are not.
 * Do not add dynamic path parameters, raw queries or untrusted URLs to logs
 * or metrics labels (PII exposure and cardinality abuse).
 */
export function requestLogRoute(req: Pick<Request, 'route'>): string {
  const path: unknown = req.route?.path;
  return typeof path === 'string' && path.length > 0 && path.length <= 200
    ? path
    : 'unmatched';
}
