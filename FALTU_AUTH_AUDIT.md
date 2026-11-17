# Faltu Authentication Audit

**Last reviewed:** 2026-11-17  
**Review baseline:** branch was created from `master` at `a6254feb38d04e9ca17ecc8445c89e61db7e2f53`; upstream `master` has advanced since then. Phase 1 remediation is on `fix/auth-phase1-hardening-2026-11-17` and remains in draft PR #276.  
**Status:** Source audit completed; remediation committed on a review branch. Runtime verification is pending.  
**Canonical implementation guide:** [docs/AUTHENTICATION.md](docs/AUTHENTICATION.md) · [Authorization](docs/AUTHORIZATION.md).

## 1. Actual authentication architecture

Faltu does **not** currently use Firebase Authentication or JWTs for end-user sessions. Its live model is:

- Six-digit phone OTP; HMAC-SHA256 digest keyed by `OTP_HMAC_SECRET`; Redis challenge with a five-minute TTL.
- OTP verification is consumed atomically by a Redis Lua script. Phone identity is normalized to Indian E.164 before rate-limit, challenge and user lookup.
- Login creates a random 32-byte base64url opaque access token. Only its SHA-256 digest indexes the Redis session record.
- Access-session lifetime is 24 hours by default. The session record contains the database-derived user id, role, optional store scope, session-family id and restriction state.
- Refresh uses a random, single-use, seven-day opaque credential bound to the role at issuance. Lua atomically checks revocation and consumes the credential before rotation; the route rejects any missing or mismatched issuance role before issuing a successor.
- Logout revokes the login's session family in Redis and consumes the presented refresh credential.
- Browser clients use HttpOnly session/refresh cookies and a non-HttpOnly CSRF cookie. Native clients use bearer access tokens; buyer and delivery apps and the migrated partner/store apps use OS-backed secure storage.
- The HTTP request pipeline resolves bearer/cookie authentication, checks revocation, verifies current account state and enforces cookie CSRF before protected route handlers.
- Store-scoped roles require an active persisted `Staff` assignment for the session store. Partner access requires current database ownership of the selected outlet.

The access token is a bearer credential, not a self-authenticating JWT. The role in Redis is not a privilege grant independent of the current database account.

## 2. Phase 1 hardening

The following source changes are on `fix/auth-phase1-hardening-2026-11-17` and are not merged into `master` yet.

| Finding | Remediation | Regression coverage |
|---|---|---|
| CSRF skipped for any Authorization header, including Basic or malformed/empty Bearer | `expressAuth` now marks `authSource=bearer` only after a valid opaque token resolves; cookie auth marks `authSource=cookie`; `csrfGuard` skips only the server-marked bearer source | Valid bearer, Basic + valid cookie, and empty Bearer + valid cookie cases in `cookies.test.ts` |
| HTTP middleware did not compare session role to current `User.role` | `accountStatusGuard` now loads `deletedAt` and `role`; mismatch returns 401 and revokes the session family | Unit cases for changed buyer/admin/picker role in `auth-account.test.ts` |
| Refresh could reissue a session after a role change | Refresh records now store issuance role; refresh compares it to current DB role, rejects missing/mismatched roles and revokes the family | Unit tests for role binding/legacy rejection plus a real-Postgres/Redis route integration test added; not executed yet |
| Several auth files/docs called the opaque token a JWT | Corrected comments and current authentication/readiness references | Source and documentation review |

A role change is not silently refreshed into a different privilege context. Existing sessions with the stale role must authenticate again. The HTTP guard revokes a mismatched login family; other stale sessions for the same user are independently denied when they next reach the guard.

## 3. Remaining security and product gaps

These are not included in Phase 1 and remain open:

1. **Production SMS delivery and spend controls:** confirm the configured provider with an end-to-end delivery test; align per-phone, per-IP and global caps with the carrier contract, pricing and operational alerting. A configured `SMS_WEBHOOK_URL` cannot be proven from source alone.
2. **Rider eligibility:** current rider role checks are not a KYC/approval gate. Add an auditable application, review, approval, suspension and dispatch eligibility lifecycle. Plan backfill and active-assignment handling before enforcing the gate.
3. **Staff/rider provisioning:** staff invitations and trusted runtime rider provisioning are not complete. Seed/mint-token workflows are not production provisioning.
4. **Privileged step-up:** admin, role changes, refunds, payouts and dispatch overrides need backend-enforced MFA/step-up and audit records. Do not enable high-impact production actions without the required controls.
5. **Multi-role identity:** `User.role` is a single role per phone. A buyer cannot independently hold a partner membership through the current account model. Separate identity from role and organization memberships before supporting this use case.
6. **Session management UX:** active session inventory and per-device revocation are not a complete production capability.
7. **Cross-platform verification:** browser execution, mobile process-restart/account-switch tests and physical device tests remain necessary. Secure storage must be checked per app; picker mobile currently uses an in-memory token model.
8. **Authorization matrix:** maintain a complete mounted-route × role × resource × ownership matrix and exercise deny cases, not just successful authentication.

## 4. Verification status and limits

The GitHub connector was used to inspect source and write a remediation branch. It cannot execute the repository's shell commands, install dependencies, start PostgreSQL/Redis, run browser automation or run Android device tests.

Tests were **added or updated but not executed** in this task:
- `apps/backend/monolith/src/auth-refresh.integration.test.ts`
- `apps/backend/monolith/src/cookies.test.ts`
- `apps/backend/monolith/src/auth-account.test.ts`

GitHub Actions current master attempts inspected during this audit failed before executing project steps: job metadata returned `runner_id=0` and empty step arrays. This is a runner-allocation/verification blocker, not evidence that authentication tests failed. Do not report the new tests as passing until a runner-backed exact-head run executes them.

Required verification after runner allocation is restored:

```bash
pnpm --filter @faltu/utils vitest run src/auth.test.ts
pnpm --filter @faltu/monolith vitest run src/cookies.test.ts src/auth-account.test.ts src/auth-otp.test.ts src/auth-revoke.test.ts
pnpm test:integration
pnpm --filter @faltu/monolith build
pnpm verify
```

Also run real browser tests for cookie CSRF and Android tests for session restore, refresh, logout, account switching and offline logout replay. Capture exact commit SHA and step logs.

## 5. Release position

- Buyer/partner OTP: technically implemented; production SMS-provider and current exact-head verification remain release gates.
- Staff/store: database-backed assignment checks exist; trusted provisioning remains incomplete.
- Rider dispatch: do not treat OTP or `role=rider` as approval.
- Admin/financial operations: remain restricted until step-up authentication and trusted provisioning are implemented and tested.
- Overall authentication: **not fully production-ready**.
