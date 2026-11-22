# Faltu Authentication Audit

**Current review date:** 2026-11-20  
**Inspected master:** `176a4eb9ed4a7ae9dc2c6829425e8d4dfe89b2c7`  
**Status:** Source reconciliation complete; exact-head runtime verification remains blocked.  
**Canonical guides:** [Authentication](docs/AUTHENTICATION.md) · [Authorization](docs/AUTHORIZATION.md).

> This document supersedes the historical statements below in earlier revisions that described PR #276 as unmerged. PR #276 is merged. Its merge does not prove that the current production deployment or every client has been verified.

## 1. Current authentication architecture

Faltu uses phone OTP and opaque Redis-backed sessions for end-user authentication. It does not use Firebase Authentication or JWT access tokens for this flow.

- Six-digit phone OTP challenges are stored as HMAC-SHA256 digests keyed by `OTP_HMAC_SECRET`, with a five-minute Redis TTL and atomic single-use consumption.
- Successful verification issues a random 32-byte base64url opaque access credential. Redis stores a session record indexed by the credential's SHA-256 digest; the raw access credential is returned to the client once.
- Access sessions default to 24 hours. Refresh credentials are opaque, single-use and valid for seven days; rotation is atomic and preserves the login-family revocation identifier.
- New refresh records bind the role at issuance. Refresh checks the current database role and rejects missing or mismatched issuance roles.
- Logout revokes the login family and consumes the presented refresh credential.
- Browser clients use HttpOnly session/refresh cookies and a separate CSRF token cookie. Native clients use bearer credentials; secure-storage behavior must be verified per app and platform.
- Authenticated requests check revocation and current account state. The database role must match the role in the session. Store-scoped roles require an active persisted Staff assignment; partner sessions require current database ownership of the selected outlet.
- CSRF exemption is based on a successfully resolved bearer-authentication source, not the mere presence of an Authorization header.

The access credential is a bearer secret, not a self-authenticating JWT. OTP proves control of a phone number only; it does not prove rider identity, KYC approval, partner ownership, staff approval or eligibility to perform privileged operations.

## 2. Merged hardening — PR #276

PR [#276](https://github.com/mbaliram00-wq/faltu-project/pull/276) was merged into master on 2026-11-17 (merge commit `7d963d9c251c0b4160e6e64d59fdd3cebd278464`).

| Finding | Source-level remediation |
|---|---|
| Any Authorization header could bypass cookie CSRF, including Basic or malformed/empty Bearer | The middleware marks the authentication source only after a valid opaque bearer session resolves. Cookie authentication is marked separately; CSRF exemption is limited to the server-recorded bearer source. |
| Session role could remain valid after the database role changed | The account guard compares the current database role with the session role and denies/revokes mismatched sessions. |
| Refresh could issue a successor after a role change | Refresh records bind the role at issuance; missing or mismatched roles are rejected. |
| Authentication docs incorrectly described opaque tokens as JWTs | Canonical authentication references were corrected. |

**Migration consideration:** pre-upgrade refresh rows without a role-at-issuance value are rejected. Affected users must complete OTP sign-in once after rollout. Verify deployment timing and OTP provider capacity before rollout.

## 3. Pending authentication follow-up — PR #277

PR [#277](https://github.com/mbaliram00-wq/faltu-project/pull/277) is still an open draft and is not part of master.

The branch addresses outlet switching after refresh rotation:
- It updates the token-specific `sessionId`, not the shared login-family `jti`.
- It avoids rewriting browser cookies when the raw cookie credential is not available.
- It refreshes the client outlet context after a successful switch.

The route regression tests are authored but have not been confirmed passing. Review the branch against current master, execute focused unit/integration tests, and verify browser-cookie and native bearer flows before merging.

## 4. Remaining security and release gaps

| Priority | Gap | Required release control |
|---|---|---|
| P0 — rider dispatch | A rider role is not evidence of approved worker eligibility. The current schema does not provide a complete persisted rider application/approval lifecycle. | Resolve [#98](https://github.com/mbaliram00-wq/faltu-project/issues/98) with approved Legal/Operations policy, reviewer authority, durable lifecycle, existing-rider reconciliation and safe active-delivery rollout. Enforce one server-side policy at every dispatch entry point. |
| P0 — identity evidence | There is no dedicated private KYC evidence workflow. The generic public image endpoint is not an approved KYC repository. | Resolve [#99](https://github.com/mbaliram00-wq/faltu-project/issues/99): private storage, least-privilege applicant/reviewer access, encryption, short-lived access, audit, retention/deletion and Privacy approval before collection. Do not collect raw Aadhaar by default. |
| P0 — payout destinations | The payout path rejects caller-supplied `razorpayFundAccountId`; the route is ledger-only and PSP payout execution is disabled. A verified beneficiary registry is not implemented. | Resolve [#31](https://github.com/mbaliram00-wq/faltu-project/issues/31) with server-managed beneficiary ownership/verification, account-change review and negative tests. Keep live transfers disabled. |
| P1 — OTP delivery | Repository source does not prove a production SMS provider, delivery receipts, spend ceilings or abuse alerting are configured and healthy. | Verify provider delivery and failure behavior end-to-end; approve per-phone, per-IP and global budgets, pricing and alerts. |
| P1 — trusted provisioning | Seed or mint-token workflows are not production staff/rider provisioning. | Use trusted, audited, invitation/approval-bound provisioning. OTP must not grant an operational role. |
| P1 — privileged step-up | Complete backend-enforced MFA/step-up and durable audit coverage for refunds, payouts, role changes and dispatch overrides is not established. | Keep high-impact routes disabled or restricted until a reviewed step-up design and tests are in place. |
| P2 — identity/session model | `User.role` is a single role; active-session inventory and per-device revocation UX are incomplete. | Design multi-membership and session-management changes only when required by supported workflows. |

## 5. Verification status — 2026-11-20

The latest inspected retry of PR #283's CI, Mobile CI and Security workflows did not execute project steps:

| Workflow | Run | Result |
|---|---:|---|
| CI | [44519389320](https://github.com/mbaliram00-wq/faltu-project/actions/runs/44519389320) | Retry accepted; gate/integration/Docker/aggregate jobs have empty step lists; logs return `BlobNotFound`. |
| Mobile CI | [44519389435](https://github.com/mbaliram00-wq/faltu-project/actions/runs/44519389435) | Retry accepted; mobile typecheck/test and native build jobs have empty step lists; logs return `BlobNotFound`. |
| Security | [44519389353](https://github.com/mbaliram00-wq/faltu-project/actions/runs/44519389353) | Retry accepted; dependency review, dependency audit, secret scan and container scan have empty step lists; logs return `BlobNotFound`. |

These are runner/startup failures, not source test failures and not passes. No pnpm install, test, typecheck, lint, build, database migration, dependency scan or Android build is evidenced by these attempts.

GitHub currently reports `master.protected = false`. The available integration cannot change or inspect the required repository Actions/billing settings, and the branch-protection API read returned 403. Owner action is required under [#54](https://github.com/mbaliram00-wq/faltu-project/issues/54) and [#154](https://github.com/mbaliram00-wq/faltu-project/issues/154).

This was a GitHub source/metadata review. No local package commands, PostgreSQL/Redis integration tests, browser automation, production SMS delivery or physical-device tests were run.

## 6. Release position

- Buyer/partner authentication: source implementation exists; production provider health and current exact-head verification are still release gates.
- Staff/store operations: database-backed assignment checks exist; trusted provisioning remains incomplete.
- Rider dispatch: do not treat OTP or `role=rider` as eligibility approval.
- Identity evidence: do not collect KYC documents until the private storage/privacy gate is approved.
- Admin/financial operations: keep high-impact actions restricted; live PSP payouts remain disabled.
- Overall authentication: **not fully production-ready**.
