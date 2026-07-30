# Backup & Restore Playbook

**Last Updated:** 2026-07-25
**Status: Partial** — procedures for Stage 1 Postgres/Redis; multi-region and continuous WAL are targets in [DISASTER_RECOVERY.md](./DISASTER_RECOVERY.md).

> **Related:** [DISASTER_RECOVERY.md](./DISASTER_RECOVERY.md) · [DATA_MIGRATION.md](./DATA_MIGRATION.md) · [RUNBOOK.md](./RUNBOOK.md) · [ON_CALL.md](./ON_CALL.md)

---

## 1. Scope

| System | Stage 1 | Notes |
| --- | --- | --- |
| PostgreSQL | **In scope** | Source of truth (Prisma) |
| Redis | Optional | Rate limit + WS pub/sub — rebuildable |
| Object storage / Scylla / Typesense | Out of scope | Not in Stage 1 runtime |

## 2. Objectives (targets)

Align with DR tiers: critical data RPO/RTO in [DISASTER_RECOVERY.md](./DISASTER_RECOVERY.md). Until WAL archiving is automated, treat local/dev RPO as “last `pg_dump`”.

## 3. PostgreSQL — logical backup

### Backup (example)

```bash
# Adjust URL to match environment (local compose host port 5434)
export DATABASE_URL="${DATABASE_URL:-postgresql://werone:werpassword@localhost:5434/weronedb}"
pg_dump "$DATABASE_URL" --format=custom --file="werone-$(date -u +%Y%m%dT%H%M%SZ).dump"
```

Store dumps in encrypted object storage with access controls (production).

### Restore (example)

```bash
# Prefer restore into a fresh database name, verify, then cut over
pg_restore --clean --if-exists --dbname="$DATABASE_URL" werone-YYYYMMDD.dump
pnpm --filter @faltu/db exec prisma migrate status
curl -sS "$API_URL/health"
```

**Warning:** `--clean` drops objects — never run against the wrong database.

## 4. Redis

| Goal | Action |
| --- | --- |
| Persistence | Enable RDB/AOF in managed Redis for prod (infra) |
| Recovery | Restart empty Redis is acceptable for Stage 1 rate limits; clients reconnect WS |

```bash
redis-cli -u "$REDIS_URL" PING
```

## 5. Verification checklist

- [ ] `pg_restore` completed without critical errors
- [ ] `prisma migrate status` consistent
- [ ] `/health` database ok
- [ ] Spot-check order/payment rows
- [ ] Auth still works (JWT secret unchanged)
- [ ] Record drill time (RTO measurement)

## 6. Game-day schedule

| Cadence | Drill |
| --- | --- |
| Quarterly | Restore latest dump to isolated instance |
| After major schema change | Backup → migrate → verify app |
| SEV-1 data event | Follow INCIDENT_MANAGEMENT + this playbook |

## 7. Application coordination

1. Announce maintenance if downtime required.
2. Stop writers (scale monolith to 0) for hard restore.
3. Restore DB.
4. Start monolith + ws-gateway.
5. Smoke tests ([RELEASE_PROCESS.md](./RELEASE_PROCESS.md)).

## 8. What not to do

- Do not `prisma migrate reset` on shared data.
- Do not commit dumps with PII to git.
- Do not restore prod dumps onto laptops without redaction policy.

## 9. References

- [PRIVACY.md](./PRIVACY.md)
- [SLA_SLO.md](./SLA_SLO.md)
