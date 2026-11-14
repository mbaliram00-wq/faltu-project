# Authentication Guide

**Last Updated:** 2026-10-20
**Status: Partial** — Stage 1 JWT + phone OTP login are Implemented; Firebase / passkeys / BFF / DPoP are Planned.

> **Code:** `packages/utils/src/auth.ts` · `apps/backend/monolith/src/auth-otp.ts` · `auth-partner.ts` · `auth-revoke.ts` · **HTTP:** [API.md](./API.md) · **Threat model:** [SECURITY.md](./SECURITY.md)
> **AuthZ:** [AUTHORIZATION.md](./AUTHORIZATION.md) · **Status:** [IMPLEMENTATION_STATUS.md](./IMPLEMENTATION_STATUS.md) · **Swiggy parity evidence:** [audit/swiggy-partner-auth-evidence.md](./audit/swiggy-partner-auth-evidence.md)

---

## 1. Stage 1 — Implemented

| Topic | Reality |
| --- | --- |
| Mechanism | Bearer JWT, **HS256**, signed with `OTP_HMAC_SECRET` |
| Library | `jose` via `@faltu/utils/auth` |
| Login endpoint | `POST /auth/otp/send` → `POST /auth/otp/verify` (phone + OTP) |
| Partner login | `POST /auth/partner/register` → `POST /auth/otp/verify` with `role: "partner"` |
| Session | `POST /auth/refresh` (single-use 7-day refresh token) · `POST /auth/logout` (server-side revoke) |
| Browser session | ADR-024: production uses HttpOnly `__Host-faltu_session` (`Path=/`, `Secure`, no `Domain`); development/test use `faltu_session`. CSRF remains non-HttpOnly `faltu_csrf`; refresh remains HttpOnly `faltu_refresh` (`Path=/auth`). Cookies use `SameSite=Strict`. Web consoles do not persist bearer tokens in `localStorage`. |
| Claims | `sub` (user id), `role` (default `buyer`), optional `storeId`, `jti` (session id) |
| TTL | 24 hours (`setExpirationTime('24h')`) |
| Middleware | `expressAuth` (optional parse) + `attachCookieAuth` (cookie parse) + `requireAuth` (hard 401) + `revocationGuard` |

### Public routes (no auth)

- `GET /health`
- `GET /openapi.json`
- `GET /openapi.yaml`

All `/orders`, `/payments`, `/inventory` routes use `requireAuth`.

### Middleware behavior

```text
Authorization: Bearer <jwt>   (or the HttpOnly session cookie)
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

Invalid or expired Bearer tokens now return 401 directly from `expressAuth`; a missing header stays anonymous.

## 2. Phone + OTP login

| Step | Endpoint | Notes |
| --- | --- | --- |
| 1 | `POST /auth/otp/send` `{ phone, role? }` | 6-digit code, sha256-hashed in Redis (`faltu:auth:otp:*`, 5-min TTL), timing-safe compare. 5 sends/phone/hour, 5 verifies/phone/15 min. Response carries the **server-driven policy**: `{ otpLength, expiresIn, resendAfter, remainingAttempts }` — the client renders the countdown, it never decides it. |
| 2 | `POST /auth/otp/verify` `{ phone, code, role?, acceptRoles? }` | Buyer path: find-or-create the buyer, issue the JWT. Any other accepted role for an unknown phone is 403 `ROLE_MISMATCH` and does **not** create a buyer. `acceptRoles` is a constraint; the issued role is the database role. Partner path (`role: "partner"`): complete a staged registration, add an outlet for an existing partner, or sign in a known partner — the response then carries `outlets[]`. Store-scoped roles get `storeId` from an active `Staff` row. |
| 3 | `POST /auth/refresh` `{ token }` or the HttpOnly refresh cookie | Single-use 7-day refresh token → new access token **in the same session** (`jti` preserved). |
| 4 | `POST /auth/logout` `{ token? }` | Revokes the session id (Redis deny-list `faltu:auth:revoked:<jti>`), drops the presented refresh token, clears the session + CSRF cookies. |

`role` is never trusted for authorization: the server decides the role from the database, and a phone that is not the requested role is refused (`ROLE_MISMATCH`).

## 3. Partner registration (Swiggy partner-app parity)

Swiggy's owner app: registered phone → OTP → "enter restaurant details" → the restaurant appears in the console. Faltu mirrors that shape without the CKYC/PAN screen:

| Step | Endpoint | Notes |
| --- | --- | --- |
| 1 | `POST /auth/partner/register` `{ name, phone, restaurantName, location?, cuisine?, state? }` (new outlet state defaults to `BIHAR`; city assignment remains an admin-controlled pre-launch step) | Stages the details in Redis for 15 min (`faltu:auth:partner:pending:<phone>`) and sends the OTP. 202 with the OTP policy. 409 `ALREADY_REGISTERED` when the phone already has a non-partner account — `User.role` holds a single role, so a buyer is never silently promoted (support promotes them). An existing partner may register another outlet. |
| 2 | `POST /auth/otp/verify` `{ phone, code, role: "partner" }` | Creates `User(role=partner)` + the first `Store` — closed (`isOpen=false`, `intakeMode=CLOSED`) and **unapproved** (`approvedAt = null`). Response: `{ token, refreshToken, userId, role, storeId, outlets[] }`. |
| 3 | `POST /stores/:storeId/approve` (admin) | Stamps `Store.approvedAt`. Until then the partner gets 403 on `PATCH /stores/:storeId/open` and `.../intake` — a restaurant cannot approve itself. |
| 4 | `GET /me/stores` | The partner's outlets (`id`, `name`, `isOpen`, `intakeMode`, `approvedAt`). |
| 5 | `POST /me/switch-store` `{ storeId }` | Re-mints the token scoped to that outlet — same session id, so logout revokes it too. |

## 4. Token minting (local)

```bash
node --input-type=module <<'EOF'
import { signToken } from '@faltu/utils/auth';
const token = await signToken({
  sub: '11111111-1111-4111-8111-111111111111',
  role: 'buyer',
});
console.log(token);
EOF
```

Requires `OTP_HMAC_SECRET` in env (see `.env.example` / [ENV.md](./ENV.md)). Production: secret ≥ 32 characters; never commit real values.

Seed users: [ONBOARDING.md](./ONBOARDING.md) / [API.md](./API.md).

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
- Rotate `OTP_HMAC_SECRET` with coordinated redeploy ([SECRETS_MANAGEMENT.md](./SECRETS_MANAGEMENT.md)).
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


## Payment webhook (Stage 1)

`POST /payments/webhook` — header `x-webhook-secret` must match `PAYMENT_WEBHOOK_SECRET`. Not JWT. [WEBHOOKS_REFERENCE.md](./WEBHOOKS_REFERENCE.md).
