# External Integrations Catalog

**Last Updated:** 2026-07-25
**Status: Partial** — Stage 1 uses Postgres/Redis only at runtime; third parties are Planned or env-declared.

> **Related:** [ENV.md](./ENV.md) · [SECRETS_MANAGEMENT.md](./SECRETS_MANAGEMENT.md) · [PAYMENT_ARCHITECTURE.md](./PAYMENT_ARCHITECTURE.md) · [WEBHOOKS_REFERENCE.md](./WEBHOOKS_REFERENCE.md)

---

## 1. Matrix

| Integration | Purpose | Stage 1 | Auth / secret | Owner |
| --- | --- | --- | --- | --- |
| PostgreSQL | OLTP | **Live** | `DATABASE_URL` | Backend |
| Redis | Rate limit, WS pub/sub | **Live** | `REDIS_URL` | Backend |
| GitHub Actions / GHCR | CI/CD images | **Live** | GitHub token/OIDC | Platform |
| Razorpay (or PSP) | Card/UPI payments | Planned | PSP keys | Payments |
| Firebase Auth | Identity | Planned | Firebase config | Identity |
| Sentry | Crash/error | Planned | DSN | Mobile/Web |
| SMS (Twilio/Plivo/etc.) | OTP / notify | Planned | API keys | Notifications |
| Maps / routing | ETA, map match | Planned | API keys | Logistics |
| Typesense | Product search | Planned | Admin key | Search |
| Redpanda | Event bus | Planned | Internal | Platform |
| Temporal | Sagas | Planned | Internal | Backend |

## 2. Failover order (payments — target)

1. Primary PSP
2. Secondary PSP
3. Manual capture / hold order

Stage 1: single confirm API path only.

## 3. Adding an integration

1. Document here + ENV.md
2. Secrets via SECRETS_MANAGEMENT
3. ADR if architectural
4. Feature flag if risky
5. Runbook snippet in TROUBLESHOOTING / RUNBOOK

## 4. References

- [IMPLEMENTATION_STATUS.md](./IMPLEMENTATION_STATUS.md)
- [CRASH_REPORTING.md](./CRASH_REPORTING.md)
