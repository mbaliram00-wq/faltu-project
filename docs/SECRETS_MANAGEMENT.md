# Secrets Management

**Last Updated:** 2026-07-25
**Status: Partial** — env-based Stage 1; Vault/KMS Planned for production scale.

> **Related:** [ENV.md](./ENV.md) · [SECURITY.md](./SECURITY.md) · [CI_CD_ARCHITECTURE.md](./CI_CD_ARCHITECTURE.md) · root [SECURITY.md](../SECURITY.md) disclosure policy

---

## 1. Inventory (Stage 1)

| Secret | Used by | Notes |
| --- | --- | --- |
| `OTP_HMAC_SECRET` | Monolith + ws-gateway auth | ≥32 chars in production |
| `DATABASE_URL` | Monolith, Prisma | Includes password |
| `REDIS_URL` | Monolith, ws-gateway | |
| GHCR / cloud creds | Deploy | GitHub/Actions |
| Future PSP keys | Payments | Never in client bundles |

## 2. Local development

1. Copy `.env.example` → `.env`
2. Never commit `.env`
3. Use distinct secrets from production

## 3. CI

- Prefer OIDC to cloud (Planned)
- Repository secrets for any required tokens
- Unit tests should not need production secrets

## 4. Production injection

| Method | Stage |
| --- | --- |
| Env vars on host/orchestrator | Stage 1 |
| Secrets manager (Vault/AWS SM/GCP SM) | Target |
| Kubernetes secrets / ESI | Target |

## 5. Rotation procedures

### OTP_HMAC_SECRET

1. Generate new secret.
2. Dual-validate period **or** coordinated restart (Stage 1: brief invalidation of old tokens).
3. Deploy all monolith replicas with new secret.
4. Clients re-auth (mint new tokens).

### DATABASE_URL password

1. Create new DB role/password.
2. Update app secret.
3. Roll app.
4. Revoke old password.

### Suspected leak

1. Rotate immediately.
2. Review access logs.
3. Follow incident process.
4. Report via root SECURITY.md if external researcher.

## 6. Logging

Never log secrets. Pino redacts token/authorization fields.

## 7. References

- [AUTHENTICATION.md](./AUTHENTICATION.md)
- [ON_CALL.md](./ON_CALL.md)
