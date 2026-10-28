# Authentication Blockers — Ranked by Production Risk

## P0 — Block all production traffic

None. Core auth flows work and integration tests pass (89 tests, 9 files).

## P1 — Block privileged operations only

### 1. No MFA for privileged operations
- **Risk:** Refunds, payouts, role changes, dispatch overrides are single-factor.
- **Fix:** Implement TOTP step-up with encrypted secrets.
- **Dependencies:** `otplib` or equivalent, `MFA_ENCRYPTION_KEY` env var, DB migration.
- **Acceptance:** Step-up required for all listed operations. Missing/invalid/expired/replayed verification → 403.

### 2. No trusted staff/rider provisioning
- **Risk:** No way to create rider or store staff accounts at runtime. Seed data only.
- **Fix:** Implement invitation API (single-use, time-limited, auditable).
- **Dependencies:** `Invitation` model, invitation creation/approval endpoints, audit log.
- **Acceptance:** Authorized admin can invite. Invitee accepts via OTP. Account bound to role + store.

### 3. No production SMS provider
- **Risk:** OTPs logged to console. No real delivery.
- **Fix:** Configure `SMS_WEBHOOK_URL` or add direct provider integration.
- **Dependencies:** SMS provider account, webhook endpoint or API key.
- **Acceptance:** OTP delivered to real phone. Provider errors don't report success.

### 4. Support-web paste JWT bypass (dev-only)
- **Risk:** Dev builds allow pasted JWT. Production builds don't render the UI.
- **Fix:** Already gated behind `import.meta.env.DEV`. Verify production build doesn't include it.
- **Acceptance:** Production build has no `#save` button or token textarea.

### 5. Unencrypted native token storage
- **Risk:** `dark-store-mobile` and `restaurant-mobile` used `AsyncStorage` (fixed — now `expo-secure-store`).
- **Status:** FIXED. Migration implemented with verification.

## P2 — Improvements

### 6. No browser cookie/CSRF E2E test
- **Risk:** Cookie/CSRF flow not verified in a real browser.
- **Fix:** Add Playwright tests.
- **Dependencies:** Playwright in monorepo, running app + backend.

### 7. No account suspension column
- **Risk:** `User.deletedAt` is the only deactivation signal. No separate suspension state.
- **Fix:** Add `suspendedAt` column (nullable). Check in `accountStatusGuard`.
- **Dependencies:** DB migration.

### 8. No audit trail for provisioning
- **Risk:** Role changes and account creation not audited.
- **Fix:** Add `AuditLog` table or use existing `OrderEvent` pattern.
- **Dependencies:** DB migration.

### 9. Global OTP cap is demo value
- **Risk:** 200/hour is arbitrary. Not a carrier contract.
- **Fix:** Make configurable via env (`OTP_GLOBAL_SEND_MAX`). Document provider limits.
- **Dependencies:** SMS provider contract.

### 10. `accountStatusGuard` DB read on every request
- **Risk:** Performance overhead. One indexed read per authenticated request.
- **Mitigation:** Primary key index. Acceptable for current scale. Cache with short TTL if needed.