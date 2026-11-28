# Security Architecture

**Last Updated:** 2026-11-23
**Status: Partial — static source review and remediation branch; production deployment is not certified.**

> **Live Stage 1 summary (verified against the current source tree):** Express monolith on `:3000`; Helmet; exact CORS allowlist (`API_URL` + `CORS_ORIGINS`); JSON body cap 7 MB for base64 image upload; global and endpoint rate limits using Redis with an in-process memory fallback; random opaque bearer sessions resolved from Redis; keyed HMAC-SHA256 OTP digests; database-backed account, ownership and Staff/store entitlement checks; cookie-authenticated unsafe requests use a CSRF double-submit guard; legacy PSP callback and direct buyer confirmation are disabled; sandbox-only YouPI HMAC receipts cannot prove bank settlement.
>
> **Credential semantics:** `OTP_HMAC_SECRET` is an OTP digest key, **not** a JWT signing key. Stage 1 API access credentials are opaque random session tokens, not JWTs. Planned JWT, Firebase, Vault, mTLS and passkey designs below must not be represented as shipped until marked Live in [IMPLEMENTATION_STATUS.md](./IMPLEMENTATION_STATUS.md).
>
> **Release boundary:** `docker-compose.yml` is a local-development stack, not a production topology. Production environment validation now requires unique secrets, TLS-enabled PostgreSQL/Redis, HTTPS public origins and an explicitly disabled dev-login flag. Exact-head CI, hosting configuration and penetration testing are still required before release.
>
> **Digests:** [AUTHENTICATION.md](./AUTHENTICATION.md) · [AUTHORIZATION.md](./AUTHORIZATION.md) · [PRIVACY.md](./PRIVACY.md) · [SECRETS_MANAGEMENT.md](./SECRETS_MANAGEMENT.md) · root [SECURITY.md](../SECURITY.md) (vulnerability disclosure).

---

## Stage 1 — Implemented controls

| Control | Implementation |
| --- | --- |
| Transport | Local Compose uses HTTP only on loopback; production `DATABASE_URL` requires `sslmode=require` or stronger and `REDIS_URL` requires `rediss://`. Public API/CORS origins must be HTTPS. Edge TLS termination remains a deployment responsibility. |
| HTTP hardening | `helmet()`, exact CORS origin allowlist, 7 MB JSON limit (image upload), request correlation and structured logging. |
| AuthN | Random opaque access-session tokens; Redis stores SHA-256 token-keyed session records. `OTP_HMAC_SECRET` protects HMAC-SHA256 OTP digests only. |
| AuthZ | Route/service guards enforce buyer ownership, role/lifecycle rules, partner store ownership and active Staff assignments; current account status is revalidated. |
| Browser sessions | Production `__Host-faltu_session`, HttpOnly/Secure/SameSite; refresh cookie HttpOnly; CSRF double-submit check for cookie-authenticated unsafe methods. |
| Payment callbacks | Legacy PSP webhook disabled (404); direct confirm disabled (403); signed YouPI sandbox receipt is advisory only (no financial state mutation). |
| Rate limiting | Global + endpoint limiters; Redis when healthy and per-process memory fallback during Redis unavailability. Multi-replica fallback is not globally coordinated. |
| Secrets | Environment validation rejects weak production secrets, development defaults, loopback DB/Redis, plaintext Redis, missing DB TLS and non-HTTPS origins. |
| Error leakage / logging | Generic unhandled errors; Pino JSON logging and configured sensitive-field redaction. |

Public endpoints without an interactive user session include `GET /health`, `GET /openapi.json`, `GET /openapi.yaml` and read-only `GET /payments/methods` (no-store capability discovery, not payment authority). Legacy `POST /payments/webhook` is disabled (404). Sandbox-only `POST /payments/youpi/webhook` authenticates a signed provider notification, not a buyer session, and has no settlement authority.

---

## Threat Model

### Assets and live trust boundaries

This is a **source-backed Stage 1 boundary summary**; the later Firebase, API Gateway, multi-service and mTLS designs in this document are proposals, not deployed controls.

| Asset or boundary | Current source | Security consequence |
| --- | --- | --- |
| User identity, addresses, orders and payment/refund ledger | PostgreSQL via Prisma | Enforce ownership, role/store entitlement, transaction and audit controls in the monolith |
| Access/refresh session state | Redis-backed opaque sessions | Do not mistake `OTP_HMAC_SECRET` for JWT signing material or treat Redis as durable order/payment truth |
| Grocery stock/reservation | PostgreSQL inventory records | Reconcile reservation and release through authorized inventory operations, not callback claims |
| Client ↔ HTTP API | Expo/Vite clients ↔ Express monolith | Treat every client request as untrusted; authenticate and authorize server-side |
| Client ↔ real-time channel | Authenticated WebSocket gateway | Revalidate user, store and subscription scope; real-time signals are not a ledger |
| Experimental external PSP | Isolated non-production YouPI provider | Signed callback enters an advisory inbox only; no automatic payment confirmation |
| Credentials and sensitive evidence | Server configuration and approved storage surfaces | No real merchant credentials, tokens or customer data in client bundles, tests or logs |

```text
Untrusted buyer / rider / partner / staff clients
       |                           |
       | authenticated HTTP        | authenticated real-time connection
       v                           v
Express modular monolith       WebSocket gateway
       |                           |
       +--> PostgreSQL (durable order/payment/inventory truth)
       +--> Redis (session, cache, coordination; not a financial ledger)
       +--> Optional YouPI sandbox (signed advisory receipt only)
```

**Trust boundaries:** Clients never select authoritative prices, payment settlement or stock outcomes; the monolith enforces buyer ownership and active staff/store permissions. Persisted finance and order transitions require their respective domain authorization and verified evidence. Keep inbound PSP callbacks separate from outbound partner webhook delivery. See [AUTHENTICATION.md](./AUTHENTICATION.md), [AUTHORIZATION.md](./AUTHORIZATION.md), [PAYMENT_ARCHITECTURE.md](./PAYMENT_ARCHITECTURE.md) and [WEBHOOKS_REFERENCE.md](./WEBHOOKS_REFERENCE.md).

---

## Authentication

### Stage 1 payment callback boundary

The composed monolith disables legacy `POST /payments/webhook` and client `POST /payments/:id/confirm`. The optional isolated YouPI sandbox accepts HMAC-authenticated advisory receipts only; they cannot confirm payment, release inventory or advance an order. See [WEBHOOKS_REFERENCE.md](./WEBHOOKS_REFERENCE.md).


### Auth Flow (Stage 2+)

```
                   ┌──────────────────────────────────┐
                   │         First Login               │
                   │  (Firebase Auth: OTP / Google /   │
                   │   Apple / Email Link)              │
                   └────────────┬─────────────────────┘
                                │
                                ▼
                   ┌──────────────────────────────────┐
                   │   Passkey Enrollment Interstitial │
                   │  "Skip passwords next time — add  │
                   │   a passkey from this device"     │
                   │  [Not now]  [Set up passkey]      │
                   └────────────┬─────────────────────┘
                          │     │
                   (decline)    (accept)
                          │     ▼
                          │  WebAuthn ceremony
                          │  navigator.credentials.create()
                          │  Store credential in PostgreSQL
                          ▼
              ┌──────────────────────────┐
              │    Subsequent Logins      │
              │  (Passkey-first)          │
              │                          │
              │   Conditional UI autofill │
              │   → user taps biometric   │
              │   → SimpleWebAuthn verify │
              │   → issue session         │
              └──────────────────────────┘
                          │
                    (fail or no passkey)
                          ▼
              ┌──────────────────────────┐
              │   Fallback: Firebase Auth  │
              │   (OTP / social / email)   │
              └──────────────────────────┘
```

### Primary Auth: Passkey (WebAuthn / FIDO2)

| Mechanism              | Implementation                                                                                        | Stage   |
| ---------------------- | ----------------------------------------------------------------------------------------------------- | ------- |
| Passkey registration   | `@simplewebauthn/server` + `navigator.credentials.create()` — one-time interstitial after first login | Stage 2 |
| Passkey authentication | `@simplewebauthn/server` + `navigator.credentials.get()` — Conditional UI autofill                    | Stage 2 |
| Credential storage     | PostgreSQL: `credentialID`, `publicKey` (ES256), `counter`, `aaguid`, `deviceMetadata`                | Stage 2 |
| Relying Party ID       | `faltu.app` (parent domain — passkey works across all subdomains)                                     | Stage 2 |
| User verification      | `preferred` (tries biometric/PIN, falls back gracefully)                                              | Stage 2 |
| Resident key           | `required` (discoverable credential — username-less login)                                            | Stage 2 |
| Cross-device sync      | Supported via iCloud Keychain, Google Password Manager, 1Password, Bitwarden                          | Stage 2 |
| Hybrid transport       | QR code + BLE (CTAP 2.2) for desktop-to-phone passkey use (caBLE)                                     | Stage 2 |

### Planned identity alternative: Firebase Auth (not used by Stage 1)

Firebase Auth is not wired into the current monolith login path. The Stage 1 implementation uses Faltu's own phone OTP challenge and opaque Redis-backed access/refresh sessions, as described in [AUTHENTICATION.md](./AUTHENTICATION.md). Treat Firebase integration as a future architecture option, not a current authentication control.

| Mechanism | Proposed implementation | Stage |
| --- | --- | --- |
| Phone OTP | Firebase Auth `signInWithPhoneNumber` | Planned (not live) |
| Social login | Google / Apple Sign-In via Firebase Auth | Planned |
| Email link | Firebase Auth email link (passwordless) | Planned |
| Native session persistence | Faltu opaque session credential in `expo-secure-store` on supported apps | Stage 1 (not a Firebase token) |
| Session refresh | Faltu's single-use Redis-backed opaque refresh credential | Stage 1 (not Firebase auto-refresh) |
| Token injection | `Authorization: Bearer <opaque-session-token>` for bearer clients | Stage 1 |
| Account recovery | Phone OTP re-verification; additional recovery controls require design | Partial |
| Biometric unlock | `expo-local-authentication` | Planned |

### Passkey Enrollment Policy

1. Show passkey enrollment interstitial after every successful Firebase Auth login:
   - After 3 dismissals: suppress for 30 days, not permanently
   - After 6 dismissals: suppress for 90 days
   - After 12 dismissals (user clearly doesn't want passkeys): suppress permanently, but offer one final "Enable passkeys for better security" on any security-sensitive action (password change, new device login)
   - Admin can always re-enable the prompt via Security Center
2. Never force enrollment — always dismissable
3. Surface in Security Center (account settings) for manual enrollment
4. Allow multiple passkeys per account (different devices)
5. Display passkey list with "last used" timestamp + "remove" action

### Account Recovery (Lost Passkey)

| Scenario | Recovery Path | Verification |
|---|---|---|
| Lost passkey, have phone | OTP to registered phone → reset passkey | Phone OTP + device fingerprint |
| Lost passkey AND phone (SIM swap) | Recovery codes (12 pre-generated) → reset passkey | 1 recovery code + new device enrollment |
| Lost passkey + phone + recovery codes | Support agent verification → ID proof → reset | Video call + government ID (admin-app verified) |
| Lost all credentials + SIM swap (worst case) | Bank-grade recovery: 3 business days + ID verification | In-person or notarized document |

**Implementation:**
- Recovery codes generated at passkey enrollment, displayed once, user must save them
- Stored as bcrypt hash in User Service
- Recovery flow: Enter phone → "Use recovery codes instead" → Enter code → Verify device → Register new passkey → Invalidate old sessions
- Rate limit: 3 recovery attempts per hour per user (brute force protection)
- SIM swap detection: Check if device's SIM card changed since last login (via platform API) — if yes, require additional verification

### Token Validation (API Gateway)

Every request to the API Gateway is validated:

**Planned token validation target (not the Stage 1 session implementation):**

1. Extract `Authorization: Bearer <token>` or `Authorization: DPoP <token>`
2. Determine token type:
   - **Firebase ID token** — verify via `admin.auth().verifyIdToken(token)`. This checks signature, expiry, issuer, audience (project ID), and algorithm (RS256 only — Firebase never issues tokens with other algorithms).
   - **Custom JWT** (service-to-service, SCIM, webhook auth) — verify via `jwt.verify()` with:
     - `algorithms: ['RS256', 'ES256']` — explicitly reject `alg: none`, `HS256`, or any symmetric algorithm
     - `issuer` and `audience` validation against whitelist per service
3. Extract custom claims: `token.role` (RBAC), `token.storeId` (hyperlocal scope)
4. Reject: missing token → 401, expired token → 401 with `TOKEN_EXPIRED`, invalid signature → 401, wrong algorithm → 401, wrong issuer/audience → 401
5. Rate limit per user: 10 req/s (token bucket, Redis-backed)

**DPoP validation (if `Authorization: DPoP`):**

1. Extract DPoP proof JWT from `DPoP` header
2. Verify proof signature using embedded JWK (ES256 only)
3. Check `typ === "dpop+jwt"`, `htm` matches HTTP method, `htu` matches request URL
4. Compute `ath` = SHA-256 hash of access token; verify match
5. Verify `iat` within 30s window (plus 5s clock-skew grace)
6. Check `jti` not replayed (Redis cache, 60s TTL)
7. Compute JWK SHA-256 thumbprint; verify matches `cnf.jkt` in access token
8. Reject if any check fails → 401 `DPOP_INVALID_PROOF`

### BFF Pattern (Web Apps)

For browser-based applications (buyer web, admin dashboard, partner portal):

- API Gateway acts as Backend-for-Frontend (BFF)
- Browser holds only a `__Host-session=<session_id>; Secure; HttpOnly; SameSite=Strict; Path=/; Max-Age=86400` cookie. The `__Host-` prefix ensures the cookie is origin-bound (won't be sent to subdomains), preventing session cookie exfiltration via subdomain takeover.
- OAuth flows are terminated server-side — tokens never reach the browser
- Access tokens and refresh tokens stored in Redis-backed server session
- DPoP private key held in BFF process memory (never exposed to client)
- API Gateway proxies all API requests, attaching tokens and DPoP proofs server-side
- CSRF protection: `X-CSRF-1` header required on all BFF-proxied requests

**Mobile apps** (Expo/React Native): Continue using `expo-secure-store` for token storage. No BFF proxy — API Gateway
validates tokens directly.

### Service-to-Service Auth

| Method                                      | Stage   | Detail                                                    |
| ------------------------------------------- | ------- | --------------------------------------------------------- |
| Internal network policy (K8s NetworkPolicy) | Stage 1 | Services communicate within cluster, no external exposure |
| Service account tokens                      | Stage 2 | Short-lived JWT per service, rotated every 15 min         |
| mTLS (via service account tokens + GCP VPC) | Stage 2 | Service-level JWT, rotated 15 min, VPC firewall for isolation |
| mTLS (via service mesh)                     | Stage 3 | Mutual TLS between all services, certs via cert-manager   |

### Session Management

The Session Manager (port :3028) maintains server-side session state for all authenticated users.

**Session creation:** After successful auth, create Redis entry:

```
session:{sessionId} → {
  userId, role, storeIds[], orgId,
  deviceId (device fingerprint hash),
  issuedAt, lastActivityAt,
  expiresAt (24h from creation),
  idleTimeout (30min default, 15min admin, 60min buyer),
  tokenFamilyId (for refresh rotation tracking)
}
user:{userId}:sessions → Set<sessionId>
```

**Session validation (every request):**

1. Look up `session:{sessionId}` in Redis
2. Check not expired (absolute + idle)
3. Check `deviceId` matches request device fingerprint
4. Update `lastActivityAt` (async, debounced 60s)
5. Reject if: expired → 401 `SESSION_EXPIRED`, device mismatch → 401 `SESSION_DEVICE_MISMATCH`

**Revocation:**

| Action                         | Implementation                                           |
| ------------------------------ | -------------------------------------------------------- |
| Single session                 | `DEL session:{sessionId}`; `SREM user:{userId}:sessions` |
| All user sessions              | Iterate `user:{userId}:sessions`, `DEL` each             |
| Device-specific                | Iterate by deviceId, `DEL` matches                       |
| Token family (theft detection) | Revoke entire `tokenFamilyId`, force re-auth             |

**Refresh token rotation:**

- On refresh: invalidate old refresh token, issue new one in same family
- Reuse detection: if old refresh token presented again → revoke entire token family → force re-authentication
- Implementation: `tokenFamilyId` in Redis with counter; reuse increments counter beyond expected
- **Grace period:** Accept the previous refresh token within a 30s window after rotation to tolerate network partitions. If both the old and new tokens are used within the window, it is a normal race. If the old token is used *after* the grace window expires, revoke the entire family. This prevents false-positive lockouts from dropped HTTP responses while preserving theft detection.

### Device Fingerprint

**Device Fingerprint Composition:**
- iOS: `device.checkForUnsupportedVendorIdDevice()` + Keychain-stored random UUID
- Android: `Settings.Secure.ANDROID_ID` + EncryptedSharedPreferences-stored random UUID
- Web: Browser fingerprint (canvas + WebGL + audio) + localStorage-stored random UUID

**Fingerprint change handling:**
- OS update: fingerprint should NOT change (UUID persists across updates)
- App reinstall: fingerprint changes (UUID regenerated) → prompt for OTP re-verification
- Browser clear data: same as reinstall → OTP re-verification
- Legitimate device change: user logs in via normal auth flow → new fingerprint registered
- Rate limit fingerprint: max 3 fingerprint changes per 24h per user (SIM swap / device cloning prevention)

### Risk Scoring Matrix

Every authentication request is scored by the Adaptive Risk Engine before a session is created:

| Risk Level | Score  | Signals                                                                                                    | Action                                                     |
| ---------- | ------ | ---------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------- |
| Low        | 0-20   | Trusted device, same geo as last login, clean IP, biometric passkey                                        | Normal session, full access                                |
| Medium     | 21-50  | New device, new city, known VPN/proxy, password login                                                      | Step-up: TOTP or OTP verification                          |
| High       | 51-80  | Rooted/jailbroken device, impossible travel (< 1h between far cities), Tor exit node, new device + new geo | Step-up: require passkey + OTP; restrict sensitive actions |
| Critical   | 81-100 | Known bot pattern, credential stuffing velocity, fraud list match, >5 failed attempts                      | Block login, alert security team                           |

**Signals collected:**

- Device attestation: root/jailbreak detection, emulator detection, device fingerprint
- Geo: IP geolocation, GPS coordinates, known location history
- Network: IP reputation, VPN/proxy detection, Tor exit node detection
- Behavioral: typing biometrics, mouse movement patterns (web), login timing (impossible travel)
- Velocity: failed attempts (per IP, per user, per device), account creation rate
- Fraud: known fraud list, device blacklist, email/phone reputation

**Implementation:** Adaptive Risk Engine as a Lambda/edge function (Cloudflare Workers or API Gateway middleware). Runs
synchronously on login (< 50ms p95). Score cached for 5 min per device to avoid re-scoring on every request. Uses Redis
for velocity counters and device history.

### MFA / Step-Up Authentication Implementation

TOTP via `@simplewebauthn/totp` (library shared with passkey ceremonies):

| Flow | Mechanism | Library |
|---|---|---|
| Enrollment | User scans QR code → `@simplewebauthn/totp generateRegistrationOptions` → stores TOTP secret encrypted at rest | `@simplewebauthn/totp` |
| Verification | User enters 6-digit code → `verifyTOTP` with time window ±30s | `@simplewebauthn/totp` |
| Recovery codes | 12 single-use codes generated at enrollment, stored as bcrypt hash, each invalidates on use | `crypto.randomBytes(16).toString('hex')` → bcrypt |
| Step-up trigger | Risk engine flags Medium+ → session challenged → user completes TOTP → session elevated for 15 min | `@faltu/resilience` |

**Backup codes** (12 codes, generated at enrollment):
- Stored as bcrypt hash (not plaintext)
- Each code invalidates on use
- Regenerate invalidates all previous codes
- Max 3 regenerations per lifetime (prevents abuse)
- If all codes consumed: support agent can reset MFA via admin-app (verified identity required)

---

## Authorization (RBAC + ABAC + ReBAC)

Authorization uses a three-layer model (ADR-026). All three layers checked in parallel on every request. DENY wins.

### Layer 1: RBAC (Role-Based Access Control)

- Coarse roles enforced at API Gateway via JWT custom claims
- No lookup needed — roles are in the token (fast)
- Used for: route guards, UI visibility, CRUD-level permissions

### Layer 2: ABAC (Attribute-Based Access Control)

- Policy engine (OPA / Cedar) evaluates context attributes per-request
- Attributes: user attributes, resource metadata, environment signals
- Used for: context-sensitive actions (cross-store access, after-hours edits, untrusted device admin)
- Policies stored in PostgreSQL, cached in Redis (5min TTL)

**OPA/Cedar Policy CI Testing:**
- Every policy change requires a corresponding test case in `tests/policies/`
- CI gate: `opa test --coverage —threshold 90` — fails if coverage < 90%
- Test patterns: allow/deny for each role, boundary cases (null input, missing attribute), regression tests for past incidents
- Policy versioning: Git-based. Policy bundle is versioned and deployed via OPA/Decider bundle server

### Layer 3: ReBAC (Relationship-Based Access Control)

- Graph-based permissions via OpenFGA (Zanzibar-style)
- Stores tuples: `{user, relation, object}`
- Used for: per-resource sharing, partner delegation, org hierarchies
- Consistency: 1s cached (caveated consistency)

**OpenFGA Cache Consistency:**
- Default cache TTL: 1s (standard requests)
- Payment/refund paths: `HIGHER_CONSISTENCY` mode (bypass cache, always check ReBAC store directly)
- Cache bypass on session revocation: Session Manager publishes `auth.invalidation` → OpenFGA cache flushed for affected user

### Role-Permission Matrix (RBAC Layer)

| Permission            | buyer | rider | picker | packer | kitchen | partner | support_agent | manager | admin | Scope Notes |
| --------------------- | ----- | ----- | ------ | ------ | ------- | ------- | ------------- | ------- | ----- | ----------- |
| Browse catalog        | ✓     | —     | —      | —      | —       | —       | —             | —       | —     | |
| Place order           | ✓     | —     | —      | —      | —       | —       | —             | —       | —     | |
| View own orders       | ✓     | ✓     | —      | —      | —       | ✓       | —             | ✓       | ✓     | |
| View all orders       | —     | —     | —      | —      | —       | —       | ✓             | ✓       | ✓     | |
| Accept dispatch       | —     | ✓     | —      | —      | —       | —       | —             | —       | —     | |
| Pick items            | —     | —     | ✓      | —      | —       | —       | —             | —       | —     | |
| Pack items            | —     | —     | —      | ✓      | —       | —       | —             | —       | —     | |
| Prepare food          | —     | —     | —      | —      | ✓       | —       | —             | —       | —     | |
| Accept orders (store) | —     | —     | —      | —      | —       | ✓       | —             | —       | —     | |
| Manage menu           | —     | —     | —      | —      | —       | ✓       | —             | —       | ✓     | |
| Process refunds       | —     | —     | —      | —      | —       | —       | ✓             | —       | ✓     | |
| Manage staff          | —     | —     | —      | —      | —       | —       | —             | ✓       | ✓     | |
| View P&L              | —     | —     | —      | —      | —       | ✓       | —             | ✓       | ✓     | |
| System config         | —     | —     | —      | —      | —       | —       | —             | —       | ✓     | |
| Fraud review          | —     | —     | —      | —      | —       | —       | —             | —       | ✓     | |
| Dispatch override     | —     | —     | —      | —      | —       | —       | —             | —       | ✓     | |
| View analytics        | —     | —     | —      | —      | —       | ✓       | —             | ✓       | ✓     | |
| `supplier`            | —     | —     | —      | —      | —       | —       | —             | —       | —     | View own catalog, manage inventory/pricing, view own orders/settlements |
| `brand`               | —     | —     | —      | —      | —       | —       | —             | —       | —     | View campaign performance, manage ad creatives, view billing |

### Authorization Enforcement

1. **API Gateway**: validates JWT custom claim `role` (RBAC) + optional ABAC/ReBAC policy check before proxying
2. **Service layer**: each route handler checks `req.user.role` against permitted roles (RBAC); sensitive routes call
   policy engine (ABAC) or OpenFGA (ReBAC)
3. **Firestore security rules**: Firebase Security Rules enforce role-based document access
4. **Component level**: `WPermissionGate` component conditionally renders based on user role

### Hyperlocal Data Isolation

- Every store-scoped query MUST include `storeId` in the request
- API Gateway rejects queries without `storeId` for partner/manager/admin roles
- `ownerId` scoping: corporate owners see only their stores' data
- Violation is treated as a security incident (logged + alerted)

### Stage 1 RBAC Workaround for Multi-Store Access

Until OpenFGA (ReBAC) ships in Stage 3, multi-store manager access is handled via a `store_ids` claim in the JWT:
- Manager logs in → JWT includes `store_ids: ["store_1", "store_3"]`
- All authorized stores are enumerated at login via User Service
- API Gateway validates `store_id` in request path against `store_ids` claim
- Revocation: Session Manager refresh flips the claim; next request fails authorization

**Limitation:** Adding/removing a store from a manager requires session revocation. This is acceptable for Stage 1 scale (< 500 managers).

---

## API Security

### Input Validation

| Layer         | Mechanism                       | Library                                 |
| ------------- | ------------------------------- | --------------------------------------- |
| API Gateway   | Request body schema validation  | Zod (in each service's `validators.ts`) |
| Route handler | Parameter + query validation    | Zod                                     |
| Service layer | Domain-level invariant checking | TypeScript + custom guards              |
| Database      | Prisma schema constraints       | PostgreSQL CHECK + FK constraints       |

- All request bodies validated against Zod schemas before reaching business logic
- Batch operations require signed consent token (Stage 2+)
- File uploads: size limit 10MB, type whitelist (image/jpeg, image/png, image/webp, video/mp4), virus scan via ClamAV
  (Stage 2)

### Web Application Firewall (WAF)

Deploy AWS WAF (or Cloudflare WAF) in front of the API Gateway. Not a substitute for Zod validation — WAF catches patterns Zod doesn't:

| Rule | Action | Rationale |
|---|---|---|
| SQLi detection | Block | Block SQL injection patterns in query params/body |
| XSS detection | Block | Block cross-site scripting payloads |
| SSRF detection | Block | Block server-side request forgery (hostname bypass, metadata service access) |
| IP reputation list | Block | Block known malicious IPs (updated hourly) |
| Rate-based rule (per IP) | Throttle | 1000 req/IP/min — stops DDoS before hitting Gateway |
| Geographic restriction | Monitor only | Block requests from non-operational countries (monitor first, enforce later) |
| Body size limit | Block | Reject requests > 1MB body |

**Implementation:** WAF rule updates go through the same CI/CD pipeline as API Gateway config. Rules are version-controlled in `infra/waf/`. Test mode (count only) for 24h before switching to block.

### Rate Limiting

| Endpoint             | Rate         | Window | Burst |
| -------------------- | ------------ | ------ | ----- |
| `/v1/orders` (POST)  | 10 req/user  | 1 min  | 15    |
| `/v1/payments/*`     | 3 req/user   | 1 min  | 5     |
| `/v1/search`         | 20 req/user  | 1 min  | 30    |
| `/v1/location`       | 1 req/rider  | 5 sec  | 1     |
| `/v1/support`        | 30 req/agent | 1 min  | 45    |
| `/v1/serviceability` | 30 req/IP    | 1 min  | 50    |

Implementation: Token bucket in Redis per key (user_id, rider_id, IP, or global). Returns `429 Too Many Requests` with
`Retry-After` header.

**Auth Endpoint Rate Limits (layered):**

| Endpoint | IP-based Limit | User-based Limit | Notes |
|---|---|---|---|
| `POST /auth/otp/send` | 10 req/IP/min | 5 req/phone/hour | Phone-based limit prevents SMS bombing |
| `POST /auth/otp/verify` | 10 req/IP/min | 5 req/phone/15min | OTP brute force prevention |
| `POST /v1/auth/passkey` | 10 req/IP/min | 10 req/user/15min | Passkey assertion is fast, rate-limit by user |
| `POST /v1/auth/signup` | 3 req/IP/hour | 1 req/phone/24h | New account creation |
| `POST /v1/auth/recovery` | 3 req/IP/hour | 3 req/user/hour | Recovery code attempts |

The user-based limit uses the phone hash (SHA-256 of phone number + pepper) as the key. This prevents credential stuffing behind shared NAT while allowing legitimate multi-user households.

### Refund Abuse Prevention

| Control | Limit | Enforcement |
|---|---|---|
| Per-user refund rate | Max 3 refunds in any 7-day window | Checked at refund initiation |
| Per-user refund amount | Max ₹5,000 in any 30-day window | Checked at refund initiation |
| Per-device refund count | Max 5 refunds per device fingerprint | Device fingerprint check |
| Per-IP refund count | Max 10 refunds per IP per day | IP-based rate limit |
| New account cooling | No refunds for orders placed within first 24h of account creation | Account age check |
| Time window | No refunds > 30 days after DELIVERED | Order age check |
| Velocity | Max 3 refund requests per hour per user | Rate limited via Redis |

#### Rules-Based Refund Engine (MVP)

The `refund-engine.ts` module scores every refund request against 7 static rules before any manual review:

| Rule | Weight | Trigger |
|---|---|---|
| `first_order_refund` | 25 | First order AND amount > ₹200 |
| `high_refund_rate` | 30 | Refund count > 30% of total orders in 90d |
| `frequent_refunds` | 20 | ≥ 3 refunds in 90 days |
| `rapid_refund` | 25 | Last refund < 24h ago |
| `new_account` | 15 | Account age < 7 days |
| `high_value_refund` | 20 | Amount > ₹1,000 |
| `reason_mismatch` | 20 | Short reason (< 10 chars) on high-value order (> ₹500) |

**Verdict thresholds:**
- **≤ 20:** Auto-approve — refund processed immediately, no human touch
- **21–60:** Manual review — queued to Support Agent console with score + triggered rules visible
- **> 60:** Auto-deny — request rejected, buyer notified with escalation path

> **ponytail:** Static rules only for MVP. ML model layer (feature store → XGBoost → LIME explainability) when manual-review queue exceeds 100/day.

**Escalation:** If any threshold is exceeded, the refund is held for manual review by Support Agent. Support Agent sees fraud risk score in the refund UI. Admins can override per-user blocks.

**Fraud Detection integration:** Payment Service publishes `refund.initiated` event to Redpanda. Fraud Detection (:3023) scores the refund and returns `{risk: low|medium|high, reason: string}`. High-risk refunds require admin approval.

### CORS & Security Headers

```
Access-Control-Allow-Origin: https://faltu.app (production)
Strict-Transport-Security: max-age=31536000; includeSubDomains
X-Content-Type-Options: nosniff
X-Frame-Options: DENY
Content-Security-Policy: default-src 'self'; img-src 'self' https:; connect-src 'self' https://api.faltu.app https://firestore.googleapis.com
Referrer-Policy: strict-origin-when-cross-origin
Permissions-Policy: camera=(self), geolocation=(self), microphone=(self)
```

---

## Encryption

### In Transit

| Layer                  | Protocol | Detail                             |
| ---------------------- | -------- | ---------------------------------- |
| Mobile → API Gateway   | TLS 1.3  | HTTPS with certificate pinning     |
| API Gateway → Services | TLS 1.3  | Internal cluster — mTLS in Stage 3 |
| Service → PostgreSQL   | TLS 1.2+ | Native PostgreSQL SSL              |
| Service → Redis        | TLS 1.2+ | Redis TLS with ACL                 |
| Service → Firestore    | gRPC TLS | Firebase SDK handles automatically |
| Service → Redpanda     | TLS 1.2+ | SASL/SCRAM authentication          |
| Service → ScyllaDB     | TLS 1.2+ | Native ScyllaDB SSL                |

### At Rest

| Store         | Encryption                                  | Key Management                   |
| ------------- | ------------------------------------------- | -------------------------------- |
| PostgreSQL    | AES-256 (disk-level + column-level for PII) | KMS (AWS KMS / GCP Cloud KMS)    |
| Redis         | AES-256 (RDB snapshots)                     | KMS                              |
| ScyllaDB      | AES-256 (disk-level)                        | KMS                              |
| Firestore     | AES-256 (Google-managed)                    | Google Cloud KMS (CMEK optional) |
| S3 (backups)  | AES-256 (SSE-S3 or SSE-KMS)                 | KMS                              |
| Mobile device | Keychain (iOS) / Keystore (Android)         | Hardware-backed                  |

### Column-Level Encryption (PII)

| Column           | Table             | Encryption                                          |
| ---------------- | ----------------- | --------------------------------------------------- |
| `phone`          | `users`           | AES-256-GCM with per-row nonce                      |
| `address_line`   | `addresses`       | AES-256-GCM with per-row nonce                      |
| `location`       | `rider_locations` | Encryption in transit only (time-series, short TTL) |
| `payout_account` | `vendor_payouts`  | AES-256-GCM                                         |

Implementation: `pgcrypto` extension with application-level key derivation. Decryption keys never logged.

---

## Secrets Management

### Secret Storage

| Environment | Storage                   | Access Control                      |
| ----------- | ------------------------- | ----------------------------------- |
| Development | `.env` files (gitignored) | Developer machine only              |
| CI/CD       | GitHub Actions Secrets    | Scoped to environment               |
| Staging     | GCP Secret Manager        | Service account IAM                 |
| Production  | GCP Secret Manager        | Service account IAM + audit logging |

### Prohibited Patterns

- ❌ Hardcoded secrets in source code (CRITICAL — auditor check #3)
- ❌ Secrets in `console.log` output (CRITICAL — auditor check #6)
- ❌ Secrets in commit messages or PR descriptions
- ❌ `.env` files committed to git (must be in `.gitignore`)
- ❌ Service account keys checked into repositories
- ❌ Demo credentials or `change-this-in-production` values in `.env.example` (CRITICAL — security auditor check)
- ❌ npm lifecycle scripts (`postinstall`, `preinstall`) enabled globally — set `ignore-scripts=true` with explicit allowlist
- ❌ CI pipelines running `pnpm install` without `--frozen-lockfile` — lockfile must never be silently updated

### Rotation Policy

| Secret Type               | Rotation Period | Method                                        |
| ------------------------- | --------------- | --------------------------------------------- |
| Database passwords        | 90 days         | Automated via Secret Manager                  |
| API keys (Razorpay, etc.) | 180 days        | Manual (with notification 30d before expiry)  |
| JWT signing keys          | 30 days         | Key rotation with overlap window              |
| TLS certificates          | 365 days        | cert-manager auto-renewal (30d before expiry) |
| Firebase service account  | 365 days        | GCP IAM key rotation                          |

### API Key Rotation Procedure

| Action | Details |
|---|---|
| Rotation trigger | 30-day email notification before expiry |
| Key versioning | Keys carry a version prefix (`key_v1_...`). New version = new prefix. |
| Dual-key overlap | Old key remains valid for 7 days after rotation (prevents downtime from delayed deployment) |
| Automated rotation | Cron job generates new key, pushes to Vault/Secrets Manager, updates consuming services |
| Emergency rotation | Admin can force-rotate any key immediately (old key invalidated within 60s via Redis pub/sub) |
| Audit | Every rotation logged to `audit.events` Redpanda topic with `{keyId, rotatedBy, reason}` |

**Third-party key expiry monitoring:** Dashboard tile in admin-app showing all API keys with expiry dates, colored by urgency (green > 60 days, yellow 30-60 days, red < 30 days).

---

## Certificate Pinning

### Mobile Apps (Stage 2+)

| Platform | Mechanism                                                       | Pins                                              |
| -------- | --------------------------------------------------------------- | ------------------------------------------------- |
| iOS      | `SecTrustStore` via `TrustKit`                                  | SHA-256 of API Gateway cert + GCP intermediate CA |
| Android  | Network Security Config (`res/xml/network_security_config.xml`) | SHA-256 of same certs                             |

### Pinning Strategy

1. Pin the **subject public key info** (SPKI) of the leaf certificate + 2 backup pins
2. Backup pins belong to different CA hierarchies (avoid single-CA failure)
3. Pins distributed via app update, not remote config (prevents compromise propagation)
4. Emergency override: remote config `pinning_enabled: false` with monitoring alert

---

## Deep Link Validation

### Approved Schemes

| Scheme                    | App | Purpose                                     |
| ------------------------- | --- | ------------------------------------------- |
| `faltu://`                | All | Standard deep links                         |
| `https://faltu.app`       | All | Universal links (iOS) / App Links (Android) |
| `https://faltu.page.link` | All | Firebase Dynamic Links (campaign tracking)  |

### Validation Rules

1. Reject deep links with unregistered schemes (CRITICAL — auditor check #7)
2. Verify host against whitelist: `faltu.app`, `api.faltu.app`, `faltu.page.link`
3. Strip query params that don't match expected patterns
4. No auto-open for deep links containing sensitive data (tokens, passwords)
5. Rate limit deep link invocations: max 5/second per app session

---

## Webhook Security

### Historical Razorpay webhook design (inactive)

> This example is a historical/target design, **not** an active endpoint. The current monolith rejects legacy callbacks. Do not activate `/v1/payments/webhook` or reuse this template for YouPI.

```
POST /v1/payments/webhook
Headers:
  X-Razorpay-Signature: <HMAC-SHA256 hex digest>

Verification:
  1. Compute HMAC-SHA256(webhook_secret, payload_body)
  2. Compare using crypto.timingSafeEqual (prevents timing attack)
  3. Reject if mismatch → 401 UNAUTHORIZED
  4. Dedup via processed_webhooks table (unique constraint on event_id)
```

### Other Webhooks — target integrations

> These SDK/provider examples and retry schedules are not proof of mounted production endpoints.

| Provider              | Verification                | Implementation                                |
| --------------------- | --------------------------- | --------------------------------------------- |
| Firebase Auth         | JWT verification            | `admin.auth().verifyIdToken()`                |
| Plivo (voice, primary) | Plivo signature validation | `plivo.validateSignature()`                   |
| Twilio (voice, failover) | Twilio signature validation | `twilio.validateRequest()`                    |
| SMS/WhatsApp provider | HMAC signature              | Per-provider `verifyWebhook()` implementation |

**Webhook Retry & Dead Letter Policy:**

| Provider | Retry Schedule | Max Retries | DLQ Action |
|---|---|---|---|
| Razorpay | Immediate → 10s → 60s → 5min → 30min → 2h → 6h | 7 | Log to `webhook.failed` topic, alert ops |
| Plivo (voice) | Immediate → 5s → 30s → 5min | 4 | Log, attempt manual reprocess within 24h |
| Twilio (failover) | Immediate → 5s → 30s → 5min | 4 | Same as Plivo |
| Generic webhook | Immediate → 10s → 60s → 10min | 3 | Log, alert if > 10 failures in 1h |

**Retry behavior:**
- All retries use the original webhook payload (idempotent on provider side)
- Retries stop if webhook processing returns 2xx (success) or 4xx (client error — invalid payload, not retriable)
- After max retries exhausted → message moves to `webhook.dlq` Redpanda topic
- DLQ messages include original headers, attempt count, and last error
- Admin dashboard has a Webhook DLQ viewer with manual replay capability

---

## PII & Compliance

### Data Classification

| Class        | Examples                                        | Handling                                | Retention                         |
| ------------ | ----------------------------------------------- | --------------------------------------- | --------------------------------- |
| Public       | Product names, store names, ratings             | No restrictions                         | Indefinite                        |
| Internal     | Order counts, revenue aggregates, zone heatmaps | Internal access only                    | 7 years (tax)                     |
| Confidential | User addresses, order history, earnings         | Encrypted, role-restricted              | 3 years (after account closure)   |
| Restricted   | Phone numbers, payment tokens, government IDs   | Encrypted, audit-logged, minimal access | 90 days (after purpose fulfilled) |

### PII Handling Rules

1. **Minimization**: Only collect PII necessary for service delivery
2. **Masking in logs**: Phone → `+91 98765 *****`, email → `u***@example.com`
3. **No PII in analytics events**: User IDs are pseudonymized (hashed + salted)
4. **Right to deletion**: `DELETE /v1/user/{id}/data` removes all PII within 72h
5. **Data portability**: `GET /v1/user/{id}/export` returns all user data as JSON within 48h
6. **Breach notification**: Notify affected users within 72h of confirmed breach (DPDP Act requirement)

### Compliance Framework

| Regulation       | Applicability        | Requirements                                                    |
| ---------------- | -------------------- | --------------------------------------------------------------- |
| DPDP Act (India) | All Indian user data | Consent, purpose limitation, data deletion, breach notification |
| GDPR             | EU users             | Right to access, erasure, portability, DPA                      |
| CCPA             | California users     | Right to know, delete, opt-out of sale                          |
| PCI DSS 4.0      | Payment processing   | No PAN/CVV in app, tokenization via Razorpay                    |
| FSSAI            | Food safety          | Batch traceability, expiry records (7 years)                    |

### PCI DSS Compliance

| Aspect | Detail |
|---|---|
| Scope | SAQ A — Card-not-present, all card data handled by PSP (Razorpay). Faltu never stores, processes, or transmits PAN |
| SAQ Type | SAQ A (card-not-present merchants, fully outsourced to PCI-validated PSP) |
| Validation | Annual SAQ A self-assessment |
| ASV Scan | Quarterly external vulnerability scan by PCI-ASV (required for SAQ A) |
| Responsibility matrix | Faltu: cardholder data environment scope documentation, ASV scan coordination, SAQ A completion. Razorpay: PCI DSS Level 1 certification, all card data processing |
| Visitor | Card data never touches Faltu servers — payment page is PSP-hosted (Razorpay Checkout) or PSP SDK. No PAN, CVV, or track data in Faltu logs, databases, or caches |
| Tokenization | Razorpay returns `payment_method_id` token — stored as reference only. No raw card data |

**PCI compliance checklist (CI gate):**
- No PAN/CVV in application logs (checked by log shipper regex)
- No card data in Sentry error reports (Sentry PII stripping configured)
- No card data in database — `payment_method_id` is the only stored identifier
- All payment API calls go through PSP SDK (not raw HTTP to PSP)

---

## Security Center (User-Facing)

All users have access to a Security Center within their profile for self-service credential management:

### Stage 1 (Current)

| Feature            | Implementation                                                                                              |
| ------------------ | ----------------------------------------------------------------------------------------------------------- |
| Passkey management | List registered passkeys, add new, remove, view "last used" timestamp                                       |
| Login history      | Time, device, location, IP, method (passkey / OTP / social) from audit logs                                 |
| Recovery codes     | Generate 10 one-time recovery codes (Argon2id-hashed on server). Print/save required at passkey enrollment. |

### Stage 2 (Next — requires Session Manager + Device Trust)

| Feature           | Implementation                                                                      |
| ----------------- | ----------------------------------------------------------------------------------- |
| Active sessions   | View all active sessions — device, last active time, revoke individually            |
| Trusted devices   | Label devices, mark as trusted (bypasses risk scoring for known devices), revoke    |
| Device management | Rename device, view device fingerprint hash, remove from account                    |
| Security alerts   | "New device login", "passkey added", "password changed" — push notification + email |
| Account recovery  | Initiate recovery flow: email magic link + 24h cool-off, or manual operator review  |

### Stage 3 (Future — Enterprise)

| Feature            | Implementation                                                                                                   |
| ------------------ | ---------------------------------------------------------------------------------------------------------------- |
| API tokens         | Generate scoped API tokens for automations/integrations. Scope: read-only, orders, finance. Revoke individually. |
| Connected apps     | OAuth consent management — view and revoke third-party app access                                                |
| Privacy controls   | Data export (JSON, 48h SLA), account deletion (72h, PII removal)                                                 |
| Consent management | GDPR/DPDP consent records — view and withdraw consent                                                            |
| Emergency lock     | One-tap lock all sessions + revoke all devices + force password reset                                            |

---

## SCIM 2.0 Enterprise Provisioning

For enterprise tenants (B2B Supply Chain, Quick Commerce), SCIM 2.0 (RFC 7643/7644) enables automated user provisioning
from the customer's identity provider.

### Endpoints

| Method | Path                   | Purpose                                       |
| ------ | ---------------------- | --------------------------------------------- |
| POST   | `/scim/v2/Users`       | Create user                                   |
| GET    | `/scim/v2/Users`       | List users (filter, pagination)               |
| GET    | `/scim/v2/Users/{id}`  | Get user                                      |
| PUT    | `/scim/v2/Users/{id}`  | Update user                                   |
| PATCH  | `/scim/v2/Users/{id}`  | Partial update (`active: false` = deactivate) |
| DELETE | `/scim/v2/Users/{id}`  | Deactivate user                               |
| GET    | `/scim/v2/Groups`      | List groups                                   |
| POST   | `/scim/v2/Groups`      | Create group                                  |
| PATCH  | `/scim/v2/Groups/{id}` | Update group members                          |

### Provisioning Flow

```
IdP (Okta / Entra ID / Google Workspace)
  → SCIM Gateway (/scim/v2/*)
    → Create Firebase Auth user
    → Create PostgreSQL profile
    → Assign role per organization/tenant
    → Webhook to B2B / QCom services
    → On deprovision: revoke sessions + tokens, mark inactive
```

### Authentication

- Per-tenant bearer token (pre-shared, rotated 90 days)
- Rate limited: 100 req/min per tenant
- Just-in-time (JIT) provisioning: first SAML/OIDC login auto-creates profile if SCIM not yet synced

---

## Logging & Audit Trails

### Security Events

Every security-sensitive action across the platform is logged as an immutable audit event:

| Event | Payload | Retention | Source |
|-------|---------|-----------|--------|
| `auth.login` | `{userId, method, deviceFingerprint, geo, ip, riskScore}` | 1 year | Auth Service |
| `auth.logout` | `{userId, sessionId}` | 1 year | Auth Service |
| `auth.failed` | `{identifier, method, reason, ip}` | 1 year | Auth Service |
| `auth.token_refreshed` | `{userId, tokenFamilyId, oldTokenFingerprint}` | 1 year | Auth Service |
| `auth.recovery_used` | `{userId, recoveryMethod}` | 2 years | Auth Service |
| `order.created` | `{orderId, userId, amountPaisa, storeId}` | 7 years | Order Service |
| `order.status_changed` | `{orderId, fromStatus, toStatus, actorId}` | 7 years | Order Service |
| `payment.initiated` | `{paymentId, orderId, amountPaisa, provider}` | 7 years | Payment Service |
| `payment.confirmed` | `{paymentId, gatewayTxId, method}` | 7 years | Payment Service |
| `payment.refunded` | `{paymentId, reason, riskScore}` | 7 years | Payment Service |
| `admin.action` | `{adminId, action, targetType, targetId, changes}` | 7 years | Admin Service |
| `api.key_rotated` | `{keyId, rotatedBy, reason}` | 2 years | Secrets Manager |
| `permission.denied` | `{userId, resource, requiredRole, actualRole}` | 90 days | Auth Middleware |

### Audit Trail Implementation

- **OrderEvent table:** Immutable append-only log of all order state transitions. Used for dispute resolution, refund audit, and operations analytics. No UPDATE, no DELETE — only INSERT.
- **Application logs:** Structured JSON via Pino with `X-Correlation-ID` for distributed tracing. Shipped to OpenSearch via Fluentd (Stage 2+).
- **Security events:** Published to `audit.events` Redpanda topic (Stage 3+). Consumed by SIEM for correlation and alerting.
- **Database audit:** PostgreSQL `pgaudit` extension enabled on `users`, `payments`, `orders` tables (Stage 2+).

### PII Masking in Logs

| Field | Masked Format | Implemented |
|-------|--------------|-------------|
| Phone | `+91 98765 *****` | Stage 1 |
| Email | `u***@example.com` | Stage 1 |
| Address | Street name only, house number redacted | Stage 1 |
| IP address | First 3 octets only (`192.168.1.x`) | Stage 2 |
| Payment token | `pay_****` | Stage 2 |
| Device ID | SHA-256 hash | Stage 2 |

---

## CI/CD Security

| Stage | Control | Enforcement | Status |
|-------|---------|-------------|--------|
| Commit | Secret scanning pre-commit (`truffleHog` via Husky) | Blocks commit on match | ✅ Stage 1 |
| Commit | Lint-staged runs ESLint security plugin | Blocks commit on error | ✅ Stage 1 |
| Install | `pnpm install --frozen-lockfile` | Blocks CI if lockfile differs | ✅ Stage 1 |
| Install | `ignore-scripts=true` with explicit allowlist | Prevents arbitrary postinstall code | ✅ Stage 1 |
| Build | SAST (SonarQube) | Quality Gate must pass | ❌ Stage 2 |
| Build | SBOM generation (`syft` / `trivy sbom`) | Stored with image digest | ❌ Stage 2 |
| Build | Container scanning (Trivy) | Blocks build on critical/high CVEs | ❌ Stage 2 |
| Build | Image signing (Cosign / Sigstore) | Verified at admission | ❌ Stage 3 |
| PR | Dependabot alerts reviewed | Manual gate before merge | ✅ Stage 1 |
| PR | Dependency audit (`pnpm audit`) | Warning in CI | ✅ Stage 1 |
| Deploy | WAF enabled in front of Gateway | Blocks OWASP CRS patterns | ❌ Stage 2 |
| Deploy | PostgreSQL `pgaudit` enabled | Audit trail for data access | ❌ Stage 2 |
| Post-deploy | DAST (OWASP ZAP active scan) | Non-blocking info stage | ❌ Stage 2 |

### Supply Chain Defenses

| Threat | Mitigation |
|--------|-----------|
| Malicious npm package | `pnpm install --frozen-lockfile`, `ignore-scripts=true`, Dependabot auto-merge disabled for minor/patch |
| Dependency confusion | `pnpm.packageExtensions` allowlist in `package.json`. No unscoped package names. |
| Lockfile poisoning | Lockfile version pinned in CI. `pnpm-lock.yaml` reviewed on PR. |
| Compromised CI runner | Short-lived OIDC tokens (no static CI secrets). Ephemeral runners. |
| Tag hijacking | `pnpm publish --no-git-tag-version` prevents tag-based supply chain attacks. |

---

## Mobile App Security Hardening

### Android

| Measure                 | Implementation                          |
| ----------------------- | --------------------------------------- |
| Root detection          | SafetyNet Attestation API (Stage 2)     |
| Screen capture blocking | `FLAG_SECURE` on payment screens        |
| APK tamper detection    | Play Integrity API (Stage 2)            |
| Obfuscation             | ProGuard / R8 enabled in release builds |
| Dynamic code loading    | Disabled — no `DexClassLoader`          |

### iOS

| Measure                   | Implementation                                              |
| ------------------------- | ----------------------------------------------------------- |
| Jailbreak detection       | `amIEncrypted` check + sandbox verification (Stage 2)       |
| Screen recording blocking | `UIScreen.capturedDidChangeNotification` on payment screens |
| IPA tamper detection      | App Store receipt validation (Stage 2)                      |
| Keychain access           | `kSecAttrAccessibleWhenUnlockedThisDeviceOnly`              |

---

## Security Incident Response

### Incident Severity Levels

| Level | Definition                                  | Response Time | Escalation           |
| ----- | ------------------------------------------- | ------------- | -------------------- |
| P0    | Active data breach, compromised credentials | < 15 min      | CISO + CEO           |
| P1    | Confirmed vulnerability, payment fraud wave | < 1 hr        | CISO + Security Lead |
| P2    | Suspicious activity, rate limit bypass      | < 4 hr        | Security Lead        |
| P3    | Policy violation, minor misconfiguration    | < 24 hr       | Engineering Lead     |

### Incident Response Process

1. **Detect** — Monitoring alerts (OpenSearch, Sentry, Firebase Crashlytics)
2. **Triage** — Security lead assesses severity within SLA
3. **Contain** — Revoke credentials, block IPs, rollback feature flag
4. **Investigate** — Pull logs, trace correlation IDs, identify root cause
5. **Remediate** — Deploy fix, rotate secrets, update security rules
6. **Report** — Post-mortem within 72h, notify affected users (if PII compromised)

### Incident Playbooks

| Scenario                        | Playbook                                                           |
| ------------------------------- | ------------------------------------------------------------------ |
| API key leaked on GitHub        | Rotate key immediately. Audit logs for unauthorized access.        |
| User reports unauthorized order | Verify JWT claims, check device fingerprint, reverse transaction.  |
| Rate limit bypass detected      | Block offending IPs, update throttling rules, audit all endpoints. |
| PII in production logs          | Purge log entries, fix PII masking rule, rotate log sink.          |
| DDoS on API Gateway             | Enable Cloud Armor / WAF rate limiting, scale up gateway replicas. |

---

## Security Testing

### Automated

| Test Type                  | Tool                                    | Frequency    | Coverage                    |
| -------------------------- | --------------------------------------- | ------------ | --------------------------- |
| SAST                       | ESLint security plugin + SonarQube      | Every PR     | All source code — SonarQube CI gate: Quality Gate must pass (no new blocker/critical issues). SonarQube server: `sonarqube.faltu.internal`, integration via `sonar-scanner` GitHub Action |
| SCA (dependency scan)      | Dependabot + `pnpm audit`               | Daily        | All packages                |
| Secret scanning            | `truffleHog` pre-commit hook (Husky) + GCP Secret Scanner | Every commit | Staged files (pre-commit) + full history (CI) |
| SBOM generation            | `syft` / `trivy sbom`                   | Every build  | All container images        |
| Container scanning         | Trivy / GCP Artifact Analysis           | Every build  | All Docker images           |
| Image signing              | Cosign / Sigstore (keyless)             | Every build  | All production images       |
| Admission policy test      | Kyverno / OPA Gatekeeper (CI dry-run)   | Every PR     | All K8s manifests           |
| Firestore rules test       | Firebase Emulator Suite                 | Every PR     | All Firestore collections   |
| API security tests         | Custom Jest test suite                  | Every PR     | All authenticated endpoints |
| DAST                       | OWASP ZAP (active scan)                 | Weekly       | All API endpoints in staging — CI stage after deploy, non-blocking (info only) |

### Manual

| Test Type          | Frequency  | Scope                             |
| ------------------ | ---------- | --------------------------------- |
| Penetration test   | Quarterly  | Full application + infrastructure |
| Bug bounty program | Continuous | External researcher submissions   |
| Compliance audit   | Annually   | PCI DSS, DPDP Act, GDPR           |

---

## Security Checklist (Per Release)

- [ ] All endpoints have Zod input validation
- [ ] No `console.log` of request/response bodies
- [ ] Firebase Security Rules tested against worst-case access
- [ ] Dependabot alerts reviewed and patched
- [ ] `.env` files not committed
- [ ] Sentry error grouping checked for PII leaks
- [ ] Database backups encrypted and tested for restore
- [ ] Rate limiting configured for new endpoints
- [ ] Webhook signatures verified with `timingSafeEqual`
- [ ] Passkey ceremony: server issues challenge, client signs, server verifies (no client-side challenge mutation)
- [ ] DPoP proof validation: `htm`/`htu` match, `jti` not replayed, `ath` matches token hash
- [ ] Session created on login, validated on every request, revoked on logout
- [ ] Refresh token rotation with family-based replay detection
- [ ] RBAC tested with all 9 roles on modified endpoints
- [ ] JWT algorithm whitelist enforced (`RS256` / `ES256` only — no `alg: none`)
- [ ] pnpm lockfile version pinned and `--frozen-lockfile` enforced in CI
- [ ] SBOM generated and stored for every build
- [ ] Postinstall scripts disabled globally (`ignore-scripts=true`) with explicit allowlist
- [ ] Firestore Security Rules tested via emulator suite in CI
- [ ] No demo credentials or known-weak values in `.env.example`
- [ ] Secret scanning (truffleHog) passes on all new commits

---

## Security Audit Findings & Remediation

**Last Updated:** 2026-07-19

Findings from the 2026 comprehensive security audit, mapped to the OWASP API Security Top 10 (2023), CIS Kubernetes Benchmark, and industry incident patterns from Hacker News, Reddit, GitHub, and X (Twitter). Prioritised by severity.

### P0 — Critical (Immediate)

| # | Finding | OWASP / Source | Recommendation | Owner | Due |
|---|---------|---------------|---------------|-------|-----|
| 1 | **Custom JWT algorithm whitelist missing.** `admin.auth().verifyIdToken()` is safe (Firebase enforces RS256), but service-to-service and SCIM JWTs may use `jsonwebtoken.verify()` without explicit `algorithms` parameter, accepting `alg: none`. | OWASP API2:2023, CVE-2022-23529 (jsonwebtoken) | Add explicit `algorithms: ['RS256', 'ES256']` to every `jwt.verify()` call for non-Firebase tokens. Reject any algorithm outside the whitelist. | API Gateway team | Stage 2 |
| 2 | **Firestore Security Rules not tested in CI.** Rules are deployed without automated test coverage. 103/200 iOS apps scanned in 2026 had open Firebase databases. | RedHunt Labs Firebase Wave 10, vibe-coding surge | Add `firebase emulators:exec` to CI. Test every collection path with worst-case access patterns. Fail build if rules are permissive. | Mobile + SRE | Stage 2 |
| 3 | **Refresh token rotation lacks grace period.** Network partitions can cause false-positive family revocations, permanently locking legitimate users. | Cloudflare workers-oauth-provider #43, RFC 9700 | Implement 30s grace window where both old and new refresh tokens in a family are accepted. After grace expires, revoke family on old-token reuse. | Identity team | Stage 2 |
| 4 | **`--frozen-lockfile` not enforced in CI.** `pnpm-lock.yaml` is committed but CI may silently update it. Supply-chain attacks hit 1.2M+ malicious packages in 2025 (Shai-Hulud worm, axios compromise). | Sonatype 2026 report, Unit 42 npm threat landscape | Use `pnpm install --frozen-lockfile` in all CI pipelines. Fail build if lockfile differs from manifest. | Platform team | Stage 1 |
| 5 | **No SBOM generation.** No software bill of materials for any service. Incident response cannot trace which dependencies were affected by a disclosed CVE. | Mastra AI attack Jul 2026, Microsoft dependency confusion May 2026 | Add `syft` or `trivy sbom` to every build pipeline. Store SBOMs in artifact registry with the image digest. | Platform team | Stage 2 |

### P1 — High

| # | Finding | OWASP / Source | Recommendation | Owner | Due |
|---|---------|---------------|---------------|-------|-----|
| 6 | **BFF session cookie missing `__Host-` prefix.** `SameSite=Strict` alone does not prevent a sibling subdomain from planting a parent-domain cookie with the same name. | OWASP API8:2023, cookie hardening | Draft remediation in PR #95: production uses `__Host-faltu_session` with `Secure`, `Path=/`, no `Domain`; legacy `faltu_session` is ignored and expired on cookie issue/clear. Requires CI and rollout review. | Web team | Stage 2 |
| 7 | **No API inventory / shadow-API detection.** Undocumented endpoints are the top discovery vector. 58% of orgs monitor APIs less than daily. | Salt Security 2024, 2026 API security surveys | Add route-registry middleware logging every URL pattern at startup. Alert on untracked patterns in production. | API Gateway team | Stage 2 |
| 8 | **No WAF.** Custom Express gateway has no Web Application Firewall — no SQLi, XSS, or SSRF protection beyond Zod validation. | OWASP API7:2023 (SSRF), API8:2023 | Deploy Cloud Armor or AWS WAF in front of the gateway. Enable OWASP CRS rules. | SRE | Stage 2 |
| 9 | **Postinstall scripts enabled in CI.** npm lifecycle scripts run arbitrary code during `npm install`. Postinstall hooks are the primary supply-chain malware execution path. | Shai-Hulud 2025/2026, axios C2 campaign Mar 2026 | Set `ignore-scripts=true` globally. Allowlist only packages that require native compilation. Enforce in CI with `npm config set ignore-scripts true`. | Platform team | Stage 1 |
| 10 | **DPoP proof `iat` window at 60s.** Industry standard tightened to 30s in 2026. 60s is vulnerable to network-level replay across regions. | RFC 9449, OAuth 2.1 draft | Already updated to 30s (plus 5s clock-skew). Verify deployment matches this contract. | API Gateway team | Stage 2 |

### P2 — Medium (Architectural)

| # | Finding | OWASP / Source | Recommendation | Owner | Due |
|---|---------|---------------|---------------|-------|-----|
| 11 | **No Pod Security Standards.** No `restricted` or `baseline` PSA labels on any namespace. Pods can run as root with default capabilities. | CIS K8s Benchmark 1.9, OWASP K8s Top 10 K01 | Label all namespaces `pod-security.kubernetes.io/enforce=restricted`. Enforce `runAsNonRoot`, `readOnlyRootFilesystem`, `drop: ["ALL"]`. | Platform / SRE | Stage 2 |
| 12 | **Secrets injected as env vars.** `DATABASE_URL`, `RAZORPAY_KEY_SECRET` etc. are in process environment — visible via `/proc` and `kubectl exec`. | K8s security guide 2026, OWASP K8s Top 10 | Migrate to projected volume mounts or Vault sidecar for all secrets. Never secrets-as-env-vars in production. | Platform / SRE | Stage 2 |
| 13 | **No Network Policies.** Default K8s networking allows all pod-to-pod traffic (flat east-west). No microsegmentation between services. | OWASP K8s Top 10 K05 | Apply `default-deny` NetworkPolicy in every namespace. Add explicit allow rules for required communication paths only. | SRE | Stage 2 |
| 14 | **No admission controller.** No OPA Gatekeeper or Kyverno enforcement at pod admission. Config drift goes undetected. | OPA Gatekeeper / Kyverno best practices 2026 | Deploy Kyverno with policies for: no `latest` image tags, no privileged containers, required resource limits, registry allowlist. | Platform / SRE | Stage 2 |
| 15 | **No image signing.** Container images are not signed with Cosign/Sigstore. Supply-chain integrity cannot be verified at admission. | SLSA supply chain, Cosign / Sigstore | Sign all images with Cosign (keyless via Sigstore). Enforce signature verification via Kyverno admission rule. | Platform / SRE | Stage 3 |

### P3 — Improvement (Defense-in-Depth)

| # | Finding | OWASP / Source | Recommendation | Owner | Due |
|---|---------|---------------|---------------|-------|-----|
| 16 | **No Firestore write-rate enforcement.** Rider location writes are app-limited but there is no server-side guard against a malicious or buggy client flooding Firestore. | Firebase data breach series 2026 | Implement server-side rate limiting via a Cloud Function that tracks write timestamps per device in Firestore (or use a Redis-backed rate-limiter called from the Logistics Service before writing to Firestore). | Mobile + SRE | Stage 2 |
| 17 | **OPA/Cedar policies not tested in CI.** ABAC policies are versioned but have no automated test coverage. | ADR-026, policy-as-code best practices | Add `opa test` or Cedar CLI tests in CI. Coverage gate: every policy needs a test. | Identity team | Stage 2 |
| 18 | **OpenFGA cache TTL (1s) may cause staleness.** Zanzibar deployments typically use 5-30s cache for non-critical paths. | OpenFGA production checklist | Use `MINIMIZE_LATENCY` consistency for reads; `HIGHER_CONSISTENCY` for payment/refund checks. | Identity team | Stage 2 |
| 19 | **mTLS deferred to Stage 3.** Internal traffic currently uses plain HTTP through the gateway. Zero-trust principle violated. | NIST SP 800-207, Kong, Wiz | Accelerate mTLS to Stage 2 via service account tokens + VPC firewall. Evaluate mesh when >20 services. | Platform / SRE | Stage 2 |
| 20 | **No security event correlation.** Fraud alerts, auth failures, and rate-limit hits are siloed in separate systems. | ACMSI retail security report 2026-2030 | Build security event pipeline: fraud + auth + API abuse → OpenSearch. Create unified security dashboard. | Security lead | Stage 2 |
| 21 | **Demo credentials in `.env.example`.** `EXPO_PUBLIC_DEMO_PASSWORD`, `OTP_HMAC_SECRET=change-this-in-production` are in version control. | Secret scanning best practices | Remove demo credentials from committed example files. Use placeholder markers only (`<your-key-here>`). | All teams | Stage 1 |
| 22 | **Secret scanning not enforced at gate.** `truffleHog` runs but findings do not block commits or PRs. | 2026 supply chain patterns | Configure Husky pre-commit hook to abort on matches. In CI, fail build on any `truffleHog` finding. | Platform team | Stage 2 |
| 23 | **Passkey enrollment can be dismissed permanently.** After 3 dismissals the interstitial is suppressed — users may never adopt the only phishing-resistant auth option. | ADR-023, FIDO Alliance 2026 | After 3 dismissals show a softer nudge in Security Center settings (badge, notification count) instead of full suppression. Never force enrollment. | Mobile team | Stage 2 |
| 24 | **Firebase custom claims nearing 1000-byte limit.** 9 roles + per-store permissions + org context may exceed Firebase's claim size restriction. | ADR-038, Firebase docs | Monitor claim size. Plan migration to Redis-backed lookup when claims exceed 500 bytes. | Identity team | Stage 2 |

### Firebase Claims Size Management

Current claims structure: 9 roles + per-store permissions + org context estimated at ~600 bytes. Growing toward 1000-byte Firebase limit.

**Strategy:**
- Stage 1: Minimize claims payload — store only `role` and `store_ids[]` in claims; look up org/permissions from Redis
- Stage 2: Migrate claims to Redis-backed lookup — JWT carries only `userId` + `sessionId`; Session Manager resolves permissions at request time
- Monitoring: Alert if claims payload > 750 bytes (80% of limit) — `@faltu/monitoring` emits `auth.claims_size` metric on every token issue
- CI gate: `bundled_claims_size > 750` → warning in CI, `> 900` → hard failure

### P4 — Future (Stage 3+)

| # | Finding | Source | Recommendation | Owner | Due |
|---|---------|--------|---------------|-------|-----|
| 25 | **No runtime container security.** Falco/Tetragon not deployed. Container escapes or anomalous process execution go undetected. | Container escape CVEs, eBPF security 2026 | Deploy Falco with rules for: unexpected shell, sensitive file reads, crypto mining processes. | SRE | Stage 3 |
| 26 | **No cluster-compromise DR playbook.** DR plan covers data stores only. A compromised kubelet or RBAC escalation has no recovery procedure. | Ransomware defense 2026 | Add cluster-compromise playbook: isolate namespace, rotate all SA tokens, revoke kubeconfigs, rebuild nodes. | SRE | Stage 3 |
| 27 | **No post-quantum readiness.** No plan for PQ TLS or hybrid JWT signatures. NIST PQC standards are published (ML-KEM, ML-DSA). | NIST PQC standards 2024-2026 | Monitor PQC adoption in cloud providers. Plan hybrid certs (ECDSA + ML-DSA) in Stage 4. | Architecture | Stage 4 |

---

## Changelog

| Date | Change |
|------|--------|
| 2026-07-25 | Added CI/CD Security, Logging & Audit Trails, Changelog sections |
| 2026-07-24 | Updated Stage 1 controls to include ownership checks on orders/payments |
| 2026-07-19 | Initial audit findings and threat model |

---

### 2026 Threat Patterns

| Pattern | Relevance to Faltu | Mitigation |
|---------|-------------------|------------|
| **npm worm attacks** (Shai-Hulud: 180→800 packages) | High — monorepo with workspace packages and heavy npm tree | `ignore-scripts=true`, pinned lockfile, `minimumReleaseAge` (pnpm 11+) |
| **AI coding tool credential theft** (Amazon Q CVE-2026-12957/8, Cursor, Mastra) | Medium — MCP ops-server and AI Shopping Assistant use similar patterns | Review all MCP server configs in `packages/ops-mcp-server`. No automatic execution of untrusted workspace configs. |
| **Firebase misconfiguration cascade** (4.8% of apps affected) | Conditional on future Firestore adoption. The current real-time gateway uses WebSockets. | Automated rules testing in CI. Quarterly audit of all collections. |
| **OAuth 2.1 enforcement** (Spotify 2025 cutover, PKCE mandatory) | Medium — BFF pattern handles OAuth server-side | Verify PKCE is enforced on all OAuth flows through the BFF. DPoP validation covers sender-constraining. |
| **Retail/e-commerce credential stuffing + session hijacking** (46% of retail breaches involve customer PII) | High — buyer and staff sessions protect payment and personal data | DPoP, passkey-first auth, device binding, risk scoring. Audit session revocation latency. |

## Public image boundary

Public image uploads accept canonical base64 JPEG, PNG or WebP only; the byte signature must match the optional declared MIME and the decoded payload is capped at 5 MB. Stored-object retrieval re-sniffs bytes and derives the response MIME rather than trusting metadata, sends `X-Content-Type-Options: nosniff`, and returns private, legacy-proof, missing-metadata and unsupported-byte records as non-cacheable 404s. The backend may still generate a deterministic SVG placeholder for a catalog product or store; user-supplied SVG, HTML, documents and unknown binary are never accepted or served as stored public images.

**Never store rider KYC, identity documents, bank evidence, vehicle documents, face/liveness artifacts or other personal evidence in this public image pipeline.** Those workflows remain disabled until a separate private evidence store has authenticated applicant/reviewer access, object-level authorization, encryption, short-lived access, retention/deletion controls and audit logging. This image hardening does not implement or approve KYC collection.
