# Faltu Authentication — Release Readiness Report

**Date:** 2026-10-28
**Status:** Conditionally ready for buyer/partner traffic. Privileged operations blocked.

## 1. Verified findings

### Authentication mechanism
- Random opaque access session (24h default, Redis-backed) + phone OTP (6-digit, HMAC-SHA256, 5-min TTL, Redis).
- No Firebase, no passkeys, no MFA, no OAuth.
- Refresh: single-use 7-day opaque token, rotated on every call, atomic consume via Lua.
- Logout: server-side session revocation via Redis deny-list (`faltu:auth:revoked:<jti>`), 7-day TTL.
- Browser: HttpOnly `__Host-faltu_session` in production (legacy `faltu_session` in development/test) + non-HttpOnly `faltu_csrf` + HttpOnly `faltu_refresh` (`Path=/auth`), with `SameSite=Strict`, `Secure` in production and CSRF double-submit.

### Authorization
- Session `role`: buyer, admin, support, supplier, partner, picker, packer, rider, kitchen, manager; role authority is checked against the current database account.
- Store-scoped roles (picker, packer, kitchen, manager, supplier) require active `Staff` row.
- Partner ownership verified against `Store.partnerId` in DB, not a client-supplied store claim.
- Order access: `canAccessOrderSecure` checks `Staff` for store-scoped roles.
- `accountStatusGuard` runs on every authenticated request: checks `User.deletedAt`, active `Staff`, partner store ownership.

### OTP abuse controls
- Per-phone: 5 sends/hour, 5 verifies/15 min.
- Resend cooldown: 60s server-side.
- Global: 200 sends/hour (demo ceiling, not carrier contract).
- Atomic consume via Lua (GET/DEL single step).

### Token storage
- Web: no `localStorage` auth tokens. Cookie + CSRF + in-memory WS ticket.
- Mobile: `buyer-mobile` and `delivery-mobile` use `expo-secure-store`. `dark-store-mobile` and `restaurant-mobile` migrated to `expo-secure-store` (with legacy migration). `picker-mobile` uses in-memory only (no persistence).

### WebSocket
- Token passed via `faltu-auth` subprotocol, not URL query string.
- Gateway `handleProtocols` returns `'faltu-auth'`, never echoes token.
- No token in URL, logs, or analytics.

## 2. Security fixes implemented

| Fix | File(s) | Evidence |
|---|---|---|
| No buyer insert on staff OTP verify | `server.ts` | `decideOtpIdentity` returns `role-mismatch` for non-buyer + unknown phone |
| Store-scoped token from Staff | `server.ts`, `access.ts` | `staffRowsFor`, `classifyStaffAssignment` |
| Dev-login role lock | `server.ts` | `hinted !== user.role` → 403 |
| Client storeId verified | `server.ts` | Partner ownership + active Staff check |
| Live account status | `auth-account.ts`, `server.ts` | `accountStatusGuard` middleware |
| Browser cookie session | `cookies.ts`, web apps | `faltu_refresh` cookie, `restoreBrowserSession` |
| WebSocket subprotocol | `ws.ts`, `gateway.ts` | `['faltu-auth', token]`, `handleProtocols` returns `'faltu-auth'` |
| Support-web OTP login | `support-web/src/main.ts` | Phone + OTP card, dev-only paste bearer token |
| Native secure storage | `restaurant-mobile`, `dark-store-mobile` | `expo-secure-store` with migration |
| CORS wildcard rejection | `env.ts` | Production rejects `*` origins |
| Global OTP cap | `auth-otp.ts`, `server.ts` | 200/hour Redis counter |

## 3. Schema migrations and deployment requirements

- No new migration. `Staff.userId` already exists.
- Re-seed required: `pnpm db:seed` (adds active Staff rows for picker, packer, manager, supplier, kitchen).
- Production env: `OTP_HMAC_SECRET` (≥32 chars), `SMS_WEBHOOK_URL`, `AUTH_DEV_LOGIN=0`, `NODE_ENV=production`, explicit `CORS_ORIGINS`, `REDIS_URL`.
- Mobile apps require native rebuild for `expo-secure-store`.

## 4. Test results

| Command | Result |
|---|---|
| `pnpm --filter @faltu/monolith vitest run src/auth-otp.test.ts src/auth-account.test.ts src/cookies.test.ts src/auth-partner.test.ts src/auth-revoke.test.ts` | 52 passed |
| `pnpm --filter @faltu/utils vitest run` | 126 passed (15 files) |
| `pnpm --filter @faltu/ws-gateway vitest run` | 23 passed (1 skipped) |
| `pnpm test:integration` | 89 passed (9 files) |
| `pnpm --filter @faltu/monolith build` | exit 0 |
| `pnpm --filter @faltu/utils build` | exit 0 |
| `pnpm --filter @faltu/modules/catalog build` | exit 0 |
| `tsc -b` (all web apps) | exit 0 |
| `@faltu/admin-mobile tsc --noEmit` | exit 0 |
| `@faltu/restaurant-mobile tsc --noEmit` | exit 0 |
| `@faltu/dark-store-mobile tsc --noEmit` | exit 0 |
| `pnpm --filter @faltu/admin-web build` | exit 0 |
| `pnpm --filter @faltu/support-web build` | exit 0 |
| `pnpm --filter @faltu/buyer-web build` | exit 0 |
| `pnpm check:monorepo` | 180 passed, 0 failed |

Not run: `pnpm verify` (full suite), real browser tests (no Playwright), device tests.

## 5. Browser, WebSocket and cross-role verification

- **WebSocket:** Subprotocol negotiation verified via unit test. Token no longer in URL. Gateway doesn't echo token.
- **Browser:** Not run. No Playwright or browser tooling available in environment.
- **Cross-role:** Integration tests cover buyer, admin, partner, picker, rider. Store-scoped access enforced by `accountStatusGuard`.

## 6. Remaining provider and infrastructure dependencies

- **MFA:** No TOTP library, no secret encryption facility. High-impact actions have no second factor.
- **Staff/rider provisioning:** No invitation or approval endpoints. OTP cannot create these roles.
- **SMS provider:** `SMS_WEBHOOK_URL` is not configured. The new fail-closed route behavior is pending CI; the 200/hour cap remains a local demo ceiling and must be reconciled with the provider's rate/spend contract.
- **Support-web paste bearer token:** Dev-only.
- **Native token storage:** Buyer, delivery, dark-store and restaurant mobile credentials use `expo-secure-store`; picker mobile remains in-memory only.

## 7. Release blockers by severity

**P0 (Block all production traffic):**
- **Production OTP delivery is not ready:** `SMS_WEBHOOK_URL` is not configured. The code change in branch `fix/auth-sms-delivery-fail-closed-20261103` now fails closed when no provider is present and does not report webhook errors as successful sends (pending CI). Configure and verify a real provider and complete an end-to-end phone delivery test before production traffic.

**P1 (Block privileged operations only):**
- No MFA for refunds, payouts, role changes, dispatch overrides.
- No trusted provisioning for riders/staff.
- No production SMS provider configured.
- Support-web paste bearer token bypass (dev-only).

## 8. Release decision

**Separate release gates:**

**Buyer and partner authentication:** Ready for limited production. Core OTP, session management, and authorization are integration-tested. Browser cookie/CSRF flow is code-complete but not browser-tested. All mobile apps now use secure storage.

**Store/rider operations:** Ready with re-seed. Active `Staff` rows required. Deactivation enforced on next request. All mobile apps now use secure token storage.

**Privileged administration and financial operations:** Blocked. No MFA or trusted provisioning. Affected routes must remain disabled or restricted to non-production until a genuine step-up mechanism is implemented.

**Overall:** Faltu authentication is not fully production-ready. It is conditionally ready for buyer and partner traffic. Privileged operations remain blocked pending MFA and provisioning controls.

## 9. Source reconciliation addendum — 2026-11-17

The mechanism summary above has been corrected against `docs/AUTHENTICATION.md` and `packages/utils/src/auth.ts`: end-user access credentials are opaque Redis-backed sessions, not HS256 JWTs.

Phase 1 hardening is being delivered on branch `fix/auth-phase1-hardening-2026-11-17`:
- CSRF bypass requires a server-recorded, successfully resolved bearer authentication source. Arbitrary Authorization-header presence no longer exempts cookie requests.
- The HTTP account guard now compares the current database role with the role stored in the session. A mismatch returns 401 and revokes the session family.
- Regression tests cover the CSRF header cases and changed-role decisions.
- New refresh credentials bind the issuance role; a mismatch or a pre-upgrade role-less refresh record returns 401 and revokes the family where possible. Users holding pre-upgrade refresh credentials must complete OTP sign-in once after rollout.
- Source comments and authentication docs use opaque-session terminology.

These changes are on a review branch, not yet merged. The tests have been authored but **not run**. GitHub Actions attempts inspected for the current repository state have failed before job execution (runner id zero and no steps); no passing result is claimed. Browser and Android verification are also outstanding.

This addendum does not establish that a production SMS provider is configured or that any production environment has been tested. Keep the production SMS delivery test, rider/staff provisioning, privileged MFA and exact-head CI as release gates.
