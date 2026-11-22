# Faltu Authentication Test Matrix

This matrix describes required auth acceptance coverage. A test file or authored test is not evidence of a passing test. Record the exact commit SHA, command, exit code and CI/local logs for every completed run.

## Authentication mechanism

- [ ] Valid phone + OTP issues an **opaque access credential** (not a JWT).
- [ ] OTP challenge is single-use; parallel verification cannot consume it twice.
- [ ] Expired, incorrect, malformed and reused OTPs are rejected.
- [ ] Phone normalization is consistent across challenge, verification and account lookup.
- [ ] Per-phone, per-IP and global OTP limits are enforced and observable.
- [ ] Missing production SMS provider or provider failure is reported as failure, never as a successful delivery.

## Session and refresh

- [ ] Access credential is stored server-side only as a digest/index; raw bearer is not logged.
- [ ] Refresh credential rotates once and rejects replay.
- [ ] Refresh rejects missing or mismatched role-at-issuance data.
- [ ] Database role change invalidates stale sessions and revokes the login family.
- [ ] Logout revokes all sessions in the login family.
- [ ] Expired, revoked and disabled sessions are rejected.
- [ ] App restart/session restore works with the supported secure-storage strategy for each native app.
- [ ] Account switching and offline logout replay cannot restore a stale session.

## Browser cookie and CSRF

- [ ] Valid cookie session requires the CSRF token on unsafe methods.
- [ ] Arbitrary Authorization headers, Basic auth, empty Bearer and malformed Bearer do not bypass cookie CSRF.
- [ ] A successfully resolved opaque bearer session follows the documented bearer CSRF policy.
- [ ] Production cookies use the reviewed HttpOnly, Secure, SameSite and Path attributes.
- [ ] Refresh rotation does not shadow a valid browser cookie with an empty/stale cookie.

## Authorization and tenant scope

- [ ] Current database role must match the authenticated session role.
- [ ] Store-scoped staff access requires an active Staff row for the selected store.
- [ ] Partner access requires persisted ownership of the selected outlet.
- [ ] Cross-store reads and writes are denied for partner/manager roles.
- [ ] Missing authorization dependencies fail closed.
- [ ] Buyer/rider identities cannot self-provision staff, partner, admin or finance privileges.
- [ ] Rider role alone does not authorize dispatch availability or offer acceptance; reviewed eligibility is required before enabling the lifecycle.

## WebSocket and device tokens

- [ ] WebSocket auth credential is not placed in a URL or emitted in logs.
- [ ] Connected clients lose access after session revocation, role change or Staff/partner entitlement removal within the measured policy window.
- [ ] Push token ownership is fenced across account switches and stale logout requests.

## Test files visible in the inspected source tree

- `apps/backend/monolith/src/auth-otp.test.ts`
- `apps/backend/monolith/src/auth-otp.integration.test.ts`
- `apps/backend/monolith/src/auth-refresh.integration.test.ts`
- `apps/backend/monolith/src/auth-account.test.ts`
- `apps/backend/monolith/src/auth-revoke.test.ts`
- `apps/backend/monolith/src/cookies.test.ts`
- `apps/backend/monolith/src/auth-partner.test.ts`
- `apps/backend/monolith/src/auth-partner.integration.test.ts`
- `apps/backend/ws-gateway/src/authorization.test.ts`
- `apps/backend/ws-gateway/src/entitlements.integration.test.ts`

The presence of these files does not certify that they pass on current master. Current GitHub workflow attempts inspected on 2026-11-20 terminated with empty step lists and unavailable logs. Execute the focused tests and full verification against the exact release candidate after runner allocation is restored.

## Review evidence

| Field | Value |
|---|---|
| Reviewed master SHA | `176a4eb9ed4a7ae9dc2c6829425e8d4dfe89b2c7` |
| Auth hardening PR | [#276](https://github.com/mbaliram00-wq/faltu-project/pull/276), merged |
| Outlet-switch follow-up | [#277](https://github.com/mbaliram00-wq/faltu-project/pull/277), draft / unverified |
| CI runner blocker | [#54](https://github.com/mbaliram00-wq/faltu-project/issues/54) |
| Branch protection | [#154](https://github.com/mbaliram00-wq/faltu-project/issues/154), master currently unprotected |

