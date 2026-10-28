# Utils Package

**Last Updated:** 2026-07-25
**Status: Implemented**
**Package:** `@faltu/utils` · **Path:** `packages/utils`
**Mount:** none (library; used by monolith, modules, ws-gateway)

---

## Fit in Stage 1

Single place for **cross-cutting Express/runtime concerns** so every domain module speaks the same auth, error, and validation language. Import via **subpaths** (not a barrel `@faltu/utils` root).

## Subpath map

| Import | File | Used for |
| --- | --- | --- |
| `@faltu/utils/auth` | `src/auth.ts` | HS256 JWT, `expressAuth`, `requireAuth`, `requireRole`, `signToken` |
| `@faltu/utils/env` | `src/env.ts` | `getEnv()` Zod singleton |
| `@faltu/utils/error` | `src/error.ts` | `AppError`, `asyncHandler`, `notFound`, … |
| `@faltu/utils/logger` | `src/logger.ts` | Pino + redaction |
| `@faltu/utils/validate` | `src/validate.ts` | Zod middleware → 400 `VALIDATION_ERROR` |

Package `exports` in `package.json` point at `dist/*`.

## Domain rules (auth)

| Behavior | Detail |
| --- | --- |
| Algorithm | HS256 (`jose`), secret `OTP_HMAC_SECRET` |
| Claims | `sub`, `role` (default buyer), optional `storeId` |
| TTL | 24h on `signToken` |
| expressAuth | Missing Bearer → anonymous; invalid/expired Bearer → 401 |
| requireAuth | No `req.user` → 401 `UNAUTHORIZED` |
| Local mint | ONBOARDING uses `signToken` with seed buyer UUID |

No Firebase on the monolith ([IMPLEMENTATION_STATUS](../IMPLEMENTATION_STATUS.md) ADR-038).

## Env keys (`getEnv`)

`NODE_ENV`, `PORT`, `DATABASE_URL`, `REDIS_URL`, `REDIS_FALLBACK_URL`, `OTP_HMAC_SECRET`, `LOG_LEVEL`, `KAFKA_BROKER`, `RATE_LIMIT_MAX`, `WS_GATEWAY_URL`, `API_URL`.
Invalid env → process exit. Full docs: [ENV.md](../ENV.md).

## Errors & logging

- Envelope `{ error: { code, message, details? } }` — [ERROR_HANDLING.md](../ERROR_HANDLING.md).
- Logger redacts authorization/cookie/password/token fields — [OBSERVABILITY.md](../OBSERVABILITY.md).

## Tests

`auth.test.ts`, `env.test.ts`, `error.test.ts`, `logger.test.ts`, `validate.test.ts`.

## How to change

- Prefer additive subpaths over breaking export renames.
- Auth changes need AUTHENTICATION.md + SECURITY Stage 1 table updates.
- Keep modules free of raw `jose` / ad-hoc error shapes.

## Known limitations

- No refresh tokens.
- Invalid JWT silent-anonymous at expressAuth.
- `getEnv` caches first parse (process lifetime).

## Planned

Passkeys / BFF / DPoP ADRs — not in this package until scheduled.

## References

- [AUTHENTICATION.md](../AUTHENTICATION.md) · [AUTHORIZATION.md](../AUTHORIZATION.md) · [MONOREPO.md](../MONOREPO.md)

## Changelog

| Date | Notes |
| --- | --- |
| 2026-07-25 | Refined for Faltu Stage 1 JWT + subpath exports |
