# Runbook

**Last Updated:** 2026-11-23
**Status: Partial**

> When production breaks, start here — not a Slack thread.
>
> **Also read:** [ON_CALL.md](./ON_CALL.md) · [TROUBLESHOOTING.md](./TROUBLESHOOTING.md) ·
> [BACKUP_RESTORE.md](./BACKUP_RESTORE.md) · [OBSERVABILITY.md](./OBSERVABILITY.md) ·
> [INCIDENT_MANAGEMENT.md](./INCIDENT_MANAGEMENT.md) · [FAILURE_MODES.md](./FAILURE_MODES.md)
>
> **Stage 1 live surface:** Monolith `:3000` (`/health`, `/orders`, `/payments`, `/inventory`, `/openapi.*`) and
> WS gateway `:3001`. Request id header is **`X-Request-Id`**. Multi-service curl examples later in this doc are
> **Planned / historical** unless the path appears in [API.md](./API.md).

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
   docker compose ps
   docker compose logs --tail=50 <service-name>

4. Find the request id
   # Stage 1: X-Request-Id is set on each request (client-provided or server-generated).
   # Grep monolith logs for that id (JSON field requestId).
    docker compose logs | grep "<request-id>"
```

## Common Incidents

> **Auth for protected curls:** `-H "Authorization: Bearer $TOKEN"`. Issue local tokens via `signToken` from `@faltu/utils/auth`. Live paths only: [API.md](./API.md).

### INC-1: Payment Unresolved / Awaiting Reconciliation

**Symptoms:** An order remains `CREATED` / `PENDING_PAYMENT` or a Payment row stays `PENDING`, while the buyer reports an external success.

**Current safety boundary:** New production checkout is COD-only. Client confirmation is **disabled (403)** and the legacy payment webhook is **disabled (404)**. Isolated YouPI sandbox notifications are advisory, not bank-settlement evidence. New rider-reported UPI at delivery is blocked (`DELIVERY_UPI_UNAVAILABLE`); recover only an exact historical receipt and escalate ambiguous transfers without asking for duplicate payment.

**Read-only diagnosis:**

```bash
curl -fsS http://localhost:3000/health
curl -sS "http://localhost:3000/payments/<paymentId>" -H "Authorization: Bearer $TOKEN"
curl -sS "http://localhost:3000/orders/<orderId>" -H "Authorization: Bearer $TOKEN"
```

- Inspect authoritative order total (integer paisa), ownership, order event history, payment/session correlation and refund ledger.
- Check sandbox-only `youpiPaymentId` and authenticated advisory delivery without exposing secrets or customer data.
- Escalate unresolved UTR, late capture and historical Razorpay refunds for independent original-provider/bank evidence and Finance/Security approval.
- **Never** call `/payments/:id/confirm`, invent a gateway transaction ID, mark a refund processed, or advance order/stock state solely because a callback or browser reports success.

Refer to [PAYMENT_ARCHITECTURE.md](./PAYMENT_ARCHITECTURE.md) and [YOUPI_SANDBOX_TESTING.md](./YOUPI_SANDBOX_TESTING.md).

### INC-2: Orders Stuck in State

**Symptoms:** Order `status` not progressing.

**Diagnosis:**

```bash
curl -sS "http://localhost:3000/orders/<orderId>" -H "Authorization: Bearer $TOKEN"
# OrderEvent history is in Postgres (no Stage 1 /history HTTP route):
# SELECT * FROM "OrderEvent" WHERE "orderId" = '<id>' ORDER BY "createdAt";
```

**Resolution:**

```bash
curl -sS -X PATCH "http://localhost:3000/orders/<orderId>/status" \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"status":"PENDING_PAYMENT"}'
```

- Only allowed transitions succeed ([API.md](./API.md) / state machine)
- Illegal transition returns **404** `NOT_FOUND` — re-GET order and choose a legal next status
- Replaying an already-applied transition is **not** an idempotent no-op

### INC-3: Real-time / WS Issues

**Symptoms:** Clients not receiving push events.

**Diagnosis:**

```bash
curl -sS http://localhost:3000/health
curl -sS http://localhost:3001/health
# WS gateway also accepts WebSocket connections (?token= JWT, sub = identity)
# Ensure process: pnpm --filter @faltu/ws-gateway dev  (or pnpm eco dev)
```

**Resolution:**

- Restart monolith and/or ws-gateway
- Confirm shared `REDIS_URL` if using pub/sub broadcast
- Clients should reconnect with backoff

### INC-4: Double Settlement / Payout 🚧 Planned (Stage 2+)

**Not a Stage 1 HTTP surface** (no payout routes). Reconcile in DB/finance tooling. Do not call `/payouts/*`.

### INC-5: Dispatch Failure 🚧 Planned (Stage 2+)

**No Stage 1 dispatch routes.** `/dispatch/*` and `/v1/dispatch/*` are not mounted (404). Assign riders offline; advance order status only if process allows.

### INC-6: Database Connection Exhausted

**Symptoms:** Monolith 500s; Prisma pool/timeout errors.

**Diagnosis:**

```bash
docker compose exec postgres psql -U faltu -d faltudb -c "SELECT count(*) FROM pg_stat_activity;"
# Adjust user/db to match DATABASE_URL
docker compose logs --tail=50 | grep -iE "pool|connection|timeout|prisma"
```

**Resolution:**

- Restart monolith
- Raise pool settings on `DATABASE_URL` if recurring
- Check for connection leaks in long-running scripts

## Rollback Procedures

### Single Service Rollback

```bash
# 1. Stop the service
docker compose stop <service-name>

# 2. Revert to previous image
docker compose up -d <service-name> --force-recreate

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
docker compose down
pnpm install --frozen-lockfile
pnpm --filter=@faltu/db prisma generate
docker compose up -d
pnpm eco status
```

## Health Check Commands

| Command | What it tells you |
| --- | --- |
| `curl -sS http://localhost:3000/health` | Monolith DB + Redis (+ uptime) |
| `curl -sS http://localhost:3000/openapi.json` | OpenAPI contract reachable |
| `pnpm eco status` | Workspace package list |
| `pnpm eco health` | Check monolith and WebSocket gateway `/health`; exit non-zero if either is unavailable |
| `pnpm check:api-contract` | Docs ↔ routes sync |
| `pnpm verify` | typecheck → test → lint → build → api-contract |
| `docker compose ps` | Data-store containers |

## Post-Incident Process

1. **Resolve** — Fix the immediate issue. Get orders flowing.
2. **Communicate** — Notify affected users if customer-facing.
3. **Document** — Add entry to `docs/DECISIONS.md` if architectural change needed.
4. **Prevent** — Add test, monitoring, or runbook entry to prevent recurrence.

## Per-Data-Store Recovery

### PostgreSQL

**Scenario:** Data corruption, accidental delete, or schema migration failure.

```bash
# 1. Identify the recovery target (timestamp or transaction ID)
#    Find the exact time of corruption from application logs or incident report.

# 2. Stop all services that write to PostgreSQL
docker compose stop monolith

# 3. Restore from latest pg_dump
pg_restore -d faltu --clean --if-exists \
  gs://faltu-backups/postgres/daily/faltu_2026-07-19.dump

# 4. Replay WAL to point-in-time (if pg_dump is older than target)
#    Requires WAL archive available in GCS bucket.
#    Recovery.conf:
#      restore_command = 'gsutil cp gs://faltu-backups/postgres/wal/%f %p'
#      recovery_target_time = '2026-07-19 14:30:00 UTC'
pg_ctl start -D /var/lib/postgresql/data -w

# 5. Verify data integrity
psql -d faltu -c "SELECT count(*) FROM orders WHERE created_at > now() - interval '24h'"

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
#    - Serviceability: no GeoHash index exists — coverage is haversine over seeded city anchors (no `seed:geohash` script)
#    - Rate limit counters: auto-regenerate on first request
#    - Session data: users re-authenticate (session loss = degraded login)
pnpm eco db:rebuild-cache

# 5. Verify key counts match expected baseline
redis-cli DBSIZE
```

**RTO:** < 15 min. **RPO:** < 1 hour (RDB snapshot every 60min), < 5 min (AOF + every-write append).

### Redpanda 🚧 Stage 2+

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

### ScyllaDB 🚧 Stage 2+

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
#    Snapshots stored at: gs://faltu-backups/scylla/snapshots/
```

**RTO:** < 10 min. **RPO:** 0 (RF=3, 1 node failure is transparent).

### Typesense 🚧 Stage 2+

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

> Last updated: 2026-07-24

| Service | Port | Health check |
|---------|------|--------------|
| postgres | 5434 (host) / 5432 (container) | `docker compose exec postgres pg_isready -U faltu` |
| redis | 6379 | `docker compose exec redis redis-cli ping` |
| Monolith | 3000 | `curl http://localhost:3000/health` |
| WebSocket Gateway | 3001 | `curl http://localhost:3001/health` |

<!-- AUTO-GENERATED:END health-endpoints -->

All modules run inside the monolith container. Individual service Dockerfiles added on extraction (Stage 2+).

### Backend startup and module resolution

Use `pnpm eco dev` for source watching or [build and run the compiled backends locally](MONOREPO.md#run-the-compiled-backend-locally). The compiled workspace commands use `start:local`. Plain Node can treat `@faltu/modules/order` as a directory in a pnpm checkout. Check the WebSocket gateway's optional `@faltu/modules/event-bus` import as well when using the Kafka mirror.

The two Dockerfiles create a separate `node_modules/@faltu/modules/package.json` export map in the packaged output. If an image reports `ERR_UNSUPPORTED_DIR_IMPORT`, inspect that map and the corresponding module's `dist/index.js`. Keep the image command `node dist/server.js`. Verify database and Redis readiness and both health endpoints separately.

<!-- AUTO-GENERATED:BEGIN eco-commands -->

> Last updated: 2026-07-24

| Command | When to use |
|---------|-------------|
| `pnpm eco status` | Show health of all workspaces |
| `pnpm verify` | Full verification pipeline (typecheck → lint → test → build) |
| `pnpm eco dev` | Start monolith + ws-gateway dev servers |
| `pnpm eco health` | Check both `/health` endpoints; exit non-zero if either is unavailable |
| `pnpm eco db:status` | Database connection health |
<!-- AUTO-GENERATED:END eco-commands -->
