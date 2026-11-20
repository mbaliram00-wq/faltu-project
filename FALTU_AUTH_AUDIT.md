# Faltu Authentication Audit

**Last reviewed:** 2026-11-17  
**Current-master baseline inspected:** `176a4eb9ed4a7ae9dc2c6829425e8d4dfe89b2c7`  
**Phase 1 hardening:** merged through PR [#276](https://github.com/mbaliram00-wq/faltu-project/pull/276), merge commit `7d963d9c251c0b4160e6e64d59fdd3cebd278464`.  
**Current follow-up:** `fix/auth-switch-store-session-scope-2026-11-17` — fixes the rotated-session outlet-switch defect described below; pending review and runtime verification.  
**Status:** source review and remediation authored. Do not treat this report as proof that current-head tests, browser flows, Android flows or production SMS delivery have passed.

**Canonical guides:** [Authentication](docs/AUTHENTICATION.md) · [Authorization](docs/AUTHORIZATION.md) · [Release readiness](FALTU_AUTH_RELEASE_READINESS.md).

## 1. Current authentication architecture

Faltu's current end-user authentication is **not Firebase Auth and not JWT-based**. The source implementation is:

- Six-digit phone OTP. The server stores an HMAC-SHA256 digest keyed by `OTP_HMAC_SECRET`; the Redis challenge expires after five minutes and is consumed by a Lua script.
- Phone numbers are canonicalized to Indian E.164 before challenge, rate-limit and identity operations. Legacy phone variants are read-compatibility only; they are not automatically merged.
- Successful verification creates a random 32-byte base64url access credential. Redis stores a session record indexed by the SHA-256 digest of the token; the raw access token is returned to the client once.
- Access session TTL defaults to 24 hours. The session has a database user id, issued role, optional store scope, shared login-family id (`jti`) and restriction state.
- Refresh credentials are random, opaque, single-use and valid for seven days. Redis Lua consumes the credential and checks session-family revocation atomically. Current refresh credentials bind the role at issuance; role-less legacy refresh rows are consumed and rejected, requiring OTP sign-in once.
- Logout revokes the shared login family and expires browser cookies. Refresh rotation preserves the family id while creating a new token-specific session id.
- Browser clients use HttpOnly session/refresh cookies and a separate non-HttpOnly CSRF cookie. Native clients use opaque bearer access credentials and platform secure storage where implemented. Picker mobile has historically retained an in-memory-only session model; verify its current app implementation before release.
- Middleware resolves bearer/cookie sessions, checks revocation and account state, and requires the current PostgreSQL role to match the role stored in Redis. Store-scoped roles require a current active `Staff` assignment; partner sessions require current ownership of their selected outlet.

An OTP proves control of a phone number only. It does not prove identity, partner ownership, rider KYC, rider work eligibility or staff approval.

## 2. Phase 1 hardening — merged

PR #276 merged on 2026-11-17. Its source changes include:

| Finding | Merged remediation | Coverage added |
|---|---|---|
| Any Authorization header could bypass cookie CSRF, including Basic or empty Bearer | CSRF exemption now requires `authSource=bearer` set only after a valid opaque bearer session resolves. Cookie auth is marked separately. | Valid bearer, Basic + cookie and empty Bearer + cookie regressions |
| Authenticated HTTP requests did not compare session role with current database role | Account guard reads `User.deletedAt` and `User.role`; a role mismatch returns 401 and revokes the login family. | Role mismatch unit cases |
| Refresh could issue a successor under a changed role | Refresh stores issuance role and compares it to the current database role before creating a successor. Missing/legacy or mismatched role fails closed. | Refresh unit cases and a Postgres/Redis route integration test |
| Authentication docs used stale JWT descriptions | Canonical guides and several app/docs references now describe opaque Redis-backed sessions. | Documentation review |

**Migration impact:** pre-upgrade refresh rows do not contain the role-at-issuance field. They are consumed and rejected, so affected clients must complete OTP sign-in once after deployment. Communicate this before rollout and monitor OTP delivery capacity.

## 3. Current follow-up finding — outlet switching after refresh

**Severity: P1 correctness / authorization-context integrity.**

The catalog `POST /me/switch-store` handler previously called `updateSession(kv, user.jti, ...)`. This is wrong after refresh rotation:

- `jti` is the shared login-family revocation id.
- `sessionId` is the SHA-256 key id for the current access credential.
- Initial login may use the same value for both, masking the bug.
- Refresh creates a new token-specific `sessionId` while deliberately preserving `jti`.
- `updateSession` accepts the token-specific `sessionId`; passing the family id can target a missing Redis key and leave the outlet scope unchanged after a refreshed session.

The follow-up branch changes the handler to update `user.sessionId` and fail closed if the active session id or Redis adapter is unavailable. It adds a route regression test with deliberately different `sessionId` and `jti` values, proving the rotated access record changes and the family key is not used.

A second defect in the same handler was fixed: it read `req.cookies` even though the monolith parses cookies locally and does not install `cookie-parser`, then appended `faltu_session` even when no raw cookie token was available. That could emit an empty cookie and shadow a valid development session. The handler now never rewrites cookies; cookie-authenticated callers keep the existing HttpOnly cookie and receive no `token` field, while bearer callers receive the same token. API-client types and all web/mobile switch call sites now treat `token` as optional and refresh the `/me` store context after switching.

The added cookie-route regression verifies that an outlet switch response does not set a cookie and that the session row is updated. It does not replace a full browser-cookie integration test. Documentation now describes outlet switching as an in-place scope update, not token minting.

This fix is **not merged yet** and its test has not been executed. Review the actual branch diff and confirm it against the current master before merge.

## 4. Remaining gaps and release risk

| Priority | Gap | Required control / exit condition |
|---|---|---|
| P0 for OTP production launch | Production SMS delivery, provider health and spend limits cannot be verified from repository source. The global 200/hour value is documented as a demo ceiling. | Configure the real provider; verify delivery and failure behavior end-to-end; set provider-aligned per-phone, per-IP and global budgets, alerts and abuse response. |
| P1 for dispatch | A provisioned `User(role='rider')` is not proof of an approved rider. OTP is not a KYC or eligibility gate. | Persist application/review/approval/suspension state and gate every online, offer and assignment entry point on current eligibility. Reconcile existing riders and active assignments before enforcement. |
| P1 for staff operations | Trusted staff invitations/provisioning and end-to-end onboarding are incomplete or uneven across apps. | Use invitation-bound, admin/owner-authorized provisioning; never let a client role hint or demo seed grant operational access. |
| P1 for privileged operations | Admin, refunds, payouts, role changes and dispatch overrides lack a complete backend-enforced step-up/MFA barrier. | Implement a reviewed step-up mechanism, short validity, action binding and durable audit events; keep sensitive routes disabled or tightly restricted until then. |
| P2 identity model | `User.role` is one role per phone. A person cannot independently hold several organizational memberships under the current model. | Separate person identity from role and tenant/store memberships before multi-role support. |
| P2 session lifecycle | Complete active-device inventory, individual session revocation and session-risk UX are not yet established across all clients. | Define device/session metadata, privacy limits, per-device revocation and user-facing recovery behavior. |
| P1 verification | Browser cookie/CSRF, mobile process restart, account switching, offline logout/replay and physical low-end Android paths still need exact-head tests. | Run browser, backend integration and real Android tests on the exact candidate SHA. |
| P1 authorization assurance | A full mounted-route × role × resource × ownership denial matrix is not demonstrated by auth login tests alone. | Maintain the matrix and exercise negative cross-user, cross-store, revoked, suspended and stale-role requests. |

## 5. Verification status

- PR #276 was merged, but merge status is not a test result.
- For the inspected current-master SHA `176a4eb9ed4a7ae9dc2c6829425e8d4dfe89b2c7`, the GitHub connector returned no attached combined statuses and no associated workflow runs. This does not demonstrate a pass or a failure.
- The current follow-up branch has code and a regression test authored; no shell, Vitest, Prisma/Postgres, Redis, browser or Android execution has been performed from this environment.
- Do not mark tests passed until step logs on the exact branch head show the relevant test/build commands actually executed.

Required local/runner verification for the follow-up branch:

```bash
pnpm --filter @faltu/modules/catalog vitest run src/routes.auth.test.ts
pnpm --filter @faltu/utils vitest run src/auth.test.ts
pnpm --filter @faltu/monolith vitest run src/cookies.test.ts src/auth-account.test.ts src/auth-otp.test.ts src/auth-refresh.integration.test.ts
pnpm --filter @faltu/modules/catalog build
pnpm --filter @faltu/monolith build
pnpm verify
```

Also verify browser cookie CSRF and refresh, then Android session restore, refresh, logout, account switching and offline recovery. Run the full Postgres/Redis integration environment. Record the exact SHA and step logs.

## 6. Release position

- **Buyer/partner OTP:** core source flow exists; production SMS delivery and exact-head verification remain release gates.
- **Store staff:** active Staff assignments are checked server-side; trusted provisioning and complete onboarding need further work.
- **Rider dispatch:** never infer approval or eligibility from OTP or `User.role`.
- **Admin/financial operations:** keep sensitive operations restricted until MFA/step-up and trusted provisioning are enforced and tested.
- **Overall:** authentication is not fully production-ready. Phase 1 improvements are merged; the outlet-switch correction is in a separate review branch; provider and runtime gates remain open.
