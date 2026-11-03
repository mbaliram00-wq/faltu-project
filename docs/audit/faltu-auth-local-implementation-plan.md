# Faltu Authentication — Local Implementation Plan

**Status:** Planned  
**Date:** 2026-10-28  
**Owner:** Authentication / security audit  
**Source of truth:** Code first, then `docs/AUTHENTICATION.md`, `docs/SECURITY.md`, `docs/AUTHORIZATION.md`, `docs/API.md`, `docs/IMPLEMENTATION_STATUS.md`, `FALTU_AUTH_AUDIT.md`, `FALTU_AUTH_RELEASE_READINESS.md`

## 0. Scope and method

This plan is the output of the local audit phase. It does **not** modify application code. It records verified architecture, gaps, proposed UI/UX work, and verification commands. Facts are taken from source code and in-repo documentation; inferences are labelled; unknowns are listed rather than filled in.

Public evidence used for Swiggy parity is limited to already-cited public sources in `docs/audit/swiggy-partner-auth-evidence.md` (App Store / APKMirror / partner walkthrough). No Swiggy API, backend mechanism, branding, asset, or proprietary code is copied.

## 1. Verified architecture and exact source paths

### 1.1 Backend authentication core

| Concern | Verified implementation | Source path |
|---|---|---|
| Opaque session token | Random 32-byte base64url token, SHA-256 session id, Redis `faltu:auth:session:<id>`, 24h TTL | `packages/utils/src/auth.ts` (`createSession`, `resolveSession`, `revokeSession`) |
| Express auth | `expressAuth` (Bearer), `attachCookieAuth` (HttpOnly cookie), `requireAuth`, `requireRole`, `requireUnrestricted` | `packages/utils/src/auth.ts` |
| OTP hashing | HMAC-SHA256 keyed by `OTP_HMAC_SECRET`; no plaintext OTP storage | `apps/backend/monolith/src/auth-otp.ts` (`hashOtp`, `otpHmacSecret` in `packages/utils/src/auth.ts`) |
| OTP consume | Atomic Lua `OTP_CONSUME_SCRIPT`: `0` missing, `1` mismatch, `2` consumed | `apps/backend/monolith/src/auth-otp.ts` |
| Refresh token | 7-day opaque token, atomic Lua consume + deny-list check, rotation, replay detection | `apps/backend/monolith/src/auth-otp.ts` (`REFRESH_CONSUME_SCRIPT`, `verifyRefreshToken`) |
| Revocation | Session deny-list `faltu:auth:revoked:<jti>`, 7-day TTL; logout consumes refresh token | `apps/backend/monolith/src/auth-revoke.ts`, `/auth/logout` in `apps/backend/monolith/src/server.ts` |
| Phone identity | Canonical E.164 via `toPhoneE164`; legacy bare-digit lookup compatibility only | `packages/utils/src/phone.ts`, `apps/backend/monolith/src/auth-otp.ts` (`normalizePhone`, `legacyPhoneVariants`) |
| OTP identity decision | `decideOtpIdentity`: no buyer insert for staff/partner hint; disabled account refused | `packages/utils/src/auth.ts` (exported from `auth-otp.ts` usage), `apps/backend/monolith/src/server.ts` |
| Staff/store scope | `classifyStaffAssignment`; active `Staff` row required for store-scoped roles; partner ownership checked in DB | `packages/utils/src/auth.ts`, `apps/backend/monolith/src/server.ts` (`staffRowsFor`, `accountStatusGuard`) |
| Account status | `accountStatusGuard` on every authenticated request except logout | `apps/backend/monolith/src/server.ts` |
| Browser cookies / CSRF | HttpOnly `faltu_session`, non-HttpOnly `faltu_csrf`, HttpOnly refresh `faltu_refresh` path `/auth`, `SameSite=Strict`, `Secure` in production; double-submit CSRF | `apps/backend/monolith/src/cookies.ts`, `packages/utils/src/login-otp.ts` (`readCsrfHeader`, `restoreBrowserSession`) |
| Dev login | Disabled unless `NODE_ENV=development` and `AUTH_DEV_LOGIN=1`; test/staging/production fail closed; role must match DB row; store hint verified | `apps/backend/monolith/src/auth-otp.ts` (`devLoginEnabled`), `apps/backend/monolith/src/server.ts` |
| Partner registration | Staged Redis pending registration, admin approval gate, outlet list/switch | `apps/backend/monolith/src/auth-partner.ts`, `docs/AUTHENTICATION.md` §3 |
| WebSocket auth | Token via `faltu-auth` subprotocol, not URL | `FALTU_AUTH_RELEASE_READINESS.md` §2; `apps/backend/ws-gateway/*` |

### 1.2 Client surfaces

| App / surface | Verified auth implementation | Source path |
|---|---|---|
| Buyer mobile | Phone + OTP screen, secure session provider, `expo-secure-store`, server policy, dev login gated | `apps/buyer-mobile/src/screens/AuthScreen.tsx`, `apps/buyer-mobile/src/state/SecureAuthProvider.tsx` |
| Buyer web React | Phone + OTP login page, server policy, `applySession`, CSRF restore | `apps/buyer-web/src/components/LoginPage.tsx`, `apps/buyer-web/src/state/store.ts` |
| Buyer web vanilla | Cookie auth, `restoreBrowserSession`, logout with CSRF | `apps/buyer-web/src/main.ts` |
| Restaurant partner mobile | Phone + OTP, partner registration UI, dev token paste | `apps/restaurant-mobile/src/auth-screen.tsx`, `apps/restaurant-mobile/App.tsx`, `apps/restaurant-mobile/src/auth-copy.ts` |
| Dark-store mobile | Phone OTP with `acceptRoles: ['partner','manager']`, unassigned handling, secure storage migration | `apps/dark-store-mobile/App.tsx` |
| Picker mobile | Phone OTP with `acceptRoles: ['picker','packer']`, in-memory token only | `apps/picker-mobile/App.tsx` |
| Rider mobile | Phone OTP `role=rider`, online/offer flow is separate from OTP success | `apps/delivery-mobile/src/screens.tsx`, `apps/delivery-mobile/src/phone.ts` |
| Rider web | Phone-first auth and browser session restore | `apps/rider-web/src/main.ts` |
| Support web | Phone + OTP login, dev-only paste JWT | `apps/support-web/src/main.ts` |
| Admin/manager/supplier web | Browser session restore and cookie auth | `apps/admin-web/src/main.ts`, `apps/manager-web/src/main.ts`, `apps/supplier-web/src/main.ts` |

### 1.3 Tests and verification assets

- Backend unit/integration: `apps/backend/monolith/src/auth-otp.test.ts`, `auth-partner.test.ts`, `auth-revoke.test.ts`, `auth-account.test.ts`, `auth-otp.integration.test.ts`, `auth-partner.integration.test.ts`, `auth-refresh.integration.test.ts`, `cookies.test.ts`
- Utils: `packages/utils/src/auth.test.ts`, `packages/utils/src/phone.test.ts` (if present), `packages/utils/src/env.test.ts`
- Mobile: `apps/buyer-mobile/src/state/SecureAuthProvider.test.tsx`, `apps/restaurant-mobile/src/auth-screen.test.ts`, `apps/restaurant-mobile/src/authz.test.ts`
- Web/API: `apps/buyer-web` tests and `packages/api-client` tests
- Audit evidence: `docs/audit/swiggy-partner-auth-evidence.md`, `FALTU_AUTH_AUDIT.md`, `FALTU_AUTH_RELEASE_READINESS.md`

## 2. Severity-ranked findings

### P0 — block release or require explicit production decision

1. **SMS delivery response was not tied to webhook acceptance.**  
   Evidence: the previous `sendOtpSms()` ignored HTTP status, caught network failures and allowed both OTP routes to return success.  
   Impact: clients could believe an OTP was sent when the webhook rejected or could not accept the request.  
   Remediation: implemented on branch `fix/auth-sms-delivery-fail-closed-20261103` (pending CI): production configuration is preflighted before OTP issuance; only a 2xx webhook response is accepted; non-2xx and transport failures map to 502; missing production configuration maps to 503; an undelivered challenge is removed. Development/test retain the masked console fallback. A 2xx response confirms webhook acceptance only, not downstream carrier delivery.

2. **No production SMS provider is configured in the current environment.**  
   Evidence: `SMS_WEBHOOK_URL` optional in `sendOtpSms()`; release readiness lists “SMS provider not configured.”  
   Impact: production OTP delivery is unavailable.  
   Remediation: configure and verify a provider before any production traffic; keep dev console path disabled in production.

3. **Privileged operations remain intentionally blocked.**  
   Evidence: `FALTU_AUTH_RELEASE_READINESS.md` §7; no TOTP/MFA implementation; `requireUnrestricted` exists but step-up controls are not implemented.  
   Impact: refunds, payouts, role changes, dispatch overrides must remain disabled or non-production.  
   Remediation: do not enable privileged routes until a genuine MFA/step-up mechanism exists.

### P1 — important, should be fixed before broad rollout

4. **Partner auth UI hardcodes OTP length instead of fully using server policy.**  
   Evidence: `apps/restaurant-mobile/src/auth-screen.tsx` uses `maxLength={6}` and `code.trim().length >= 6`, while policy is passed as `policy.otpLength`.  
   Impact: if server policy changes, UI can reject valid codes or accept too few.  
   Remediation: drive all OTP input limits and validation from `policy.otpLength`.

5. **Terms/privacy controls are not real links.**  
   Evidence: buyer mobile `AuthScreen.tsx` renders plain text “By continuing, you agree…”; partner screen renders non-link terms text.  
   Impact: legal links are non-functional or misleading.  
   Remediation: link only to routes/URLs that already exist and are verified; otherwise remove the claim.

6. **Picker mobile does not persist the session.**  
   Evidence: release readiness says `picker-mobile` uses in-memory only.  
   Impact: app restart forces re-authentication and can interrupt store work.  
   Remediation: migrate to the existing secure session provider/native secure storage, or document why in-memory is required.

7. **Dark-store and picker auth states are only partially represented.**  
   Evidence: dark-store shows a warning when `session.storeId` is missing; picker throws `UNASSIGNED_STORE` after verify. There is no dedicated blocked/pending/support state.  
   Impact: operators see generic failures rather than actionable states.  
   Remediation: add explicit blocked, unassigned, inactive, pending-review, and support-path states.

8. **Buyer mobile does not surface OTP expiry as a live countdown.**  
   Evidence: `AuthScreen.tsx` stores `otpLength` and cooldown, but `policy.expiresIn` is not displayed.  
   Impact: users cannot see when the code expires.  
   Remediation: display server-driven expiry and resend cooldown; keep all timing server-derived.

9. **Buyer web login lacks masked destination and expiry messaging.**  
   Evidence: `apps/buyer-web/src/components/LoginPage.tsx` shows `+91 {phone}` and resend countdown, but no expiry or remaining attempts.  
   Impact: inconsistent UX and weaker throttling feedback.  
   Remediation: align with mobile and server policy.

10. **Partner application states are not fully represented in the client.**  
    Evidence: backend supports pending/approved/rejected/suspended through store approval and `accountStatusGuard`; client screens mainly handle generic errors.  
    Impact: applicants cannot distinguish submission review from access denial.  
    Remediation: map backend errors and store `approvedAt`/status to explicit UI states.

11. **Wrong-role recovery path is generic.**  
    Evidence: backend returns `ROLE_MISMATCH`; clients display the message but do not provide a support path.  
    Impact: users with a phone registered under another role may be stuck.  
    Remediation: add a safe support/recovery CTA that does not reveal account details.

12. **Global OTP cap is a demo ceiling.**  
    Evidence: `GLOBAL_SEND_MAX = 200` in `apps/backend/monolith/src/auth-otp.ts`; release readiness calls it a demo ceiling.  
    Impact: not a carrier/SMS contract budget.  
    Remediation: replace with provider-specific spend controls before production.

### P2 — polish, coverage, or deferred

13. **Buyer mobile network/offline recovery is implicit.**  
    Evidence: errors are shown, but there is no explicit retry/backoff/offline state beyond form re-submission.  
    Remediation: add network-failure and retry states without changing API contracts.

14. **Buyer web paste and autofill are browser-default only.**  
    Evidence: `LoginPage.tsx` uses `inputMode="numeric"` and `autoComplete="one-time-code"` but no OTP-specific paste handling.  
    Remediation: add robust paste handling and preserve intended destination/cart state.

15. **Rider eligibility and document review flows are not separate auth concerns in the UI.**  
    Evidence: rider auth uses OTP, but online status and offer acceptance are governed elsewhere; release docs say no fabrication/bypass.  
    Remediation: keep OTP success distinct from approval/eligibility and display blocked states.

16. **Test coverage gaps remain for UI/UX states.**  
    Evidence: existing tests focus on backend auth and secure storage; browser/device verification is documented as not run.  
    Remediation: add tests listed in §7.

## 3. Proposed UI/UX flows

### 3.1 Buyer mobile

Phone screen:
- Country code `+91`, 10-digit numeric input, paste support, native autocomplete (`tel`/`sms-otp`).
- Inline validation; Continue disabled until exactly 10 digits.
- Loading indicator; no duplicate request while in flight.
- Network failure message with retry; no token logging.

OTP screen:
- Six-digit presentation driven by `policy.otpLength`.
- Masked destination phone (`+91 98****210` or existing masked form).
- Edit/change number.
- Server-driven resend cooldown and expiry/remaining attempts.
- Handle `OTP_INVALID`, expired, exhausted, throttled, provider failure.
- Preserve cart/intended destination through `SecureAuthProvider` and existing navigation.

### 3.2 Buyer web

- Reuse `LoginPage.tsx` and `restoreBrowserSession`.
- Add masked destination, expiry/remaining attempts, resend cooldown.
- Keep cookie + CSRF flow; never persist bearer in `localStorage`.
- Preserve `next` path via `safeNextPath`.
- Cart remains in `sessionStorage` and is not cleared by auth.

### 3.3 Restaurant partner

Existing partner:
1. Enter registered phone.
2. Request OTP.
3. Verify OTP.
4. Resolve outlets from server.
5. Open dashboard or outlet selector; switch store through `/me/switch-store`.

New application:
1. Separate registration form collecting only backend-supported fields: name, phone, restaurant name, location, cuisine, state.
2. Submit → pending state.
3. OTP verification creates unapproved store.
4. Show pending approval, approved, rejected, suspended states.
5. No self-approval; admin approval required.

Wrong role:
- Show safe recovery/support path without revealing whether the phone belongs to another role beyond the backend message.

### 3.4 Dark-store and picker

- Authenticate provisioned identity only.
- Resolve active assignment and store scope from server.
- Block with clear state if no active assignment.
- Never create staff access from OTP.
- Prevent cross-store access by client parameter modification; server ownership remains authoritative.
- Handle inactive account, offline, retry, session expiry.

### 3.5 Rider

- Separate application, phone verification, document review, approval, and delivery eligibility.
- OTP success does not grant online status or offer acceptance.
- Handle denied location permission, GPS disabled, no fix, weak connectivity, expired session.
- Preserve dispatch/order contracts; no fabricated assignments.

### 3.6 Support and admin

- Support web keeps phone + OTP and dev-only paste JWT.
- Admin/manager/supplier web use cookie session restore.
- Privileged operations remain blocked without MFA/step-up.

## 4. Files that need changes and files that must remain untouched

### 4.1 Likely changes (future implementation phase)

Backend:
- `apps/backend/monolith/src/server.ts` (`sendOtpSms`, `/auth/otp/*`, provider result handling)
- `apps/backend/monolith/src/auth-otp.ts` (provider result abstraction, limits)
- `apps/backend/monolith/src/auth-partner.ts` (application status mapping if needed)
- `apps/backend/monolith/src/cookies.ts` (only if cookie policy changes are separately approved)
- `docs/API.md`, `docs/openapi.yml`, `docs/AUTHENTICATION.md`, `docs/SECURITY.md`

Buyer:
- `apps/buyer-mobile/src/screens/AuthScreen.tsx`
- `apps/buyer-mobile/src/state/SecureAuthProvider.tsx`
- `apps/buyer-web/src/components/LoginPage.tsx`
- `apps/buyer-web/src/main.ts` (session restore/logout only)

Partner:
- `apps/restaurant-mobile/src/auth-screen.tsx`
- `apps/restaurant-mobile/App.tsx`
- `apps/restaurant-mobile/src/auth-copy.ts`
- `apps/restaurant-web/src/login.ts` and `main.ts`

Staff/rider:
- `apps/dark-store-mobile/App.tsx`
- `apps/picker-mobile/App.tsx`
- `apps/delivery-mobile/src/screens.tsx`
- `apps/delivery-mobile/src/phone.ts`
- `apps/rider-web/src/main.ts`

Shared:
- `packages/utils/src/login-otp.ts`
- `packages/utils/src/phone.ts`
- `packages/utils/src/auth.ts` (only with reviewed security change)

Tests:
- Files listed in §7.

### 4.2 Must remain untouched unless a separately reviewed change is approved

- Order state machine and transitions: `packages/modules/order/src/state-machine.ts`
- Payment checkout/confirm/refund internals: `packages/modules/payment/*`
- Dispatch assignment/offer internals: `packages/modules/dispatch/*`
- Inventory service internals except auth-adjacent route guards
- Prisma schema/migrations (`packages/db/prisma/schema.prisma`) unless a documented migration is approved
- Backend authorization policy (`requireRole`, ownership checks) must not be weakened
- Production/dev-login guard logic must not be relaxed
- Existing API request/response contracts must remain compatible

## 5. Dependency and migration risks

- No new dependencies are recommended for this plan. Reuse existing `@faltu/utils`, Expo secure storage, React Native primitives, and browser APIs.
- `expo-secure-store` requires native rebuilds for mobile changes.
- Provider configuration (`SMS_WEBHOOK_URL`, `OTP_HMAC_SECRET`) is an environment/deployment risk, not a code dependency.
- Phone canonicalization has legacy bare-digit rows; do not auto-merge accounts.
- Browser cookie auth depends on CSRF double-submit; native clients remain bearer-based.
- Picker mobile in-memory-only session is a UX/security trade-off and needs an explicit decision.
- Privileged routes must stay disabled until MFA/step-up exists.

## 6. Phased implementation plan

### Phase 1 — Audit and plan (this document)

Acceptance criteria:
- Plan exists at `docs/audit/faltu-auth-local-implementation-plan.md`.
- No application code modified.
- Source paths and tests referenced are real.

### Phase 2 — Buyer authentication UX

Acceptance criteria:
- Phone and OTP flows meet requirements in §3.1 and §3.2.
- OTP length, expiry, resend, remaining attempts are server-driven.
- No tokens in AsyncStorage/localStorage.
- Targeted tests pass.

### Phase 3 — Partner authentication and application states

Acceptance criteria:
- Existing partner login and new application flows separated.
- Pending/approved/rejected/suspended states represented.
- Server remains authoritative for role/store ownership.
- Unauthorized outlet selection rejected.

### Phase 4 — Staff and rider authentication

Acceptance criteria:
- Provisioned identity only; no OTP-created staff/rider access.
- Store scope enforced server-side.
- Blocked states and location failures handled.
- No dispatch/order contract changes.

### Phase 5 — Security hardening

Acceptance criteria:
- Provider failure no longer reported as successful delivery.
- Rate limits and global SMS cap reviewed against provider contract.
- Refresh replay/logout races remain covered by integration tests.
- CSRF and secure storage verified.

### Phase 6 — Integration and release verification

Acceptance criteria:
- Full diff reviewed for unrelated changes.
- Lint, unit, integration, TypeScript, and builds run with recorded results.
- Browser/device verification recorded only if actually performed.
- Release decision recorded separately for buyer/partner, staff/rider, and privileged admin.

## 7. Test commands and expected verification evidence

Targeted backend:

```bash
pnpm --filter @faltu/monolith vitest run src/auth-otp.test.ts src/auth-partner.test.ts src/auth-revoke.test.ts src/auth-account.test.ts src/cookies.test.ts
pnpm --filter @faltu/monolith vitest run src/auth-otp.integration.test.ts src/auth-partner.integration.test.ts src/auth-refresh.integration.test.ts
```

Utils:

```bash
pnpm --filter @faltu/utils vitest run
```

Workspace and contract:

```bash
pnpm check:monorepo
pnpm check:api-contract
pnpm check:env-docs
pnpm check:docs
```

Apps:

```bash
pnpm --filter @faltu/buyer-mobile tsc --noEmit
pnpm --filter @faltu/restaurant-mobile tsc --noEmit
pnpm --filter @faltu/dark-store-mobile tsc --noEmit
pnpm --filter @faltu/buyer-web build
pnpm --filter @faltu/restaurant-web build
```

Full gate (only when all targeted checks pass):

```bash
pnpm verify
```

Expected evidence:
- Passing targeted auth tests with counts.
- No TypeScript errors in touched apps.
- No API contract or env-doc failures.
- No secret/OTP/token/phone leakage in logs.
- Browser/device verification only recorded if actually executed; otherwise explicitly marked not run.

## 8. Unresolved questions / unknowns

- Whether a production SMS provider contract and spend cap exist.
- Whether terms and privacy routes are valid in every client app.
- Whether picker mobile should persist sessions or remain in-memory.
- Whether partner rejection reasons are returned by an existing endpoint or must be added later.
- Whether rider document review endpoints already exist or remain planned.

---

This plan is intentionally conservative: it reuses the existing server-driven OTP/session architecture and does not propose replacing JWT, cookies, or secure storage. Any change to backend authorization policy, schema, or privileged route enablement requires a separate reviewed change.