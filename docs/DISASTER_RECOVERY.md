# Disaster Recovery & Backup Strategy

**Last Updated:** 2026-07-24
**Status: Partial / Planned** for multi-region

> Stage 1 local/dev: Postgres + Redis via Docker Compose; no multi-region failover implemented in-repo. Treat RPO/RTO
> tables as **targets** until backup/restore is automated and verified in each environment.

## Recovery Objectives

| Tier                  | RPO (Recovery Point Objective) | RTO (Recovery Time Objective) | Scope                                              |
| --------------------- | ------------------------------ | ----------------------------- | -------------------------------------------------- |
| **Tier 0 — Critical** | < 5 minutes                    | < 15 minutes                  | Order state, Payment transactions, Active dispatch |
| **Tier 1 — Hot**      | < 1 hour                       | < 4 hours                     | User profiles, Catalog, Inventory                  |
| **Tier 2 — Warm**     | < 24 hours                     | < 24 hours                    | Analytics, Historical orders, Logs                 |
| **Tier 3 — Cold**     | < 7 days                       | < 72 hours                    | Archived data, Audit trails                        |

## Data Store Backup Strategy

| Store          | Backup Method           | Frequency                           | Retention                 | RPO        |
| -------------- | ----------------------- | ----------------------------------- | ------------------------- | ---------- |
| **PostgreSQL** | WAL archiving + pg_dump | Continuous (WAL), Daily (full)      | 30 days daily, 12 monthly | < 5 min    |
| **Redis**      | RDB snapshots + AOF     | Every 5 min (RDB), continuous (AOF) | 7 days                    | < 5 min    |
| **ScyllaDB**   | SSTable snapshots to S3 | Every 6 hours                       | 14 days                   | < 6 hours  |
| **Typesense**  | Snapshot API + S3       | Daily                               | 7 days                    | < 24 hours |
| **OpenSearch** | Snapshot to S3          | Daily                               | 30 days                   | < 24 hours |
| **Redpanda**   | Tiered storage (S3)     | Continuous                          | 7 days compacted          | < 1 hour   |
| **Firestore**  | Managed backup (GCP)    | Daily                               | 30 days                   | < 24 hours |

> **ScyllaDB RPO reconciliation:** ScyllaDB RF=3 + QUORUM writes provide near-zero RPO under normal operation. The < 6
> hour RPO refers to SSTable snapshots for catastrophic failure recovery only.

## Failure Scenarios

### Single Service Failure

- **Symptoms:** Service returns 5xx, latency spikes, health check fails.
- **Response:** Auto-restart via Docker restart policy (max 3 retries). If failed after 3 retries, route traffic to
  degraded mode (stale cache, fallback responses).
- **RTO:** < 30 seconds for auto-restart, < 2 minutes for degraded mode.

### Node / VM Failure

- **Symptoms:** Instance unreachable, all services on node down.
- **Response:** Orchestrator (Nomad/K8s) reschedules pods to healthy nodes. Load balancer drains connections.
- **RTO:** < 5 minutes.

### Database Primary Failure

- **Symptoms:** Write operations fail, replication lag spikes to infinity.
- **Response:** Promote PostgreSQL replica to primary. Update connection strings via service discovery. Initiate
  point-in-time recovery for any lost writes.
- **RTO:** < 2 minutes (auto-failover), < 15 minutes (manual if split-brain).
- **RPO:** < 5 seconds (synchronous replica).

### Regional Outage

- **Symptoms:** Entire cloud region unavailable.
- **Response:** Route DNS to secondary region (active-passive). Redis/ScyllaDB replicas in secondary region serve reads.
  PostgreSQL cross-region replica promoted.
- **RTO:** < 15 minutes.
- **RPO:** < 5 seconds (async cross-region replication using synchronous_commit=remote_write).

> **Replication tier clarification:** Intra-region zone failures achieve RPO=0 via Patroni-managed synchronous replica. Cross-region DR uses asynchronous streaming replication with `synchronous_commit = remote_write` — waiting for WAL flush on the DR standby but not for its fsync, giving RPO < 5s rather than the full synchronous RPO=0. This avoids the write latency penalty of synchronous cross-region (which adds 2× inter-region RTT per transaction). See [ADR-043](adr/043-single-language-mvp.md) for the trade-off rationale.

### Data Corruption

- **Symptoms:** Business logic detects inconsistent state (e.g., order total mismatch, negative inventory).
- **Response:** Identify corruption window from audit logs. Restore affected tables from point-in-time backup. Replay
  events from Redpanda to reconstruct lost transactions.
- **RTO:** < 1 hour for single entity, < 4 hours for full restore.
- **RPO:** < 5 minutes from last good backup.

## Recovery Procedures

### PostgreSQL Point-in-Time Recovery

```bash
# Restore to timestamp
pg_restore --dbname=faltudb --clean \
  --jobs=4 \
  "s3://faltu-backups/postgres/daily_$(date -d yesterday +%Y-%m-%d).dump"

# Apply WAL up to target time
pg_ctl start -D /var/lib/postgresql/data -o "--recovery-target-time='2026-07-17 14:30:00 IST'"
```

### Redis Restore from RDB

```bash
# Copy RDB from backup
aws s3 cp s3://faltu-backups/redis/rdb_2026-07-17-120000.rdb /var/lib/redis/dump.rdb
chown redis:redis /var/lib/redis/dump.rdb
systemctl restart redis
```

### ScyllaDB Restore from SSTable

```bash
# Download SSTable snapshots
aws s3 sync s3://faltu-backups/scylla/keyspace/table/snapshot-2026-07-17/ /var/lib/scylla/data/keyspace/table/

# Refresh schema and repair
nodetool refresh -- keyspace table
nodetool repair -- keyspace table
```

## Replication Architecture

| Database    | Topology                              | Replicas | Replication Mode | Failover                 |
| ----------- | ------------------------------------- | -------- | ---------------- | ------------------------ |
| PostgreSQL  | 1 primary + 1 synchronous replica     | 2        | Sync (primary), Async (cross-region) | Patroni auto-failover < 30s |
| Redis       | Redis Sentinel (3 nodes)              | 2        | Async (primary → replica) | Sentinel promotes replica |
| ScyllaDB    | RF=3, QUORUM writes, LOCAL_QUORUM reads | 3 copies | Tunable (default: eventual) | Automatic (no single point) |
| Redpanda    | 3 brokers, RF=3 for critical topics   | 3 copies | ISR-based ack     | Controller election      |
| Typesense   | 2-node cluster                        | 1        | Async             | Manual promotion         |
| OpenSearch  | 3-node cluster, RF=1, replica=1       | 1 copy   | Async             | Cluster rebalance        |

### PostgreSQL Replication Details

| Setting | Primary | Synchronous Replica | Async (Cross-Region) |
| ------- | ------- | ------------------- | -------------------- |
| `synchronous_standby_names` | `FIRST 1 (dr_replica)` | — | — |
| `hot_standby` | — | `on` | `on` |
| `hot_standby_feedback` | — | `on` | `on` |
| `max_wal_senders` | 5 | — | — |
| `wal_level` | `replica` | — | — |
| **Use case** | All writes | DR failover, read-only queries | Cross-region DR |

Read replicas serve **catalog queries, analytics aggregations, and support ticket lookups**. All order writes hit the
primary. If the sync replica fails, the primary continues (async degrades) — a P1 alert fires automatically.

### Replication Monitoring

| Metric | Alert Threshold | Severity |
|--------|----------------|----------|
| Replication lag (sync replica) | > 1s for 30s | P1 |
| Replication lag (async cross-region) | > 30s for 60s | P2 |
| `pg_stat_replication` count < expected | Missing replica for 60s | P1 |
| WAL archive lag | > 10 min | P2 |

---

## Backup Verification

Every backup is automatically verified after creation:

```bash
# Automated verification script (runs daily post-backup)
# 1. Download most recent backup to ephemeral verification instance
# 2. Restore to isolated PostgreSQL instance
# 3. Run CHECKSUM against original table counts
# 4. Run pg_amcheck for physical consistency
# 5. Email report to SRE

# Manual verification (monthly)
pg_restore --schema-only --clean \
  gs://werone-backups/postgres/daily/werone_$(date -d yesterday +%Y-%m-%d).dump \
  2>&1 | grep -E "ERROR|WARNING"
```

| Check | Method | Schedule | Fail Action |
|-------|--------|----------|-------------|
| Checksum integrity | `pg_amcheck` | Daily post-backup | PagerDuty, block next backup |
| Restore test | Full restore to ephemeral PG | Daily | PagerDuty |
| Logical consistency | Row counts match source | Daily | Slack alert |
| WAL archive continuity | No gaps in WAL segment sequence | Hourly | P1 alert |

---

## Zero-Downtime Migration Strategy

All schema changes follow the **expand-migrate-contract** pattern to avoid locking production tables:

```mermaid
graph LR
    A[Expand: ADD COLUMN NULLABLE] --> B[Migrate: backfill data]
    B --> C[Deploy: code reads new column]
    C --> D[Contract: DROP old column]
```

### Migration Phases

| Phase | SQL | Code Change | Lock Risk |
|-------|-----|-------------|-----------|
| **Expand** | `ALTER TABLE ADD COLUMN ... NULL` | None | None (no lock on PG < 13, brief on PG >= 13 with NOT NULL) |
| **Migrate** | `UPDATE ... SET new_col = fn(old_col)` | New code reads both old + new | None (batch in small txns) |
| **Dual-write** | Triggers or app-level dual-write | Code writes both columns | None |
| **Contract** | `ALTER TABLE DROP COLUMN ...` | Remove old code path | Brief lock |

### Rules

1. NEVER `ALTER TABLE ADD COLUMN ... NOT NULL DEFAULT` — this locks the table for the duration of the write on PG < 11.
   Use `ADD COLUMN ... NULL`, backfill, then `ALTER COLUMN SET NOT NULL`.
2. NEVER `ALTER TABLE ... DROP COLUMN` without first verifying no code references it (deploy code removal one release
   before column removal).
3. Index creation uses `CREATE INDEX CONCURRENTLY` — never blocking `CREATE INDEX`.
4. Large table migrations (> 100M rows) use `pg_repack` or `pt-online-schema-change` via batch jobs.
5. All migrations are reviewed by SRE before execution on production.

### Migration Rollback

If a migration causes issues:

```bash
# 1. Verify migration hasn't been contracted yet (old column/data still exists)
# 2. Roll back application code to previous release
# 3. If new column was added but not yet contracted:
#    - No action needed — old code ignores new column
# 4. If old column was dropped (contracted):
#    - Restore from Point-in-Time backup
#    - Replay events from Redpanda
# 5. Document in INCIDENT_MANAGEMENT.md
```

---

## PostgreSQL Configuration

| Parameter | Value | Rationale |
|-----------|-------|-----------|
| `max_connections` | 200 | PgBouncer pool of 50 + 150 for direct connections (Notification, Analytics, admin) |
| `shared_buffers` | 4GB | 25% of available RAM on e2-standard-4 (16GB) |
| `effective_cache_size` | 12GB | 75% of available RAM |
| `work_mem` | 16MB | Per-operation sort/hash memory — 4MB × 50 connections = ~800MB max |
| `maintenance_work_mem` | 512MB | For VACUUM, CREATE INDEX, pg_restore |
| `wal_buffers` | 16MB | Write-ahead log buffer |
| `random_page_cost` | 1.1 | SSD storage (was 4.0 for HDD) |
| `effective_io_concurrency` | 200 | SSD — parallel I/O |
| `statement_timeout` | 30s | Kill queries exceeding budget |
| `idle_in_transaction_session_timeout` | 60s | Prevent hung txns from holding locks |
| `log_min_duration_statement` | 200ms | Log slow queries for DBA review |
| `autovacuum_vacuum_scale_factor` | 0.01 | Aggressive vacuum on high-write tables (1% dead tuples triggers vacuum) |
| `autovacuum_vacuum_threshold` | 50 | Minimum dead tuples before vacuum |
| `autovacuum_analyze_scale_factor` | 0.05 | Analyze after 5% change |

### VACUUM Strategy

| Table | Dead Tuple Threshold | Schedule | Method |
|-------|---------------------|----------|--------|
| `orders` | > 20% dead | Continuous (autovacuum) | Aggressive autovacuum, scale_factor=0.01 |
| `order_events` | N/A (append-only) | Weekly manual | `VACUUM FREEZE` — prevents transaction ID wraparound |
| `order_items` | > 20% dead | Continuous | Standard autovacuum |
| `inventory_batch` | > 30% dead | Daily | Scheduled VACUUM via pg_cron |

---

## Testing Schedule

| Test Type                   | Frequency         | Success Criteria                              |
| --------------------------- | ----------------- | --------------------------------------------- |
| **Backup integrity check**  | Daily (automated) | All backups restorable, checksums valid       |
| **Single service failover** | Weekly            | RTO < 30s, zero data loss                     |
| **Database failover drill** | Monthly           | RTO < 2min, RPO < 5s                          |
| **Full DR exercise**        | Quarterly         | All Tier 0 RTO/RPO met, runbook validated     |
| **Regional failover drill** | Bi-annual         | DNS switch, cross-region replication verified |

## Long-Running Query Detection

All queries exceeding `statement_timeout` (30s) are logged and alerted:

```sql
-- Active queries running > 5s (check every 30s via cron)
SELECT pid, now() - pg_stat_activity.query_start AS duration,
       query, state, wait_event_type, wait_event
FROM pg_stat_activity
WHERE now() - pg_stat_activity.query_start > interval '5 seconds'
  AND state != 'idle'
  AND query !~ '^autovacuum'
ORDER BY duration DESC;
```

| Duration | Action | Channel |
|----------|--------|---------|
| > 5s | Log to slow query table | PostgreSQL slow log |
| > 15s | Slack alert to #database | Slack |
| > 30s | Statement killed by `statement_timeout` → PagerDuty | PagerDuty P2 |
| > 60s | Auto-terminate via `pg_terminate_backend()`, escalate to P1 | PagerDuty P1 |

## Table Partitioning

High-volume append-only tables use partitioning for query performance and data management:

| Table | Partition Key | Type | Partitions | Retention |
|-------|--------------|------|------------|-----------|
| `order_events` | `created_at` | RANGE (monthly) | 12 | 90 days hot, move to cold storage |
| `rider_location_history` | `recorded_at` | RANGE (daily) | 30 | 30 days then archival |
| `analytics_events` | `event_date` | RANGE (monthly) | 12 | 12 months then archival |
| `notification_log` | `created_at` | RANGE (daily) | 7 | 7 days then archival |

New partitions are auto-created via pg_partman (every month/day).

## Runbooks

See `RUNBOOK.md` for step-by-step recovery procedures per service.
