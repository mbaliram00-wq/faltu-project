/**
 * Header API versioning (docs/API_VERSIONING.md) — single shared version for
 * the modular monolith (the doc's per-service registry has identical entries
 * for all 23 services; one entry is the same thing).
 *
 * Accept-Version: YYYY-MM-DD (omitted → oldest active = the only one).
 * Responses carry WerOne-Version / WerOne-Latest-Version, plus RFC 9745
 * Deprecation + RFC 8594 Sunset once the version enters its deprecated phase.
 * Sunset (older) versions → 410 Gone; not-yet-released → 400 unknown.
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

export const CURRENT_API_VERSION: ApiVersion = {
  version: '2026-07-01',
  releasedAt: '2026-07-01',
  deprecatedAt: '2027-01-01',
  sunsetAt: '2028-01-01',
};

const VERSION_RE = /^\d{4}-\d{2}-\d{2}$/;

export type VersionOutcome =
  | { kind: 'ok'; headers: Record<string, string> }
  | { kind: 'sunset'; latestVersion: string }
  | { kind: 'unknown'; requested: string };

/** Pure negotiation — ISO dates compare lexicographically. */
export function negotiateApiVersion(
  acceptVersion: string | undefined,
  registry: ApiVersion = CURRENT_API_VERSION,
): VersionOutcome {
  const requested = acceptVersion?.trim() || registry.version;
  if (requested === registry.version) {
    const headers: Record<string, string> = {
      'WerOne-Version': registry.version,
      'WerOne-Latest-Version': registry.version,
    };
    if (new Date() >= new Date(registry.deprecatedAt)) {
      headers['Deprecation'] = new Date(registry.sunsetAt).toUTCString();
      headers['Sunset'] = new Date(registry.sunsetAt).toUTCString();
      headers['WerOne-Deprecation-At'] = registry.deprecatedAt;
    }
    return { kind: 'ok', headers };
  }
  if (!VERSION_RE.test(requested) || requested > registry.version) {
    return { kind: 'unknown', requested };
  }
  return { kind: 'sunset', latestVersion: registry.version };
}

export function apiVersionMiddleware(
  registry: ApiVersion = CURRENT_API_VERSION,
): (req: Request, res: Response, next: NextFunction) => void {
  return (req, res, next) => {
    const outcome = negotiateApiVersion(
      req.headers['accept-version'] as string | undefined,
      registry,
    );
    if (outcome.kind === 'ok') {
      for (const [name, value] of Object.entries(outcome.headers)) res.set(name, value);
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
        details: { latestVersion: registry.version },
      },
    });
  };
}
