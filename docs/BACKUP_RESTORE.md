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
export DATABASE_URL="${DATABASE_URL:-postgresql://faltu:werpassword@localhost:5434/faltudb}"
pg_dump "$DATABASE_URL" --format=custom --file="faltu-$(date -u +%Y%m%dT%H%M%SZ).dump"
```

Store dumps in encrypted object storage with access controls (production).

### Restore (example)

```bash
# Prefer restore into a fresh database name, verify, then cut over
pg_restore --clean --if-exists --dbname="$DATABASE_URL" faltu-YYYYMMDD.dump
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

---

## 10. Backup readiness (audited 2026-10-22)

Every row below is a requirement; the **State** column says what actually exists in this repository today. Nothing here is claimed as done without a job, a config or a drill record in the repo.

| Requirement | What it means here | Owner | State | Evidence / gap |
| --- | --- | --- | --- | --- |
| Schedule | A recurring job that runs the dump (timer / cron / platform scheduler) | Owner/Ops | ⛔ **Missing** | No cron/systemd timer, no scheduled GitHub workflow (`.github/workflows/` holds only `ci.yml`, `e2e-mobile.yml`), no compose service that dumps. “Quarterly drill” (section 6) is a manual cadence, not a job. |
| Ownership | A named human/rotation accountable for the backup and the drill | Owner | ⛔ **Missing** | No on-call rota exists ([ON_CALL.md](./ON_CALL.md) is a template); a solo project has no backup owner. |
| Storage target | Where the dumps live (bucket/volume), and how the app reaches it | Owner/DevOps | ⛔ **Missing** | Nothing in the repo provisions object storage; `docs/DEPLOYMENT_TOPOLOGY.md` lists an `objectstorage` bucket as design, not as config. |
| Encryption + access | At rest (SSE / bucket encryption) and in transit, plus who may read a dump | Owner/DevOps | ⛔ **Missing** | Section 3 says “store in encrypted object storage with access controls” as intent; no bucket policy, KMS key, or IAM binding exists. |
| Retention + rotation | How long dumps are kept, how old ones are deleted, and how restores are versioned | Owner | ⛔ **Missing** | No lifecycle rule, no expiry job, no naming/index that records which dump is which. |
| Restore procedure | The exact command sequence, including a **non-destructive** rehearsal path | Engineering | ✅ Documented | Section 3 (restore into a fresh database name, verify, then cut over) + section 7 (stop writers → restore → start → smoke). |
| Recovery objectives | RPO/RTO per tier | Owner | 🧪 Target only | [DISASTER_RECOVERY.md](./DISASTER_RECOVERY.md) states the tiers; with no scheduled dump the effective RPO is “last manual dump”. |
| Restore-test evidence | An executed drill with a timestamp and measured RTO | Owner | ⛔ **Missing** | The checklist in section 5 is a template; no drill record exists. |

**Why no scheduled job was added here:** a backup job needs an authorized storage target and credentials. Writing one now would either dump to the developer machine (pointless) or invent a bucket/binding the owner has not approved. It is left explicitly blocked.

**Exact owner actions to unblock (in order):**

1. Decide the deployment target (see [RELEASE_PROCESS.md](./RELEASE_PROCESS.md) gates 3–4) and provision a backup bucket (or volume) with server-side encryption; record its name/ARN here.
2. Put the dump credentials in the platform secret store (never in git); grant the backup job read on the DB and write on the bucket only.
3. Schedule the job: daily `pg_dump --format=custom` (plus an optional weekly `--jobs` parallel dump), upload with a timestamped name, and set the bucket lifecycle for retention (e.g. 7 daily / 4 weekly / 6 monthly).
4. Name the backup owner and put the drill on the calendar; paste the drill result (date, dump used, RTO measured, failures) into section 6 as a record.
5. Re-check release gate 9 in [RELEASE_PROCESS.md](./RELEASE_PROCESS.md) — it flips to ✅ only when rows 1–4 of this table have evidence.

---

## 11. Backup tooling (template, 2026-10-22)

Two scripts and two compose services exist so the job can be armed without touching this repository again. **Nothing is scheduled by the repo** — the platform scheduler (or a cron on the target host) triggers the one-shot service, because the storage destination is not authorised yet.

| Piece | What it is | Run it with |
| --- | --- | --- |
| `scripts/backup-postgres.sh` | Fail-closed backup: one consistent `pg_dump` snapshot (single transaction, no locks), `pg_restore --list` verification, SHA-256, optional `age` client-side encryption, owner-provided upload command, local rotation (`BACKUP_KEEP`) | `docker compose --profile backup run --rm backup` |
| `scripts/restore-validate.sh` | Restores a dump into an **isolated empty** database, checks row counts, prints the measured RTO. Refuses (exit 3) if the target already has tables | `docker compose --profile backup run --rm restore-validate` |
| compose `backup` service | `postgres:17` image (has the client tools), dumps into the `backup-data` volume | as above |
| compose `restore-validate` service | same image, restores into `faltu_restore_test` (scratch) | as above |

**Prerequisites before the job can be armed**

- `DATABASE_URL` for the target environment (compose profile already carries the compose credentials — override for production).
- A destination: `BACKUP_DIR` (volume) **and/or** `BACKUP_UPLOAD_CMD` — the owner’s upload command; the dump path is passed as `$1`, e.g. `aws s3 cp --sse aws:kms` / `gsutil cp`. The script **refuses to run** with no destination (exit 2) and never invents one.
- Optional `AGE_RECIPIENTS` for client-side encryption; prefer storage-side encryption (bucket policy) and keep the key in the platform secret store.
- `BACKUP_KEEP` for local-copy rotation; bucket lifecycle rules cover long-term retention.

**What is and is not in scope of the dump:** PostgreSQL is the durable truth (orders, payments, refunds, returns, users, catalog, dispatch, payouts, notifications, device tokens, feature flags) — that is what `pg_dump` covers. Redis is rebuildable (rate limits, WS pub/sub, ephemeral rider locations). **Uploaded images (COD/return evidence on disk under `UPLOAD_DIR`) are business data too and are NOT covered by the database dump** — either move them to object storage with versioning (recommended) or add a second copy step for that directory; this is still an owner decision.

### Drill record (dev/staging — synthetic data, not production)

| Date | Environment | Action | Result |
| --- | --- | --- | --- |
| 2026-10-22 | Local compose (dev seed data) | `docker compose --profile backup run --rm backup` | ✅ dump written (396 KB), `pg_restore --list` verified, SHA-256 recorded, manifest emitted |
| 2026-10-22 | Local compose (dev seed data) | restore-validation against the **live** dev DB | ✅ correctly **refused** (exit 3, “target database is not empty (44 public tables)”) |
| 2026-10-22 | Local compose (dev seed data) | restore-validation into an empty scratch DB `faltu_restore_test` | ✅ **RESTORE_OK, rto_seconds=1**; rows: Order 532, Payment 383, User 39, Product 39 |

This is **not** production evidence: the target environment, the storage destination and the schedule do not exist yet, and no production data was touched. A production drill repeats the same two commands against the production dump and the row counts/time are pasted into this table.
