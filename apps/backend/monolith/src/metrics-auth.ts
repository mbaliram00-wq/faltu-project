/**
 * Metrics scrape authentication.
 *
 * /metrics is never public. It accepts EITHER a dedicated scrape credential
 * (env value or protected file) OR an admin session. Prometheus cannot send
 * custom headers, so the scrape presents the credential as
 * `Authorization: Bearer <token>`; the global JWT middleware would reject that
 * non-JWT bearer with 401 before any route runs — so the credential is
 * normalised to the x-metrics-token header here, and only for the exact
 * credential. Every other bearer token keeps the normal JWT path.
 */
import { timingSafeEqual } from 'node:crypto';
import { readFileSync } from 'node:fs';
import type { NextFunction, Request, Response } from 'express';

export interface MetricsAuthEnv {
  METRICS_TOKEN?: string;
  METRICS_TOKEN_FILE?: string;
}

/**
 * The dedicated credential: env value, else the contents of a protected file
 * (Docker-style secret). Read once at boot. Undefined => admin auth only.
 */
export function readMetricsToken(env: MetricsAuthEnv = process.env): string | undefined {
  const fromEnv = env.METRICS_TOKEN;
  if (fromEnv) return fromEnv;
  const file = env.METRICS_TOKEN_FILE;
  if (!file) return undefined;
  try {
    return readFileSync(file, 'utf8').trim() || undefined;
  } catch {
    return undefined; // no secret mounted → admin auth only (never open)
  }
}

/** Constant-time compare (a timing side channel on a secret is a leak). */
export function tokenMatches(candidate: string | undefined, expected: string): boolean {
  if (!candidate) return false;
  const a = Buffer.from(candidate, 'utf8');
  const b = Buffer.from(expected, 'utf8');
  return a.length === b.length && timingSafeEqual(a, b);
}

/**
 * Normalises a scrape credential presented as a bearer token into the
 * x-metrics-token header. Anything else is left untouched.
 */
export function metricsAuthMiddleware(token: string | undefined) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    const header = req.headers.authorization;
    if (token && header?.startsWith('Bearer ')) {
      const candidate = header.slice(7);
      if (tokenMatches(candidate, token)) {
        req.headers['x-metrics-token'] = candidate;
        delete req.headers.authorization;
      }
    }
    next();
  };
}
