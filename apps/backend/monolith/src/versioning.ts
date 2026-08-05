/**
 * Header API versioning (docs/API_VERSIONING.md) — multi-version registry.
 * Version 2026-07-01 is deprecated (Deprecation/Sunset headers live);
 * 2026-08-01 is current and adds the first handler fork (GET /orders meta
 * shape, see versioned-handlers.ts).
 *
 * Accept-Version: YYYY-MM-DD (omitted → oldest active version, per policy).
 * Responses carry WerOne-Version / WerOne-Latest-Version, plus RFC 9745
 * Deprecation + RFC 8594 Sunset for deprecated versions.
 * Sunset (older than oldest) → 410 Gone; not-yet-released → 400 unknown.
 */
import type { NextFunction, Request, Response } from 'express';

export interface ApiVersion {
  version: string; // YYYY-MM-DD
  releasedAt: string;
  /** Enter deprecated phase: Deprecation/Sunset headers start appearing. */
  deprecatedAt: string;
  /** Hard cutoff: 410 Gone (12-month total support window per policy). */
  sunsetAt: string;
}

export const API_VERSION_REGISTRY: ApiVersion[] = [
  {
    version: '2026-07-01',
    releasedAt: '2026-07-01',
    deprecatedAt: '2026-08-01',
    sunsetAt: '2027-08-01',
  },
  {
    version: '2026-08-01',
    releasedAt: '2026-08-01',
    deprecatedAt: '2027-02-01',
    sunsetAt: '2028-08-01',
  },
];

export const OLDEST_API_VERSION = API_VERSION_REGISTRY[0]!;
export const CURRENT_API_VERSION = API_VERSION_REGISTRY[API_VERSION_REGISTRY.length - 1]!;

const VERSION_RE = /^\d{4}-\d{2}-\d{2}$/;

export type VersionOutcome =
  | { kind: 'ok'; version: string; headers: Record<string, string> }
  | { kind: 'sunset'; latestVersion: string }
  | { kind: 'unknown'; requested: string };

function deprecationHeaders(v: ApiVersion): Record<string, string> {
  const headers: Record<string, string> = {
    'WerOne-Version': v.version,
    'WerOne-Latest-Version': CURRENT_API_VERSION.version,
  };
  if (new Date() >= new Date(v.deprecatedAt)) {
    headers['Deprecation'] = new Date(v.sunsetAt).toUTCString();
    headers['Sunset'] = new Date(v.sunsetAt).toUTCString();
    headers['WerOne-Deprecation-At'] = v.deprecatedAt;
  }
  return headers;
}

/** Pure negotiation — ISO dates compare lexicographically. */
export function negotiateApiVersion(
  acceptVersion: string | undefined,
  registry: ApiVersion[] = API_VERSION_REGISTRY,
): VersionOutcome {
  const requested = acceptVersion?.trim() || OLDEST_API_VERSION.version;
  const active = registry.filter((v) => v.version <= CURRENT_API_VERSION.version);
  const match = active.find((v) => v.version === requested);
  if (match) {
    return { kind: 'ok', version: match.version, headers: deprecationHeaders(match) };
  }
  if (!VERSION_RE.test(requested) || requested > CURRENT_API_VERSION.version) {
    return { kind: 'unknown', requested };
  }
  return { kind: 'sunset', latestVersion: CURRENT_API_VERSION.version };
}

export function apiVersionMiddleware(
  registry: ApiVersion[] = API_VERSION_REGISTRY,
): (req: Request, res: Response, next: NextFunction) => void {
  return (req, res, next) => {
    const outcome = negotiateApiVersion(
      req.headers['accept-version'] as string | undefined,
      registry,
    );
    if (outcome.kind === 'ok') {
      for (const [name, value] of Object.entries(outcome.headers)) res.set(name, value);
      (req as unknown as Record<string, unknown>)['apiVersion'] = outcome.version;
      next();
      return;
    }
    if (outcome.kind === 'sunset') {
      res.status(410).json({
        error: {
          code: 'version_sunset',
          message: `API version ${req.headers['accept-version']} is no longer supported.`,
          details: {
            latestVersion: outcome.latestVersion,
            migrationGuide: `https://docs.faltu.app/api-migration/${outcome.latestVersion}`,
          },
        },
      });
      return;
    }
    res.status(400).json({
      error: {
        code: 'unknown_version',
        message: `API version ${outcome.requested} is not a released version.`,
        details: { latestVersion: CURRENT_API_VERSION.version },
      },
    });
  };
}
