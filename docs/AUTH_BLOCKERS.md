# Authentication Blockers — Ranked by Production Risk

## P0 — Block all production traffic

### 1. No verified production SMS provider (external release blocker)
- **Risk:** Buyer and partner OTP sign-in cannot reach real users without a production SMS gateway.
- **Evidence:** `FALTU_AUTH_RELEASE_READINESS.md` records `SMS_WEBHOOK_URL` as not configured.
- **Code mitigation:** The SMS fail-closed change in branch `fix/auth-sms-delivery-fail-closed-20261103` rejects production OTP requests with 503 when the webhook is absent and returns 502 on webhook rejection/transport failure. Pending CI verification.
- **Fix / dependency:** Configure and verify an approved SMS provider and its authenticated webhook URL; confirm DLT sender/template registration and delivery callbacks with the provider.
- **Acceptance:** A staging end-to-end OTP reaches a real phone; webhook acceptance is not treated as proof of carrier delivery.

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

### 4. Support-web paste bearer-token bypass (dev-only)
- **Risk:** Dev builds allow a pasted opaque bearer session token. Production builds don't render the UI.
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
- **Risk:** 200/hour is arbitrary. Not a carrier contract or spend budget.
- **Fix:** Make configurable via env (`OTP_GLOBAL_SEND_MAX`). Document provider limits and add budget alerts.
- **Dependencies:** SMS provider contract.

### 10. `accountStatusGuard` DB read on every request
- **Risk:** Performance overhead. One indexed read per authenticated request.
- **Mitigation:** Primary key index. Acceptable for current scale. Cache with short TTL if needed.

### 11. HTTP session role mismatch — addressed in PR #276, verification pending
- **Risk:** Before this remediation, the HTTP account guard checked deletion and store/outlet membership but did not compare the Redis session role with the current PostgreSQL `User.role`.
- **Fix:** PR #276 adds the current role to the account lookup; mismatch returns 401 and revokes the session family. The unit suite covers changed roles.
- **Status:** Code is on a draft PR and tests have not executed because the current Actions jobs failed before recording steps. Keep this item unverified until exact-head CI passes.
