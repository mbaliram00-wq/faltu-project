# Authentication Guide

**Last Updated:** 2026-11-23
**Status: Partial** — Stage 1 phone OTP and Redis-backed opaque sessions are implemented; Firebase / passkeys / DPoP are planned.

> **Code:** `packages/utils/src/auth.ts` · `apps/backend/monolith/src/auth-otp.ts` · `auth-partner.ts` · `auth-revoke.ts` · **HTTP:** [API.md](./API.md) · **Threat model:** [SECURITY.md](./SECURITY.md)
> **AuthZ:** [AUTHORIZATION.md](./AUTHORIZATION.md) · **Status:** [IMPLEMENTATION_STATUS.md](./IMPLEMENTATION_STATUS.md) · **Swiggy parity evidence:** [audit/swiggy-partner-auth-evidence.md](./audit/swiggy-partner-auth-evidence.md)

---

## 1. Stage 1 — Implemented

| Topic | Reality |
| --- | --- |
| Mechanism | Random opaque bearer session token; it is **not a JWT**. The token's SHA-256 digest indexes a server-side Redis session record. |
| Token generation / lookup | `node:crypto` random bytes + SHA-256 session key; session resolution in `packages/utils/src/auth.ts` |
| OTP digest | HMAC-SHA256 keyed by `OTP_HMAC_SECRET`; this secret is **not** a JWT signing key. |
| Login endpoint | `POST /auth/otp/send` → `POST /auth/otp/verify` (phone + OTP) |
| Partner login | `POST /auth/partner/register` → `POST /auth/otp/verify` with `role: "partner"` |
| Session | `POST /auth/refresh` (single-use 7-day opaque refresh token bound to the role at issuance) · `POST /auth/logout` (server-side revoke) |
| Browser session | ADR-024: production uses HttpOnly `__Host-faltu_session` (`Path=/`, `Secure`, no `Domain`); development/test use `faltu_session`. CSRF remains non-HttpOnly `faltu_csrf`; refresh remains HttpOnly `faltu_refresh` (`Path=/auth`). Cookies use `SameSite=Strict`. Web consoles do not persist bearer tokens in `localStorage`. |
| Session record | `sub`, database-derived `role`, optional database-backed `storeId`, session-family `jti`, and restriction state live in Redis; claims are not self-authenticating JWT claims. |
| Access session TTL | 24 hours by default (`SESSION_TTL_SEC`) |
| Middleware | `expressAuth` (opaque bearer resolution + server-set `authSource=bearer`) + `attachCookieAuth` (cookie resolution + `authSource=cookie`) + `revocationGuard` + current-account guard + `requireAuth` (hard 401) |

### Public routes (no auth)

- `GET /health`
- `GET /openapi.json`
- `GET /openapi.yaml`

All `/orders`, `/payments`, `/inventory` routes use `requireAuth`.

### Middleware behavior

```text
Authorization: Bearer <opaque-session-token>   (or the HttpOnly session cookie)
        │
        ▼
  expressAuth ── invalid/missing → req.user unset (anonymous)
  attachCookieAuth ── cookie present → req.user = cookie principal
        │ both
        ▼
  revocationGuard ── session revoked → 401 UNAUTHORIZED
        │ alive
        ▼
  requireAuth ── no user → 401 UNAUTHORIZED
        │
        ▼
  handler (may check ownership / role)
```

Invalid or expired opaque bearer session tokens now return 401 directly from `expressAuth`; a missing header stays anonymous.

### Current account role enforcement (HTTP and refresh)

Every authenticated HTTP request loads the current `User.deletedAt` and `User.role` from PostgreSQL. The role in the Redis session must match the current database role. If the role has changed, the request is rejected with 401 and that login's session family is revoked; the user must authenticate again.

Refresh credentials also bind the role at issuance. `POST /auth/refresh` compares the stored role with the current database role before creating a successor session. A role mismatch revokes the session family and returns 401. Pre-upgrade refresh rows do not contain an issuance role; they are consumed and rejected, so users holding those older credentials must complete OTP sign-in once after this rollout. Store-scoped roles still require an active Staff assignment for the session store, and partners still require current ownership of the selected outlet.

### Browser CSRF authentication-source enforcement

The global middleware records whether the request was authenticated by a successfully resolved bearer token or by the HttpOnly session cookie. Only the former bypasses CSRF validation. The mere presence of an `Authorization` header (including Basic, unknown schemes or an empty Bearer value) does not bypass the double-submit check.

## 2. Phone + OTP login

| Step | Endpoint | Notes |
| --- | --- | --- |
| 1 | `POST /auth/otp/send` `{ phone, role? }` | 6-digit code, stored as an HMAC-SHA256 digest keyed by `OTP_HMAC_SECRET` in Redis (`faltu:auth:otp:*`, 5-minute TTL), compared and atomically consumed once. Phone/global send and verification limits are enforced server-side. Response carries the **server-driven policy**: `{ otpLength, expiresIn, resendAfter, remainingAttempts }` — the client renders the countdown, it never decides it. |
| 2 | `POST /auth/otp/verify` `{ phone, code, role?, acceptRoles? }` | Buyer path: find-or-create the buyer, create a random opaque session and store the session record in Redis. Any other accepted role for an unknown phone is 403 `ROLE_MISMATCH` and does **not** create a buyer. `acceptRoles` is a constraint; the issued role is the database role. Partner path (`role: "partner"`): complete a staged registration, add an outlet for an existing partner, or sign in a known partner — the response then carries `outlets[]`. Store-scoped roles get `storeId` from an active `Staff` row. |
| 3 | `POST /auth/refresh` `{ token }` or the HttpOnly refresh cookie | Single-use random 7-day refresh token bound to the issuance role → new opaque access session **in the same session family** (`jti` preserved), only when the current DB role still matches. Older role-less refresh rows are rejected; OTP sign-in is required. |
| 4 | `POST /auth/logout` `{ token? }` | Revokes the session id (Redis deny-list `faltu:auth:revoked:<jti>`), drops the presented refresh token, clears the session + CSRF cookies. |

`role` is never trusted for authorization: the server decides the role from the database, and a phone that is not the requested role is refused (`ROLE_MISMATCH`).

## 3. Partner registration (Swiggy partner-app parity)

Swiggy's owner app: registered phone → OTP → "enter restaurant details" → the restaurant appears in the console. Faltu mirrors that shape without the CKYC/PAN screen:

| Step | Endpoint | Notes |
| --- | --- | --- |
| 1 | `POST /auth/partner/register` `{ name, phone, restaurantName, location?, cuisine?, state? }` | Stages the details in Redis for 15 min (`faltu:auth:partner:pending:<phone>`) and sends the OTP. 202 with the OTP policy. 409 `ALREADY_REGISTERED` when the phone already has a non-partner account — `User.role` holds a single role, so a buyer is never silently promoted (support promotes them). An existing partner may register another outlet. |
| 2 | `POST /auth/otp/verify` `{ phone, code, role: "partner" }` | Creates `User(role=partner)` + the first `Store` — closed (`isOpen=false`, `intakeMode=CLOSED`) and **unapproved** (`approvedAt = null`). Response: `{ token, refreshToken, userId, role, storeId, outlets[] }`. |
| 3 | `POST /stores/:storeId/approve` (admin) | Stamps `Store.approvedAt`. Until then the partner gets 403 on `PATCH /stores/:storeId/open` and `.../intake` — a restaurant cannot approve itself. |
| 4 | `GET /me/stores` | The partner's outlets (`id`, `name`, `isOpen`, `intakeMode`, `approvedAt`). |
| 5 | `POST /me/switch-store` `{ storeId }` | Updates the current access-session record's active outlet scope in Redis. Bearer callers receive the same opaque token; cookie callers keep their existing HttpOnly cookie unchanged (no empty or replacement cookie is set). No access or refresh credential is minted, and the shared session family remains unchanged for logout/revocation. |

## 4. Local demo-session minting

`pnpm mint-token` bypasses OTP and creates a Redis session for a seeded demo identity. It is disabled unless both guards are explicitly set:

```bash
NODE_ENV=development ALLOW_DEV_SESSION_MINT=1 pnpm mint-token buyer
```

The script refuses to run unless `NODE_ENV=development` and `ALLOW_DEV_SESSION_MINT=1`. Use only with isolated local Redis and seeded demo accounts. Never point this script at shared, staging or production Redis. The printed credential is an opaque bearer session token; keep it private.

Normal buyer, rider and partner authentication must use the OTP flow. `AUTH_DEV_LOGIN` is a separate local-only API bypass and must remain disabled outside isolated development.

## 5. Client usage

```http
Authorization: Bearer <token>
Content-Type: application/json
X-Request-Id: <optional-uuid>
```

Cookie mode (ADR-024) is for browser clients: the `faltu_session` cookie is HttpOnly, mutating requests must echo `faltu_csrf` in `x-csrf-token` (double-submit). Bearer requests skip the CSRF check.

## 6. Error shapes

```json
{ "error": { "code": "UNAUTHORIZED", "message": "Authentication required" } }
```

See [ERROR_HANDLING.md](./ERROR_HANDLING.md).

## 7. Planned identity (Stage 2+)

| ADR / topic | Intent | Stage |
| --- | --- | --- |
| ADR-038 Firebase Auth | Phone OTP identity | Deferred (Faltu has its own OTP) |
| ADR-023 Passkeys | Passkey-first | 3.5 |
| ADR-024 BFF tokens | Browser session cookies | 3.5 (cookie mode shipped) |
| ADR-025 DPoP | Sender-constrained tokens | 3.5 |
| ADR-027 Session manager | Server sessions | 3.5 |

Do not implement clients against Planned flows until listed Live in IMPLEMENTATION_STATUS.

## 8. Security considerations

- Short-lived tokens + refresh; refresh tokens are single-use and rotated.
- Logout is server-side: the session id goes on a deny-list, so every token minted for that login dies (not just the cookies).
- `User.phone` is unique — one account per phone.
- `OTP_HMAC_SECRET` protects OTP digests; rotate it with a coordinated redeploy ([SECRETS_MANAGEMENT.md](./SECRETS_MANAGEMENT.md)).
- Access tokens are opaque bearer credentials resolved from Redis. Store them in platform secure storage and never log or expose them.
- TLS at edge in production (not terminated in monolith today).
- Never log raw tokens (Pino redaction in logger).

## 9. Testing

- Unit: `packages/utils/src/auth.test.ts`, `apps/backend/monolith/src/auth-otp.test.ts`, `auth-partner.test.ts`, `auth-revoke.test.ts`
- Integration: `apps/backend/monolith/src/auth-partner.integration.test.ts` (register → verify → approval gate → logout)
- Manual: ONBOARDING first API call

## 10. Troubleshooting

See [TROUBLESHOOTING.md](./TROUBLESHOOTING.md) § Authentication.

## 11. References

- [AUTHORIZATION.md](./AUTHORIZATION.md)
- [audit/swiggy-partner-auth-evidence.md](./audit/swiggy-partner-auth-evidence.md)
- ADRs 023–028, 038


## Payment callback authentication (current composition)

The composed monolith disables legacy `POST /payments/webhook` (404) and client-callable `POST /payments/:id/confirm` (403). The isolated non-production YouPI callback authenticates a provider-signed payload and durably stores an advisory receipt; it **never** confirms money or advances an order. See [WEBHOOKS_REFERENCE.md](./WEBHOOKS_REFERENCE.md).
