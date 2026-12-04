# Troubleshooting Guide (Stage 1)

**Last Updated:** 2026-12-01
**Status: Implemented** — covers Stage 1 monolith, ws-gateway, Postgres, Redis, CI.

> **Related:** [ONBOARDING.md](./ONBOARDING.md) · [SETUP.md](./SETUP.md) · [RUNBOOK.md](./RUNBOOK.md) · [API.md](./API.md) · [OBSERVABILITY.md](./OBSERVABILITY.md) · [ENV.md](./ENV.md)

---

## 1. How to use this guide

1. Match **symptom**.
2. Run **checks**.
3. Apply **fix**.
4. If still broken → [ON_CALL.md](./ON_CALL.md) / escalate.

Collect: `X-Request-Id`, HTTP status, response body `error.code`, recent deploy SHA.

## 2. Boot & setup

| Symptom | Checks | Fix |
| --- | --- | --- |
| `pnpm install` fails | Verify Node against `.node-version` / Makefile and pnpm `10.33.0` | Use a user-owned Node installation; `npm install --global pnpm@10.33.0` if needed, or activate the pinned version with already-installed Corepack. Node 26 does not bundle Corepack. |
| Docker services down | `docker compose ps` | `docker compose up -d`; for first-time guarded setup, follow [SETUP.md](./SETUP.md) |
| Port in use 3000/3001/5434/6379 | `ss -lptn \| grep -E '3000\|3001\|5434\|6379'` | Stop conflicting process or change env ports |
| Packages not built | Import errors for `@faltu/*` | `pnpm build` or `pnpm eco dev` |

## 3. Database

| Symptom | Checks | Fix |
| --- | --- | --- |
| `/health` → `database: error` | `DATABASE_URL`, Postgres container | Start Postgres; verify URL host/port (compose uses **5434** host port) |
| Migrate fails | logs from `prisma migrate deploy` | See [DATA_MIGRATION.md](./DATA_MIGRATION.md) |
| Empty data / UUID not found | Seed run? | `pnpm db:seed` — IDs in [API.md](./API.md) demo table |
| Prisma client missing | generate | `pnpm --filter @faltu/db exec prisma generate` |

## 4. Redis

| Symptom | Checks | Fix |
| --- | --- | --- |
| `/health` → `redis: error` | `REDIS_URL`, `redis-cli ping` | Start Redis; fix URL |
| Rate limit behaves oddly | Redis store only when ready | Without Redis, limiter may use memory store; still serve traffic |
| WS not receiving broadcasts | Redis pub/sub `ws:broadcast` | Check ws-gateway logs + Redis connectivity |

## 5. Authentication

| Symptom | Body / status | Fix |
| --- | --- | --- |
| 401 UNAUTHORIZED | Missing, expired or revoked opaque bearer session | Complete phone OTP sign-in, or use `pnpm mint-token <role>` only for an isolated local seeded account with `NODE_ENV=development` and `ALLOW_DEV_SESSION_MINT=1`. Do not call `signToken`; Stage 1 has no JWT end-user session. ([ONBOARDING.md](./ONBOARDING.md), [AUTHENTICATION.md](./AUTHENTICATION.md)) |
| Token works locally only | Secret mismatch | Align `OTP_HMAC_SECRET` across processes |
| Server throws on sign | Secret placeholder | Set real secret (≥32 chars in production) |
| 403 FORBIDDEN | Role | Use `admin` role claim or correct buyer `sub` |

**Note:** A missing `Authorization` header stays anonymous; an invalid/expired Bearer token now returns 401 directly from `expressAuth`.

## 6. API domain errors

| Symptom | Likely cause | Fix |
| --- | --- | --- |
| 400 BAD_REQUEST + details | Zod validation | Fix body/query types (UUIDs, paisa ints) |
| 404 NOT_FOUND on order | Wrong id, or not owner (non-admin) | Use seed buyer token; admin can list others |
| 404 on illegal status transition | State machine rejects | Check [ORDER_STATE_MACHINE.md](./ORDER_STATE_MACHINE.md) legal edges |
| Payment confirm no-op / duplicate | Idempotent `gatewayTxId` | Expected — see [PAYMENT_ARCHITECTURE.md](./PAYMENT_ARCHITECTURE.md) |
| Inventory 404 | Bad store/product pair | Use seed store + product IDs |

## 7. OpenAPI & contract CI

| Symptom | Fix |
| --- | --- |
| `pnpm check:api-contract` fails | Update `docs/openapi.yml`, `API_CONTRACT_MATRIX.md`, and route mounts together; run `pnpm openapi:json` |
| `/openapi.json` 404 | Spec files not found at runtime — set `OPENAPI_SPEC_DIR` or run from layout that includes `docs/` |

## 8. CI failures

| Job step | Fix |
| --- | --- |
| typecheck | `pnpm typecheck` locally on Node 26 |
| lint | `pnpm lint` |
| test | `pnpm test` |
| build | `pnpm build` — fix package exports |
| check:docs | Broken links or doc gate rules |
| integration | Service health; migrate/seed logs |

See [CI_CD_ARCHITECTURE.md](./CI_CD_ARCHITECTURE.md).

## 9. Performance / hangs

| Symptom | Checks |
| --- | --- |
| Slow `/health` | DB or Redis latency |
| High latency all routes | Connection pool exhaustion; log duration fields |
| Process exit | `uncaughtException` in logs — fatal path restarts |

Budgets: [PERFORMANCE_BUDGET.md](./PERFORMANCE_BUDGET.md).

## 10. Logging correlation

```text
Client sends X-Request-Id (optional) → server echoes in logs as requestId
```

Search logs for that id across monolith access logs ([OBSERVABILITY.md](./OBSERVABILITY.md)).

## 11. When to escalate

- Data loss or inconsistent payments
- Suspected secret leak
- Cannot restore health within severity ACK window

→ [ON_CALL.md](./ON_CALL.md) · [INCIDENT_MANAGEMENT.md](./INCIDENT_MANAGEMENT.md)

## 12. References

- [FAILURE_MODES.md](./FAILURE_MODES.md)
- [BACKUP_RESTORE.md](./BACKUP_RESTORE.md)
- [ERROR_HANDLING.md](./ERROR_HANDLING.md)

## Docker and CI debugging

- Validate configuration: `docker compose config --quiet`
- Inspect service state: `docker compose ps`
- View backend logs: `docker compose logs -f monolith ws-gateway`
- Rebuild images: `docker compose build --no-cache monolith ws-gateway`
- Routine shutdown: `docker compose down` (preserves named database volumes).
- Destructive disposable-state cleanup: `docker compose down -v` removes Compose volumes; use only after confirming the local project/context and that the volumes contain no data to retain.
- Run the GitHub Docker workflow locally by reproducing its commands in order: compose validation, image builds, startup smoke, integration tests.
- CI image scans fail on `HIGH` or `CRITICAL` findings; update base images or dependencies and rerun.
- GHCR publishing is manual via `workflow_dispatch` and requires typing `publish`; it uses the repository `GITHUB_TOKEN` with `packages: write` only in that job.
