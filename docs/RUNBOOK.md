# Runbook

> When things break at 2 AM during dinner rush with ₹40L in flight, you need this document, not a Slack thread.

**Last Updated:** 2026-07-18

## Severity Levels

| Level | Definition | Response Time | Examples |
|---|---|---|---|
| **P0** | Revenue-impacting. Orders failing. Payments broken. | Immediate (< 5 min) | Payment webhook down, order creation crashing, DB connection pool exhausted |
| **P1** | Degraded experience. Core flow works but impaired. | < 15 min | Slow ETA, rider location stale, notifications not sending |
| **P2** | Non-critical feature broken. Workaround exists. | < 1 hour | Analytics dashboard down, admin telemetry stale, audit log writes failing |
| **P3** | Cosmetic or minor. No user impact. | Next business day | Lint failures, non-blocking test regressions, doc drift |

## First Response Protocol

```text
1. Check ecosystem health
   pnpm eco health
   pnpm eco status

2. Check service health endpoints
    curl http://localhost:3000/health   # Monolith (all domain modules, see ADR-043)
    curl http://localhost:3001/health   # WebSocket Gateway

3. Check Docker containers
   docker-compose ps
   docker-compose logs --tail=50 <service-name>

4. Find the correlation ID
   # Every request has X-Correlation-ID. Find it in API Gateway logs.
   # Then grep ALL service logs for that ID.
    docker-compose logs | grep "<correlation-id>"
```

## Common Incidents

### INC-1: Payment Webhooks Not Processing

**Symptoms:** Orders stuck in `PENDING_PAYMENT`. Customers charged but order not confirmed.

**Diagnosis:**

```bash
# 1. Check monolith health (covers all 8 domain modules)
curl http://localhost:3000/health

# 2. Check for webhook processing errors in logs
docker compose logs monolith --tail=100 | grep -E "payment|webhook"

# 3. Check processed_webhooks table for recent entries
# (via Prisma Studio or direct DB query)

# 4. Verify Razorpay webhook endpoint is reachable from outside
# Check Razorpay Dashboard → Webhooks → Delivery Status
```

**Resolution:**

- If monolith is down → restart: `make dev`
- If signature verification failing → check `RAZORPAY_WEBHOOK_SECRET` env var
- If dedup table full → cleanup expired records (auto-runs every 6 hours)
- **Manual recovery:** Re-send webhook from Razorpay dashboard (handler is idempotent)

### INC-2: Orders Stuck in State

**Symptoms:** Order not progressing. Customer sees stale status.

**Diagnosis:**

```bash
# 1. Check order history to see where it got stuck
curl http://localhost:3000/orders/<orderId>

# 2. Look at the history array — what was the last transition?

# 3. Check if notification fired for that transition
docker compose logs monolith --tail=50 | grep "<orderId>"

# 4. If stuck at PAYMENT_CONFIRMED (no STORE_ACCEPTED):
#    → 90-second auto-escalation timer may have failed
docker compose logs monolith --tail=50 | grep "<orderId>"
```

**Resolution:**

- If store didn't accept → manually transition via:

```bash
curl -X PATCH http://localhost:3000/orders/<orderId>/status \
  -H "Content-Type: application/json" \
  -d '{"status":"STORE_ACCEPTED"}'
```

- **Safe to retry:** Status transitions are idempotent (same `orderId:status` key)

### INC-3: Rider Location Not Updating

**Symptoms:** Buyer sees frozen rider on map. ETA not changing.

**Diagnosis:**

```bash
# 1. Check monolith health
curl http://localhost:3000/health

# 2. Check WS gateway for rider location stream
curl http://localhost:3001/health

# 3. Check if rider location writes are reaching the store
# (WS gateway logs or check via admin endpoint)
```

**Resolution:**

- If monolith is down → restart: `make dev`
- If WS gateway is down → restart: `pnpm --filter @faltu/ws-gateway dev`
- If delivery-app not sending updates → check delivery-app network connectivity
- **Buyer-side:** If WS connection drops, app should reconnect with backoff

### INC-4: Double Settlement / Payout Discrepancy

**Symptoms:** Vendor/rider settled twice for same order. Financial reconciliation mismatch.

**Diagnosis:**

```bash
# 1. Check payout records for the order
# Query riderEarning and vendorEarning tables by orderId

# 2. Check idempotency records
# Query processed entries with key "payout:<orderId>"

# 3. Check audit logs
curl http://localhost:3000/health
```

**Resolution:**

- This should NOT happen if idempotency is working correctly
- If it did → the `upsert` on orderId should have prevented duplicates
- Check if `orderId` unique constraint exists on both earning tables
- **Manual fix:** Identify duplicate, mark one as VOID, adjust settlement
- **Root cause:** File a P0 post-incident — idempotency guarantee was violated

### INC-5: Dispatch Failure (No Riders Available)

**Symptoms:** Orders at `READY_FOR_PICKUP` with no rider assigned. `503 No riders available`.

**Diagnosis:**

```bash
# 1. Check dispatch telemetry
curl http://localhost:3000/dispatch

# 2. Check if riders are showing as available in Firestore
# Look at riders/{riderId} → isAvailable field

# 3. Check nearest-rider endpoint
curl "http://localhost:3000/dispatch/assign?lat=28.4595&lng=77.0266"
```

**Resolution:**

- If riders exist but marked unavailable → check shift status in delivery app
- If no riders in Firestore → mock rider for dev: `POST /v1/logistics/riders/mock`
- **Manual override:** Force-assign via dispatch:

```bash
curl -X POST http://localhost:3000/dispatch/assign \
  -H "Content-Type: application/json" \
  -d '{"orderId":"<id>","riderId":"<riderId>"}'
```

### INC-6: Database Connection Exhausted

**Symptoms:** All services returning 500. Prisma errors about connection pool.

**Diagnosis:**

```bash
# 1. Check PostgreSQL connections
docker-compose exec postgres psql -U postgres -c "SELECT count(*) FROM pg_stat_activity;"

# 2. Check if connection pool is exhausted
docker-compose logs --tail=20 | grep -i "pool\|connection\|timeout"
```

**Resolution:**

- Restart affected services (clears connection pool)
- If recurring → increase pool size in `DATABASE_URL` connection string
- Check for connection leaks (unclosed Prisma clients)

## Rollback Procedures

### Single Service Rollback

```bash
# 1. Stop the service
docker-compose stop <service-name>

# 2. Revert to previous image
docker-compose up -d <service-name> --force-recreate

# 3. Verify health
curl http://localhost:<port>/health
```

### Database Rollback (Prisma)

```bash
# 1. Check migration status
pnpm --filter=@faltu/db prisma migrate status

# 2. Rollback last migration (DESTRUCTIVE — data loss possible)
pnpm --filter=@faltu/db prisma migrate resolve --rolled-back <migration-name>

# 3. Regenerate client
pnpm --filter=@faltu/db prisma generate
```

### Full Ecosystem Restart

```bash
# Nuclear option — only when everything is broken
docker-compose down
pnpm install --frozen-lockfile
pnpm --filter=@faltu/db prisma generate
docker-compose up -d
pnpm eco status
```

## Health Check Commands

| Command | What it tells you | | | --- | ------------------------------ |
-------------------------------------------------------- | | `pnpm eco status` | Workspace-level health across all
apps/packages/services | | `pnpm eco health` | 0-100 health score with trend | | `pnpm eco audit` | 25-check AGENTS.md
invariant compliance | | `docker-compose ps` | Which containers are running | | `curl localhost:<port>/health` |
Individual service health | | `pnpm eco gate` | Full verification pipeline |

## Post-Incident Process

1. **Resolve** — Fix the immediate issue. Get orders flowing.
2. **Communicate** — Notify affected users if customer-facing.
3. **Document** — Add entry to `docs/DECISIONS.md` if architectural change needed.
4. **Prevent** — Add test, monitoring, or runbook entry to prevent recurrence.
5. **Re-baseline** — If audit checks were added: `pnpm eco audit --baseline`

## Per-Data-Store Recovery

### PostgreSQL

**Scenario:** Data corruption, accidental delete, or schema migration failure.

```bash
# 1. Identify the recovery target (timestamp or transaction ID)
#    Find the exact time of corruption from application logs or incident report.

# 2. Stop all services that write to PostgreSQL
docker compose stop monolith

# 3. Restore from latest pg_dump
pg_restore -d werone --clean --if-exists \
  gs://werone-backups/postgres/daily/werone_2026-07-19.dump

# 4. Replay WAL to point-in-time (if pg_dump is older than target)
#    Requires WAL archive available in GCS bucket.
#    Recovery.conf:
#      restore_command = 'gsutil cp gs://werone-backups/postgres/wal/%f %p'
#      recovery_target_time = '2026-07-19 14:30:00 UTC'
pg_ctl start -D /var/lib/postgresql/data -w

# 5. Verify data integrity
psql -d werone -c "SELECT count(*) FROM orders WHERE created_at > now() - interval '24h'"

# 6. Restart services
docker compose start monolith
```

**RTO:** < 4 hours. **RPO:** < 1 hour (daily pg_dump + continuous WAL).

### Redis

**Scenario:** Redis data loss (node failure, FLUSHALL, corruption).

```bash
# 1. Check if AOF or RDB snapshot exists
docker compose exec redis redis-cli CONFIG GET dir
docker compose exec redis ls /data  # look for appendonly.aof or dump.rdb

# 2. Restart with AOF recovery (preferred — more granular)
docker compose stop redis
docker compose run --entrypoint "redis-server --appendonly yes" redis
docker compose up -d redis

# 3. If no AOF, recover from RDB
docker compose stop redis
cp /backup/redis/dump-2026-07-19.rdb /var/lib/redis/dump.rdb
docker compose up -d redis

# 4. Rebuild derived data
#    - Inventory stock: drain Redis DECR counters, reconcile from PostgreSQL
#    - Serviceability GeoHash: run `pnpm seed:geohash`
#    - Rate limit counters: auto-regenerate on first request
#    - Session data: users re-authenticate (session loss = degraded login)
pnpm eco db:rebuild-cache

# 5. Verify key counts match expected baseline
redis-cli DBSIZE
```

**RTO:** < 15 min. **RPO:** < 1 hour (RDB snapshot every 60min), < 5 min (AOF + every-write append).

### Redpanda

**Scenario:** Broker failure, topic corruption, or data loss.

```bash
# 1. Check cluster status
docker compose exec redpanda rpk cluster info
docker compose exec redpanda rpk topic list

# 2. If broker is down, remove and rejoin
docker compose stop redpanda
docker compose rm -f redpanda
docker compose up -d redpanda

# 3. Recover from tiered storage (S3)
#    Redpanda tiered storage automatically streams data back from S3.
#    No manual recovery needed — data is rehydrated on consumer demand.
rpk cluster health  # verify partition leaders are electing

# 4. If tiered storage unavailable, replay from producer source
#    (Order service events, Location GPS data — replay from PostgreSQL CDC)
#    This is a last resort; tiered storage is the primary recovery path.
```

**RTO:** < 5 min. **RPO:** 0 (tiered storage to S3).

### ScyllaDB

**Scenario:** Node failure, data corruption, or query inconsistency.

```bash
# 1. Check node status
docker compose exec scylla nodetool status

# 2. If node is down, replace it
docker compose stop scylla-node-1
docker compose rm -f scylla-node-1
docker compose up -d scylla-node-1

# 3. Automatic repair from replicas (RF=3 means no data loss with 1 node down)
#    Repair runs automatically on startup. Monitor progress:
docker compose exec scylla nodetool repair

# 4. If all nodes lost, restore from SSTable snapshot
#    Stop ScyllaDB, copy snapshot data directory, start ScyllaDB
#    Snapshots stored at: gs://werone-backups/scylla/snapshots/
```

**RTO:** < 10 min. **RPO:** 0 (RF=3, 1 node failure is transparent).

### Typesense

**Scenario:** Index corruption or search quality degradation.

```bash
# 1. Check Typesense health
curl http://localhost:8108/health

# 2. Trigger full re-index from PostgreSQL CDC
#    Typesense is a derived index — source of truth is PostgreSQL.
#    Rebuild is safe and non-destructive.
# Search is a Stage 2+ extracted service. In Stage 1, catalog module handles search.
curl http://localhost:3000/catalog/products?q=<query>

# 3. Verify index health during rebuild
curl http://localhost:8108/collections/products | jq '.num_documents'

# 4. If Typesense node is down, restart
docker compose restart typesense
```

**RTO:** < 10 min (service restart). **RPO:** 0 (rebuilt from PostgreSQL CDC).

<!-- AUTO-GENERATED:BEGIN health-endpoints -->

> Regenerate: `pnpm docs:update`

| Service | Port | Health check | | --- | ---------|------|--------------| | postgres | 5432 |
`docker-compose exec postgres pg_isready -U faltu` | | redis | 6379 | `docker-compose exec redis redis-cli ping` | | Monolith | 3000 | `curl http://localhost:3000/health` | | WebSocket Gateway | 3001 | `curl http://localhost:3001/health` | | Temporal Server | 7233 | `curl http://localhost:7233/health`
| | Redpanda | 9092 | `docker-compose exec redpanda rpk cluster info` | | Typesense | 8108 |
`curl http://localhost:8108/health` | | OpenSearch | 9200 | `curl http://localhost:9200/_cluster/health` |

<!-- AUTO-GENERATED:END health-endpoints -->

All modules run inside the monolith container. Individual service Dockerfiles added on extraction (Stage 2+).

<!-- AUTO-GENERATED:BEGIN eco-commands -->

> Regenerate: `pnpm docs:update`

| Command | When to use | | --- | ---------|-------------| | `pnpm eco status` | Show health of all workspaces (apps +
services) | | `pnpm eco dev [filter]` | Launch dev servers via Turborepo (e.g. buyer,catalog) | |
`pnpm eco test [filter]` | Run tests via Turborepo | | `pnpm eco typecheck [filter]` | Run TypeScript checks via
Turborepo | | `pnpm eco lint [filter]` | Run ESLint via Turborepo | | `pnpm eco build [filter]` | Run production builds
via Turborepo |
<!-- AUTO-GENERATED:END eco-commands -->
