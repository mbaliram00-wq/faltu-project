# Authentication Guide

**Last Updated:** 2026-07-25
**Status: Partial** — Stage 1 JWT is Implemented; Firebase / passkeys / BFF / DPoP are Planned.

> **Code:** `packages/utils/src/auth.ts` · **HTTP:** [API.md](./API.md) · **Threat model:** [SECURITY.md](./SECURITY.md)
> **AuthZ:** [AUTHORIZATION.md](./AUTHORIZATION.md) · **Status:** [IMPLEMENTATION_STATUS.md](./IMPLEMENTATION_STATUS.md)

---

## 1. Stage 1 — Implemented

| Topic | Reality |
| --- | --- |
| Mechanism | Bearer JWT, **HS256**, signed with `JWT_SECRET` |
| Library | `jose` via `@faltu/utils/auth` |
| Login endpoint | **None** — tokens minted offline for dev/tests |
| Claims | `sub` (user id), `role` (default `buyer`), optional `storeId` |
| TTL | 24 hours (`setExpirationTime('24h')`) |
| Middleware | `expressAuth` (optional parse) + `requireAuth` (hard 401) |

### Public routes (no auth)

- `GET /health`
- `GET /openapi.json`
- `GET /openapi.yaml`

All `/orders`, `/payments`, `/inventory` routes use `requireAuth`.

### Middleware behavior

```text
Authorization: Bearer <jwt>
        │
        ▼
  expressAuth ── invalid/missing → req.user unset (anonymous)
        │ valid
        ▼
  requireAuth ── no user → 401 UNAUTHORIZED
        │
        ▼
  handler (may check ownership / role)
```

Invalid signatures do **not** return 401 at `expressAuth`; they fall through as anonymous, then `requireAuth` rejects.

## 2. Token minting (local)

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

Requires `JWT_SECRET` in env (see `.env.example` / [ENV.md](./ENV.md)). Production: secret ≥ 32 characters; never commit real values.

Seed users: [ONBOARDING.md](./ONBOARDING.md) / [API.md](./API.md).

## 3. Client usage

```http
Authorization: Bearer <token>
Content-Type: application/json
X-Request-Id: <optional-uuid>
```

## 4. Error shapes

```json
{ "error": { "code": "UNAUTHORIZED", "message": "Authentication required" } }
```

See [ERROR_HANDLING.md](./ERROR_HANDLING.md).

## 5. Planned identity (Stage 2+)

| ADR / topic | Intent | Stage |
| --- | --- | --- |
| ADR-038 Firebase Auth | Phone OTP identity | Deferred |
| ADR-023 Passkeys | Passkey-first | 3.5 |
| ADR-024 BFF tokens | Browser session cookies | 3.5 |
| ADR-025 DPoP | Sender-constrained tokens | 3.5 |
| ADR-027 Session manager | Server sessions | 3.5 |

Do not implement clients against Planned flows until listed Live in IMPLEMENTATION_STATUS.

## 6. Security considerations

- Prefer short-lived tokens + refresh (Planned); Stage 1 uses 24h JWT.
- Rotate `JWT_SECRET` with coordinated redeploy ([SECRETS_MANAGEMENT.md](./SECRETS_MANAGEMENT.md)).
- TLS at edge in production (not terminated in monolith today).
- Never log raw tokens (Pino redaction in logger).

## 7. Testing

- Unit: `packages/utils/src/auth.test.ts`
- Integration: monolith tests with signed tokens
- Manual: ONBOARDING first API call

## 8. Troubleshooting

See [TROUBLESHOOTING.md](./TROUBLESHOOTING.md) § Authentication.

## 9. References

- [AUTHORIZATION.md](./AUTHORIZATION.md)
- ADRs 023–028, 038


## Payment webhook (Stage 1)

`POST /payments/webhook` — header `x-webhook-secret` must match `PAYMENT_WEBHOOK_SECRET`. Not JWT. [WEBHOOKS_REFERENCE.md](./WEBHOOKS_REFERENCE.md).
