# Utils Package

**Last reviewed:** 2026-11-17  
**Status:** Implemented  
**Package:** `@faltu/utils` · **Path:** `packages/utils`  
**Mount:** none (library; used by monolith, modules and ws-gateway)

---

## Fit in Stage 1

Single place for cross-cutting Express/runtime concerns so domain modules use consistent authentication primitives, error handling and validation. Import via workspace subpaths (not the package root barrel).

## Subpath map

| Import | File | Used for |
| --- | --- | --- |
| `@faltu/utils/auth` | `src/auth.ts` | Opaque Redis-backed access sessions, `expressAuth`, `requireAuth`, `requireRole`, session creation/resolution/revocation |
| `@faltu/utils/env` | `src/env.ts` | `getEnv()` Zod singleton |
| `@faltu/utils/error` | `src/error.ts` | `AppError`, `asyncHandler`, `notFound`, … |
| `@faltu/utils/logger` | `src/logger.ts` | Pino + redaction |
| `@faltu/utils/validate` | `src/validate.ts` | Zod middleware → 400 `VALIDATION_ERROR` |

Package exports in `package.json` point at `dist/*`.

## Authentication contract

Faltu end-user sessions are **opaque bearer credentials, not JWTs**.

| Behavior | Detail |
| --- | --- |
| Access token | 32 random bytes encoded as base64url; returned to the client once at session creation |
| Server lookup | SHA-256 token digest indexes a Redis session record; raw access token is not stored as the Redis key |
| Session record | Database user id (`sub`), current role at issuance, optional store scope, session-family id (`jti`), restriction state |
| Access TTL | 24 hours by default |
| OTP digest | HMAC-SHA256 with `OTP_HMAC_SECRET`; this secret is not a session-signing key |
| `expressAuth` | Missing/empty bearer credential → anonymous; invalid non-empty bearer credential → 401; successful resolution records `authSource=bearer` |
| `requireAuth` | No `req.user` → 401 `UNAUTHORIZED` |
| `requireRole` | Current request principal must have one of the allowed role strings; the helper does not provision or grant roles |
| Refresh / logout | Monolith OTP/session routes own the single-use seven-day refresh credential and session-family revocation; see [AUTHENTICATION.md](../AUTHENTICATION.md) |
| Browser cookies / CSRF | Implemented by the monolith in `apps/backend/monolith/src/cookies.ts`, not this package; only a successfully resolved bearer session bypasses cookie CSRF |

The monolith also checks the current PostgreSQL `User.role` on authenticated HTTP requests. A mismatch with the Redis session role returns 401 and revokes the session family. Store-scoped access still requires active database Staff membership.

## Env keys

The auth-related secret is `OTP_HMAC_SECRET`; it protects OTP digests only. Full environment contract: [ENV.md](../ENV.md).

Invalid environment configuration fails at startup. Do not create a fallback secret or treat the OTP HMAC key as a bearer-token signing secret.

## Errors and logging

- Envelope `{ error: { code, message, details? } }` — [ERROR_HANDLING.md](../ERROR_HANDLING.md).
- Logger redacts authorization/cookie/password/token fields — [OBSERVABILITY.md](../OBSERVABILITY.md).

## Tests

See `packages/utils/src/auth.test.ts`, monolith auth tests and [TEST_CATALOG.md](../TEST_CATALOG.md). Concurrency/refresh behavior also has Redis-backed integration suites.

## How to change

- Authentication changes need focused tests and updates to [AUTHENTICATION.md](../AUTHENTICATION.md), [AUTHORIZATION.md](../AUTHORIZATION.md) and [SECURITY.md](../SECURITY.md).
- Keep domain modules free of ad-hoc session parsing and error envelopes.
- Do not add Firebase, JWT signing or a session microservice without a reviewed architecture decision.

## Known boundaries

- This package provides opaque session primitives; it is not the OTP/SMS provider or a complete session-management UI.
- Trusted rider/staff provisioning, privileged MFA, active-session inventory and multi-role membership remain incomplete.
- A Redis session is not a substitute for current database account, staff or outlet authorization.

## References

- [AUTHENTICATION.md](../AUTHENTICATION.md) · [AUTHORIZATION.md](../AUTHORIZATION.md) · [IMPLEMENTATION_STATUS.md](../IMPLEMENTATION_STATUS.md)
