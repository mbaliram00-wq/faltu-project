# Observability

**Last Updated:** 2026-07-25
**Status: Partial** — Stage 1 implementation described; metrics now live (Prometheus text-format `/metrics`, no deps); Stage 2+ targets marked.

> How we know what the system is doing — logging, metrics, tracing, health checks, and alerting.
> **Related:** [ON_CALL.md](./ON_CALL.md) · [RUNBOOK.md](./RUNBOOK.md) · [TROUBLESHOOTING.md](./TROUBLESHOOTING.md) ·
> [SLA_SLO.md](./SLA_SLO.md) · [PERFORMANCE_BUDGET.md](./PERFORMANCE_BUDGET.md) · [CRASH_REPORTING.md](./CRASH_REPORTING.md)

---

## 1. Overview

Observability breaks into three pillars plus health and alerting:

```
                    ┌──────────┐
                    │  Health  │
                    │  Checks  │
                    └────┬─────┘
                         │
       ┌─────────────────┼─────────────────┐
       │                 │                 │
   ┌───┴───┐        ┌───┴───┐        ┌───┴───┐
   │ Logs  │        │Metrics│        │Traces │
   └───┬───┘        └───┬───┘        └───┬───┘
       │                 │                 │
       └─────────────────┼─────────────────┘
                         │
                    ┌────┴────┐
                    │Alerting │
                    └─────────┘
```

**Stage 1 (live):** Structured JSON logs via Pino with `X-Request-Id` correlation, `/health` endpoints checking DB + Redis, access-log middleware recording duration per request. **Metrics (live):** `/metrics` in Prometheus text format — request counters/duration histograms per route + order/welfare/substitution/stuck business counters + gauges; Prometheus service via `docker compose --profile monitoring` with alert rules (down, 5xx, latency, substitution spike, stuck orders). Tracing still not live.

**Stage 2+ (planned):** Prometheus metrics per service, OpenTelemetry SDK instrumentation, Jaeger/Tempo for trace storage, Grafana dashboards auto-provisioned per service.

---

## 2. Stage 1 Implementation

### What's live

| Component | Implementation | Location |
|-----------|---------------|----------|
| Logging | Pino structured JSON logger | `packages/utils/src/logger.ts` |
| Request ID | `X-Correlation-ID` canonical (alias: `X-Request-Id`) — client-provided or server-generated; both headers echoed | `apps/backend/monolith/src/server.ts:48` |
| Access log | Pino info log per request with method, url, status, duration, requestId | `apps/backend/monolith/src/server.ts:54-66` |
| Health endpoint | `GET /health` — checks PostgreSQL + Redis, returns `ok` or `degraded` (503); `GET /healthz` liveness; `GET /readyz` readiness | `apps/backend/monolith/src/server.ts:85-112` |
| WS health | `GET /health` — returns connections count + uptime | `apps/backend/ws-gateway/src/gateway.ts:71-84` |
| PII redaction | `redact` config on Pino: auth headers, cookies, password, token | `packages/utils/src/logger.ts:5` |
| Graceful shutdown | `SIGTERM`/`SIGINT` → close server → disconnect Prisma + Redis → exit | `apps/backend/monolith/src/server.ts:150-161` |
| Uncaught handlers | `unhandledRejection` → error log, `uncaughtException` → fatal log + exit(1) | `apps/backend/monolith/src/server.ts:166-171` |

### What's NOT live (Stage 2+)

| Component | Target |
|-----------|--------|
| Prometheus `/metrics` endpoint | ✅ live (`GET /metrics` + compose profile `monitoring`) |
| OpenTelemetry SDK instrumentation | Stage 2 |
| Distributed trace storage (Jaeger / Tempo) | Stage 2 |
| Grafana dashboards | Stage 2 |
| OpenSearch / Fluentd log shipping | Stage 2 |
| Structured error response format (RFC 9457) | Stage 2 |
| Queue depth backpressure metrics | Stage 2 |
| Circuit breaker metrics | Stage 2 |
| Database audit logging (pgaudit) | Stage 2 |

---

## 3. Structured Logging

### Log Format

Every service outputs structured JSON logs. Schema:

| Field | Type | Description |
|-------|------|-------------|
| `level` | string | `info` / `warn` / `error` / `fatal` |
| `time` | ISO-8601 | Log event timestamp |
| `msg` | string | Human-readable summary |
| `pid` | int | Process ID |
| `hostname` | string | Host name |
| `name` | string | Logger name |

Pino auto-adds time, pid, hostname, and name. Application-level fields (method, url, duration, etc.) are merged as additional top-level keys.

### Log Levels

| Level | When to use | Example |
|-------|-------------|---------|
| `info` | Normal operation, request start/end, state transitions | Access log, order created |
| `warn` | Recoverable issue, degraded path, validation failure | Circuit breaker open, fallback used, rate limit approached |
| `error` | Operation failed, expected error handling triggered | Downstream timeout, database query failure |
| `fatal` | Process can't continue | Uncaught exception, config validation failure at startup |

### Access Log Pattern

```json
{
  "level": "info",
  "time": "2026-07-25T10:30:00.000Z",
  "pid": 1234,
  "hostname": "faltu-monolith-abc123",
  "msg": "",
  "method": "GET",
  "url": "/orders/ord_abc123",
  "status": 200,
  "duration": 42,
  "requestId": "req_xyz789"
}
```

This is emitted by the request-logging middleware at `server.ts:54-66`. Every log line on that request path carries a matching `requestId` for correlation.

### PII Redaction

Configured at Pino init in `packages/utils/src/logger.ts:5`:

```ts
redact: ['req.headers.authorization', 'req.headers.cookie', 'body.password', 'body.token'],
```

Additional PII masking policies are documented in `SECURITY.md:835-844` for log shipping layers.

### Error Logging

- **AppError** (expected, 4xx): logged at `warn` level with the error object
- **Unhandled errors** (5xx): logged at `error` level with full stack trace
- **Uncaught exception**: logged at `fatal` level, then `process.exit(1)`
- See `server.ts:136-144` for the error middleware and `server.ts:166-171` for uncaught handlers.

---

## 4. Health Checks

### Monolith: `GET /health`

```
GET /health → 200 {"status":"ok","checks":{"database":"ok","redis":"ok","uptime":"1234.56"}}
            → 503 {"status":"degraded","checks":{"database":"error","redis":"ok"}}
```

Checks:
- **Database:** `SELECT 1` via Prisma
- **Redis:** `PING` via ioredis
- **Uptime:** `process.uptime()` (informational, non-failing)

### WS Gateway: `GET /health`

```
GET /health → 200 {"status":"ok","connections":5,"uptime":"1234.56"}
```

Returns current WebSocket connection count — useful for load balancer visibility.

### Health Check Cadence

| Environment | Interval | Consumer |
|-------------|----------|----------|
| Local dev | Manual (`curl localhost:3000/health`) | Developer |
| CI pipeline | Once per integration test run | CI job |
| Production | Every 10s (load balancer) | ALB / nginx / health check endpoint |

---

## 5. Distributed Tracing

### Stage 1: Correlation ID

The monolith uses `X-Correlation-ID` (canonical; `X-Request-Id` accepted as a legacy
alias — same value, both headers echoed) for request correlation:

1. Client may provide `X-Correlation-ID` or `X-Request-Id`; if absent, server generates one via `crypto.randomUUID()`
2. The ID is set on both `req.headers['x-correlation-id']` and `req.headers['x-request-id']` for the request's lifetime, and echoed on the response as `X-Correlation-ID`
3. Every access log line includes `requestId`
4. Downstream services propagate it via the same headers

To trace a request:

```bash
docker compose logs | grep "<request-id>"
```

### Stage 2+ (Planned)

| Component | Implementation |
|-----------|---------------|
| Trace propagation | W3C `traceparent` header (+ existing `X-Correlation-ID`) |
| Sampling | Head-based: 100% for error traces, 10% for success |
| Export | OpenTelemetry collector → OpenSearch / Jaeger |
| Trace context | `trace_id` (technical), `correlation_id` (business entity) |
| Span naming | `{resource}.{operation}` — e.g. `order.create`, `payment.capture` |
| Attributes | `service.{name,version,environment}`, `request.{method,path,status}` |
| Baggage | `x-baggage-user-id`, `x-baggage-store-id` |

Full OpenTelemetry SDK instrumentation is deferred to Stage 2 for Go services. Stage 1 APM is limited to endpoint-level latency extracted from structured JSON logs via OpenSearch aggregation.

Sampling policy: 100% of error traces, 10% of success traces at the ingress gateway, adjustable per service.

---

## 6. Metrics

### Stage 1 (live)

Hand-rolled Prometheus text-format registry (`apps/backend/monolith/src/metrics.ts`):

| Source | Signal |
|--------|--------|
| `http_requests_total{route,method,status}` | Request rate + error rate per route |
| `http_request_duration_seconds` histogram | p50/p95/p99 latency per route |
| `orders_delivered_total` / `welfare_accruals_total{state}` | Business volume |
| `orders_total` / `orders_substituted_total` | Substitution rate (picking quality) |
| `orders_stuck_total{status}` (scrape-time gauge) | Orders stuck >45 min in an active status |
| `returns_created_total` | Return request volume (evidence-enabled flow) |
| `dispatch_assigns_total` | Dispatch assignments (auto + manual, status=ASSIGNED) |
| `returns_stuck_total` | PENDING returns awaiting ops for >2h (scrape-time gauge) |
| Access logs | Correlation + error detail |
| Health checks | Service up/down status |
| Docker stats | CPU, memory per container |
| Pino logs | Error counts, warning frequency |

Metrics aggregation in Stage 1 is manual (`docker compose logs | grep -c "level\":\"error"`) or via OpenSearch queries when available.

### Stage 2+ (Planned)

| Category | Key Metrics | Collection |
|----------|-------------|-----------|
| Business | Orders/min, conversion rate, avg delivery time | Prometheus + Redpanda analytics stream |
| Request | p50/p95/p99 latency, error rate, request rate | Prometheus per service |
| System | CPU, memory, disk, network | Node exporter + Prometheus |
| Redis | Hit rate, eviction rate, memory usage | Redis INFO / Prometheus exporter |
| Database | Query time, connection pool, replication lag | pg_stat_statements, Prometheus |

Every service gets a dedicated Grafana dashboard with RED (Rate, Errors, Duration) metrics:

| Panel | Query | Purpose |
|-------|-------|---------|
| **Request Rate** | `sum(rate(http_requests_total{service="$service"}[5m]))` | Traffic volume per endpoint |
| **Error Rate** | `sum(rate(http_requests_total{service="$service", status=~"5.."}[5m])) / sum(rate(http_requests_total{service="$service"}[5m]))` | Error ratio per endpoint |
| **p50/p95/p99 Latency** | `histogram_quantile(0.99, sum(rate(http_request_duration_seconds_bucket{service="$service"}[5m])) by (le))` | Latency distribution |
| **Saturation** | Per-service: DB pool %, queue depth, cache hit rate, goroutine count | Resource pressure |
| **Upstream Calls** | `histogram_quantile` on outbound HTTP calls | Downstream dependency health |

Dashboards are auto-provisioned via Grafana provisioning API when a new service is deployed. See `SLA_SLO.md:150-157` for the SLO dashboard layout.

### Database Query Performance Baselines

| Metric | Target | Tool |
|--------|--------|------|
| Index hit ratio (read) | > 99% | `pg_stat_user_tables.idx_scan / (seq_scan + idx_scan)` |
| Cache hit ratio | > 95% | `pg_stat_database.blks_hit / (blks_hit + blks_read)` |
| Query time (p99) | < 10ms indexed, < 50ms complex | `pg_stat_statements` + `auto_explain` |
| Active connections | < 80% of pool max | `pg_stat_activity` |
| Replication lag | < 1s | `pg_stat_replication.replay_lag` |

CI gate: Any new migration introducing a sequential scan on a table > 10K rows must be reviewed. Run `EXPLAIN ANALYZE` on all queries in new PACT contracts.

### Service-Level Metrics (for backpressure)

Every service exposes a `/metrics` endpoint (Stage 2) that includes `queue_depth` — the number of in-flight requests currently queued. When queue depth exceeds threshold:

1. Service returns `503 SERVICE_UNAVAILABLE` for low-priority requests
2. API Gateway routes traffic to healthy instances
3. If all instances at capacity, gateway returns `503 UPSTREAM_DOWN`
4. SRE alerted if any service spends > 30s in degraded mode per 5min window

---

## 7. Alerting

### Alert Rules

| Alert | Condition | Severity | Channel |
|-------|-----------|----------|---------|
| Order SLA breach | p95 > 10 min over 5 min window | P0 | PagerDuty + Slack |
| Service down | Health check fails 3 consecutive times | P1 | PagerDuty |
| Error rate spike | 5xx rate > 1% over 5 min | P1 | PagerDuty |
| Circuit breaker open | Any breaker trips | P2 | Slack |
| Redis memory high | Memory > 80% of max | P2 | Slack |
| Database replication lag | Lag > 1s | P2 | Slack |

### Burn-Rate Alerting (SLO-based)

Multi-window burn-rate alerting with different sensitivity per window (see `SLA_SLO.md:137`):

- Short window (5 min): fast detection of severe breaches
- Long window (30 min): confirmation, noise reduction

### Severity Levels

| Level | Definition | Response Time | Examples |
|-------|------------|---------------|----------|
| **P0** | Revenue-impacting. Orders failing. Payments broken. | Immediate (< 5 min) | Payment webhook down, order creation crashing, DB pool exhausted |
| **P1** | Degraded experience. Core flow works but impaired. | < 15 min | Slow ETA, rider location stale, notifications not sending |
| **P2** | Non-critical feature broken. Workaround exists. | < 1 hour | Analytics dashboard down, admin telemetry stale, audit writes failing |
| **P3** | Cosmetic or minor. No user impact. | Next business day | Lint failures, non-blocking test regressions, doc drift |

### On-Call Channels

| Channel | Purpose |
|---------|---------|
| PagerDuty | P0/P1 alerts — push notification + phone call |
| Slack `#ops-alerts` | All alerts (info level) |

---

## 8. Dashboards

### Stage 1

No Grafana dashboards. Current monitoring surface:

- `pnpm eco health` — CLI health check across all services
- `pnpm eco status` — service status summary
- `docker compose logs --tail=50 <service>` — live log tailing
- `docker compose ps` — container status

### Stage 2+ (Planned)

Per-service RED dashboards in Grafana (see §6). Additionally:

| Dashboard | Audience | Panels |
|-----------|----------|--------|
| Operations real-time | SRE, Ops | Order SLA, service health, error rates, queue depths |
| Business daily | Product, Ops | GMV, AOV, orders/min, conversion funnel |
| Product weekly | Product, Eng | Feature adoption, experiment results, crash rates |

Read-only dashboards for all teams. Write access restricted to SRE.

---

## 9. Audit Trails

### Application Audit

- **OrderEvent table:** Immutable append-only log of all order state transitions. Used for dispute resolution, refund audit, and operations analytics. No UPDATE, no DELETE — only INSERT.
- **Application logs:** Structured JSON via Pino with `X-Request-Id` for distributed tracing. Shipped to OpenSearch via Fluentd (Stage 2+).
- **Security audit events:** See `SECURITY.md:806-844` for the full security event catalog (15 event types with payload, retention, and source).

### Database Audit (Stage 2+)

PostgreSQL `pgaudit` extension enabled on `users`, `payments`, `orders` tables.

---

## 10. Related Documents

| Document | Connection |
|----------|-----------|
| `SECURITY.md:806-844` | Security audit events, PII masking in logs |
| `ARCHITECTURE.md:1263-1407` | Full observability section (mixed Stage 1 + Stage 2+) |
| `SLA_SLO.md` | SLO definitions, burn-rate alerting, error budgets |
| `RUNBOOK.md` | Incident response procedures, log grep commands |
| `INCIDENT_MANAGEMENT.md` | Severity levels, escalation paths, postmortem process |
| `APP_PERFORMANCE.md` | Mobile-app specific monitoring (FPS, bundle size, Sentry) |
| `ANALYTICS_INSTRUMENTATION.md` | Product/business analytics (not ops observability) |
| `TESTING_STRATEGY.md` | How observability is verified in CI/CD |
| `DEPLOYMENT_TOPOLOGY.md` | Infrastructure layout for monitoring agents |
| `DISASTER_RECOVERY.md` | Recovery procedures involving observability tooling |
| `ENV.md` | `LOG_LEVEL` and other observability-related env vars |
| `MONOREPO.md` | Package layout for logger and utilities |
