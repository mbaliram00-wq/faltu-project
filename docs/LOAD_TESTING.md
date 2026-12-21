# Load Testing & Performance Baseline

**Last Updated:** 2026-12-21
**Status: Partial** (one historical mixed-read local pilot; the capacity targets below are still planned)

> Stage 1 live HTTP surface is small (`/health`, `/orders`, `/payments`, `/inventory`, `/openapi.*`). Numbers and
> multi-service tables below are **capacity targets**, not measured production SLOs for the current monolith.
> Live endpoints: [API.md](./API.md).

## Historical local pilot — 2026-12-13

> **Historical mixed-read workload, superseded by the current script.** This pilot included
> `GET /openapi.json` in every iteration, so the numbers below measure documentation serialization and
> transfer as much as buyer reads. The current `scripts/perf/k6-buyer-read.js` measures only
> `GET /health` and `GET /orders`, enforces a loopback-only `BASE`, disables redirects, aborts setup on
> failed dev-login, and fails the run on any failed route assertion or payload check. Re-run it against
> a disposable local stack before citing a new baseline.

Bounded pilot, not a capacity certification. Disposable PostgreSQL 17 + Redis 7 on the same host,
monolith started with `tsx src/server.ts` at repository master `33e45aa13` plus the e2e harness branch.
k6 `0.54.0` in Docker (`--network host`), 5 VUs for 20 s, one setup dev-login, then three sequential
reads per iteration: `GET /health`, `GET /orders` (seeded buyer token), `GET /openapi.json`.

| Metric | Result |
| --- | --- |
| Requests / failures | 14,329 / 0 (`http_req_failed` 0.00%) |
| Throughput | ~716 req/s aggregate |
| Latency | avg 6.86 ms, med 5.73 ms, p95 15.7 ms, max 51.4 ms |
| Iterations | 4,776 completed, 0 interrupted |

`/openapi.json` dominates response bytes (~3.8 GB received) and is a static file read; the run therefore
does **not** measure order-query or write-path capacity. No auth failure, rate-limit (`RATE_LIMIT_MAX=100000`)
or saturation behaviour was exercised. Treat the historical run as a mixed-read smoke reference, not an SLO
or a measurement of the current script.

Command (from the harness worktree, with the disposable stack up; `BASE` must be a loopback origin):

```bash
docker run --rm --network host -e BASE=http://127.0.0.1:3000 -i grafana/k6:0.54.0 run - \
  < scripts/perf/k6-buyer-read.js
```

---

## Tooling

| Tool                | Use Case                                           | Target Services                     |
| ------------------- | -------------------------------------------------- | ----------------------------------- |
| **k6**              | HTTP API load testing, spike testing, soak testing | All 8 monolith modules (via API Gateway) (see ADR-043)   |
| **Locust**          | Ramp-up testing, user-behavior simulation          | Order, Payment, Catalog, Search     |
| **artillery**       | WebSocket connection testing                       | Real-time sync layer (Stage 2)      |
| **redis-benchmark** | Redis throughput validation                        | Inventory, Serviceability, Dispatch |
| **pgbench**         | PostgreSQL query throughput                        | All PostgreSQL-backed services      |
| **vegeta**          | Ad-hoc latency probing                             | Any endpoint during incident        |

---

## Service-Level Baselines

### Hot Path (Order → Payment → Dispatch → Delivery)

| Service      | Endpoint                      | Target p50 | Target p95 | Target p99 | Max RPS | Test Profile                 |
| ------------ | ----------------------------- | ---------- | ---------- | ---------- | ------- | ---------------------------- |
| API Gateway  | Any route                     | < 5ms      | < 15ms     | < 30ms     | 15,000  | Burst: 10s at 20K req/s      |
| Order        | `POST /v1/orders`             | < 50ms     | < 150ms    | < 200ms    | 500     | Ramp: 10→500 over 60s        |
| Payment      | `POST /v1/payments/checkout`  | < 200ms    | < 500ms    | < 1s       | 250     | Spike: 0→250 instantly       |
| Payment      | `POST /v1/payments/webhook`   | < 100ms    | < 300ms    | < 500ms    | 500     | Steady: 200 req/s for 10 min |
| Dispatch     | `PATCH /v1/dispatch/accept`   | < 50ms     | < 150ms    | < 200ms    | 200     | Spike: 0→200 instantly       |
| Logistics    | `GET /v1/logistics/eta`       | < 30ms     | < 100ms    | < 150ms    | 1,000   | Steady: 500 req/s for 5 min  |
| Picker       | `POST /v1/picker/assign`      | < 30ms     | < 100ms    | < 150ms    | 100     | Steady: 50 req/s for 10 min  |
| Inventory    | `POST /v1/inventory/pick`     | < 10ms     | < 30ms     | < 50ms     | 2,000   | Spike: 0→2,000 instantly     |
| Notification | `POST /v1/notifications/send` | < 200ms    | < 500ms    | < 1s       | 500     | Burst: 5s at 1,000 req/s     |

### Discovery Path (Catalog → Search → Recommendations)

| Service         | Endpoint                       | Target p50 | Target p95 | Target p99 | Max RPS | Test Profile                   |
| --------------- | ------------------------------ | ---------- | ---------- | ---------- | ------- | ------------------------------ |
| Catalog         | `GET /v1/catalog/products`     | < 20ms     | < 80ms     | < 150ms    | 2,500   | Steady: 1,000 req/s for 10 min |
| Search          | `GET /v1/search`               | < 20ms     | < 50ms     | < 100ms    | 2,500   | Ramp: 10→2,500 over 120s       |
| Serviceability  | `GET /v1/serviceability/stores` | < 5ms     | < 15ms     | < 30ms     | 5,000   | Spike: 0→5,000 instantly       |
| Recommendations | `GET /v1/recommendations`      | < 50ms     | < 150ms    | < 200ms    | 500     | Steady: 200 req/s for 10 min   |
| Cart            | `POST /v1/cart/items`          | < 20ms     | < 50ms     | < 100ms    | 500     | Steady: 200 req/s for 5 min    |

### Supporting Path (User → Support → Fraud → Delivery Matching → Pricing)

| Service           | Endpoint                        | Target p50 | Target p95 | Target p99 | Max RPS | Test Profile                   |
| ----------------- | ------------------------------- | ---------- | ---------- | ---------- | ------- | ------------------------------ |
| User              | `GET /v1/users/:id`             | < 20ms     | < 50ms     | < 100ms    | 1,000   | Steady: 400 req/s for 5 min    |
| Support           | `GET /v1/support/tickets`       | < 30ms     | < 100ms    | < 200ms    | 100     | Steady: 50 req/s for 5 min     |
| Fraud             | `POST /v1/fraud/score/order`    | < 50ms     | < 200ms    | < 500ms    | 500     | Ramp: 10→500 over 60s          |
| Ratings           | `GET /v1/ratings/store/:storeId`| < 10ms     | < 30ms     | < 50ms     | 2,000   | Steady: 800 req/s for 5 min    |
| Delivery Matching | `GET /v1/delivery-matching/score` | < 100ms  | < 300ms    | < 500ms    | 200     | Spike: 0→200 instantly         |
| Dynamic Pricing   | `GET /v1/pricing/surge`         | < 10ms     | < 30ms     | < 50ms     | 5,000   | Burst: 10s at 8K req/s         |

### Domain Path (B2B, QCom, State Machine)

| Service           | Endpoint                        | Target p50 | Target p95 | Target p99 | Max RPS | Test Profile                   |
| ----------------- | ------------------------------- | ---------- | ---------- | ---------- | ------- | ------------------------------ |
| B2B Supply Chain  | `POST /v1/b2b/orders`           | < 50ms     | < 200ms    | < 500ms    | 100     | Steady: 50 req/s for 5 min     |
| Quick Commerce    | `GET /v1/quick-commerce/products` | < 20ms   | < 80ms     | < 150ms    | 500     | Ramp: 10→500 over 60s          |
| State Machine     | `POST /v1/state-machine/validate` | < 10ms   | < 30ms     | < 50ms     | 1,000   | Steady: 400 req/s for 5 min    |

### Infrastructure

| Component     | Metric                 | Target                              | Test                                    |
| ------------- | ---------------------- | ----------------------------------- | --------------------------------------- |
| API Gateway   | Concurrent connections | 5,000                               | k6 mixed workload at 15K req/s         |
| PostgreSQL    | Max connections        | 200 (pooled via PgBouncer)          | `pgbench -c 200 -j 8 -T 300`          |
| PostgreSQL    | Disk IOPS              | 3,000 (provisioned)                  | `pgbench` with large working set       |
| Redis         | Operations/sec         | 100,000                             | `redis-benchmark -q -n 100000`        |
| Redpanda      | Throughput (MB/s)      | 200 MB/s per partition              | `kafka-producer-perf-test`            |
| Redpanda      | Max partition count    | 100 per broker                      | Topic creation + producer throughput   |
| Typesense     | Queries/sec            | 5,000 per node                      | k6 search endpoint at 2,500 QPS       |
| Firestore     | Document reads/sec     | 10,000 (before Stage 2 migration)   | k6 order tracking at 10K concurrent   |
| ScyllaDB      | Read latency p99       | < 10ms                              | c-s stress with 1K concurrent clients  |
| Temporal      | Workflow throughput    | 1,000 workflows/sec                 | Temporal `workflowstress` CLI         |

---

## Traffic Modeling

### Peak Hour Profile

```
Ramp-up (6:00-9:00)
  ▲ 500 req/s (morning coffee run — beverages, breakfast)
  │
Peak (12:00-14:00)
  │ 2,500 req/s (lunch rush — prepared food + groceries)
  │
Plateau (17:00-19:00)
  │ 2,000 req/s (evening commute — dinner essentials)
  │
Secondary Peak (21:00-23:00)
  │ 1,500 req/s (late-night cravings — snacks, ice cream)
  │
Trough (00:00-06:00)
  ▼ 50 req/s (minimal activity)
```

### Test Scenarios

| Scenario                | Profile                                              | Duration | Goal                                                        |
| ----------------------- | ---------------------------------------------------- | -------- | ----------------------------------------------------------- |
| **Steady state**        | Average peak load (2,000 req/s)                      | 30 min   | Verify sustained throughput, no memory leak                 |
| **Peak burst**          | 3× average (6,000 req/s for 30s)                     | 5 min    | Verify autoscaling triggers within SLA                      |
| **Spike**               | 0 → 5,000 req/s instantly                            | 1 min    | Verify circuit breakers + queue growth handling             |
| **Soak**                | 1.5× average (3,000 req/s)                           | 4 hours  | Verify no degradation over time, connection pool exhaustion |
| **Stressed dependency** | Average load + one downstream service degraded       | 10 min   | Verify fallback behavior (static ETA, stale inventory)      |
| **Festival surge**      | 5× average (10,000 req/s) simulating Diwali/New Year | 15 min   | Verify horizontal scaling, Kafka lag recovery               |

### Edge Case & Resilience Scenarios

| Scenario                      | Trigger                                | Expected Behavior                   | Verification                      |
| ----------------------------- | -------------------------------------- | ----------------------------------- | --------------------------------- |
| Redis down (inventory)        | Stop Redis container for 30s           | Soft reservation falls back to PG   | Cart checkout succeeds, < 5s      |
| Redpanda broker failure       | Kill 1 of 3 brokers for 60s            | Producers retry, consumers rebalance| No order loss, lag < 30s recovery |
| Database replica lag spike    | Inject 10s replication delay           | Reads fall back to primary          | No stale data served > 5s         |
| PgBouncer pool exhaustion     | Saturate all 200 connections           | New connections queued, 503 after 5s| Error rate < 1%, no crash         |
| PSP (Razorpay) timeout        | Stub 20s response delay                | Circuit breaker opens in 10s        | Fallback PSP activated            |
| FCM push rate limited         | Exceed 600 req/s for 10s              | Queue drains at 500 req/s           | No notification loss, lag < 60s   |
| Certificate expiry simulation | Set system clock 48h ahead             | mTLS handshake fails gracefully     | Clear error, not crash            |

### K6 Test Example

```javascript
import http from 'k6/http';
import { check, sleep } from 'k6';
import { Rate, Trend } from 'k6/metrics';

const errorRate = new Rate('errors');
const orderLatency = new Trend('order_create_latency');

export const options = {
  stages: [
    { duration: '2m', target: 100 }, // ramp up
    { duration: '5m', target: 500 }, // peak
    { duration: '2m', target: 0 }, // ramp down
  ],
  thresholds: {
    errors: ['rate<0.01'], // < 1% errors
    http_req_duration: ['p(95)<200'], // p95 < 200ms
    order_create_latency: ['p(99)<500'], // p99 < 500ms
  },
};

const BASE_URL = __ENV.BASE_URL || 'http://localhost:3000';

export default function () {
  const payload = JSON.stringify({
    storeId: 'store_test_001',
    items: [{ productId: 'prod_001', quantity: 2 }],
    addressId: 'addr_test_001',
    paymentMethod: 'razorpay_upi',
  });

  const res = http.post(`${BASE_URL}/v1/orders`, payload, {
    headers: { 'Content-Type': 'application/json' },
  });

  check(res, {
    'status is 201': (r) => r.status === 201,
    'response time < 200ms': (r) => r.timings.duration < 200,
  });

  errorRate.add(res.status !== 201);
  orderLatency.add(res.timings.duration);

  sleep(1);
}
```

---

## The 2 AM Drill

An automated, scheduled load test run weekly during low-traffic hours (2 AM Sunday). Named after the worst time for a
production incident.

### Schedule

| Component                  | Frequency | Time                     | Duration |
| -------------------------- | --------- | ------------------------ | -------- |
| Full system (all services) | Weekly    | Sunday 02:00-03:00 UTC   | 60 min   |
| Hot path only              | Daily     | 02:00-02:15 UTC          | 15 min   |
| Database failover          | Bi-weekly | Saturday 02:00-02:30 UTC | 30 min   |
| Circuit breaker validation | Monthly   | Sunday 02:00-03:00 UTC   | 60 min   |

### Drill Automation

```bash
# Trigger full drill
pnpm eco drill:full

# The drill will:
# 1. Enable maintenance mode (user-facing banner: "Scheduled maintenance")
# 2. Run k6 test suite: steady → burst → spike → soak → stressed
# 3. Capture all metrics: latency, error rate, throughput, GC pause, connection pool
# 4. Compare against baselines from LOAD_TESTING.md
# 5. Generate pass/fail report per service
# 6. Disable maintenance mode
# 7. Post results to Slack #engineering
```

### Pass/Fail Gates

| Gate                | Criterion                                            | Fail Action                     |
| ------------------- | ---------------------------------------------------- | ------------------------------- |
| Latency (p95)       | All services within baseline × 1.5                   | Slack alert, create Jira ticket |
| Error rate          | < 0.5% for all endpoints                             | PagerDuty if > 2%               |
| Autoscaling trigger | HPA scales within 2 min of load increase             | Review HPA config               |
| Recovery            | System returns to baseline within 5 min of load drop | Check for memory leak           |
| No crash            | Zero Sentry errors during drill                      | Investigate each error          |
| Data consistency    | Inventory counts match before/after drill            | Run reconciliation script       |

---

## Bottleneck Tables

### Current Known Bottlenecks

| Service          | Bottleneck                                   | Current Limit                      | Mitigation                                              | Timeline |
| ---------------- | -------------------------------------------- | ---------------------------------- | ------------------------------------------------------- | -------- |
| Inventory `DECR` | Redis single-key contention for popular SKUs | 50K ops/sec per key                | Slot-based inventory sharding (per shelf, not per SKU)  | Stage 2  |
| Payment webhook  | Sequential HMAC verification                 | 500 webhooks/sec                   | Parallel verification with ordered commit               | Stage 2  |
| Dispatch scoring | Real-time GeoHash kRing lookup under load    | 200 assignments/sec                | Pre-compute candidate pools per zone (refresh every 5s) | Stage 2  |
| Search typesense | Index merge under write load                 | 500 writes/sec                     | Batch index updates, deduplicate within 1s window       | Stage 1  |
| Firestone reads  | Read cost spikes at 10K concurrent           | $threshold reached at 10K sessions | WebSocket migration (Stage 2)                           | Stage 2  |

### How to Discover New Bottlenecks

1. Run 2 AM Drill → check pass/fail gates
2. If any service fails latency gate → drill down:
   - Is it CPU-bound? → Check flamegraph (pyroscope)
   - Is it I/O-bound? → Check connection pool saturation
   - Is it lock-contention? → Check Redis/DB slowlog
   - Is it GC-bound? → Check GC pause metrics (Node.js `--trace-gc`)
3. Document new bottleneck in table above
4. Create mitigation ticket with priority matching impact

## Capacity Forecasting

| Forward Window | Method | Tool | Review Cadence |
|---|---|---|---|
| 1 month | Linear projection from current traffic trends + known marketing campaigns | Prometheus metrics + spreadsheet | Fortnightly |
| 3 months | Seasonal adjustment (Diwali, New Year peaks) + growth rate assumption | Historical load test data | Monthly |
| 12 months | Business growth target (orders/month) × per-order resource consumption | Unit economics model | Quarterly |

### Per-Service Capacity Thresholds

| Service | Metric | Scale Trigger | Alert Threshold | Hard Limit |
|---|---|---|---|---|
| Order | DB connection pool % | > 60% | > 80% for 5 min | 100% → P0 |
| Payment | PSP circuit breaker state | > 10% errors in 30s | > 5% errors in 60s | Open → P0 |
| Inventory | Redis memory usage | > 70% | > 85% | > 95% → P1 |
| Dispatch | Assignment queue depth | > 100 pending | > 500 pending | > 2000 → P0 |
| Search | Typesense index size | > 70% of RAM | > 85% | > 95% → P1 |
| Logistics | ScyllaDB read latency p99 | > 50ms | > 100ms | > 200ms → P1 |

## Performance Regression Budget

| Metric | Budget | Enforcement |
|---|---|---|
| p95 latency per endpoint | < 1.5× baseline | CI gate: pre-release soak fails if exceeded |
| p99 latency per service | < 2× baseline | CI gate: pre-release soak fails if exceeded |
| Error rate | < 0.5% absolute | CI gate: any endpoint > 1% fails |
| P50 baseline drift (30d) | < 20% increase over 30 days | Weekly digest alert if exceeded |

---

## Load Test Data Strategy

### Data Requirements

| Data Type       | Size                             | Freshness                 | Source                                |
| --------------- | -------------------------------- | ------------------------- | ------------------------------------- |
| Product catalog | 10,000 SKUs                      | Static (refreshed weekly) | Anonymized production snapshot        |
| Store inventory | 50 stores × 10K SKUs = 500K rows | Static                    | Generated from catalog                |
| User accounts   | 1,000 test users                 | Static                    | Synthetic, no PII                     |
| Addresses       | 3 per user = 3,000               | Static                    | Geographically distributed in Gurgaon |
| Rider locations | 500 riders                       | Generated at test runtime | Random H3 hexes within service area   |
| Order history   | 100K orders                      | Static                    | Generated from previous test runs     |
| Payment tokens  | 1,000 tokens                     | Static (mock tokens)      | Razorpay test mode                    |

### Data Isolation

- Load test data lives in a separate PostgreSQL database: `faltu_loadtest`
- Load test Firebase project: `faltu-loadtest` (separate from staging/production)
- Test Redis instance: `redis-loadtest.faltu.local:6380`
- All test data is synthetic — never use production PII in load tests
- Database is reset between full drills (truncate + re-seed)

---

## CI/CD Integration

| Gate           | When                           | What Runs                            | Blocking                                |
| -------------- | ------------------------------ | ------------------------------------ | --------------------------------------- |
| PR pre-submit  | Every PR                       | Unit + integration tests             | Yes                                     |
| PR performance | Every PR on hot-path services  | k6 smoke test (30s, 50 req/s)        | Warning only                            |
| Nightly        | Daily 3 AM                     | 10-min hot-path load test at 2× peak | Alert only                              |
| Weekly drill   | Sunday 2 AM                    | Full 60-min drill at 5× peak         | PagerDuty if failed                     |
| Pre-release    | Before every production deploy | 15-min soak at 3× peak               | Blocks release if failed                |
| Pre-festival   | 2 weeks before Diwali/New Year | 30-min festival surge (10× peak)     | Requires sign-off from engineering lead |

---

## Frontend Performance Budgets

Web and mobile apps have their own performance baselines, enforced via Lighthouse CI (web) and Detox custom metrics
(mobile). These are the frontend-facing ceilings — if a frontend page is slow, the API latency is irrelevant.

| App               | Metric                | Target (p95) | Tool            | CI Gate       |
| ----------------- | --------------------- | ------------ | --------------- | ------------- |
| admin-app         | Cold start            | < 2.5s       | Lighthouse CI   | PR blocking   |
| manager-app       | Multi-store dashboard | < 1.5s       | Lighthouse CI   | PR blocking   |
| kitchen-app       | Queue load (50 ord)   | < 500ms      | Lighthouse CI   | Warning       |
| support-agent-app | Ticket queue (100)    | < 1.0s       | Lighthouse CI   | PR blocking   |
| buyer-app         | Cold start (mobile)   | < 2.0s       | Detox metric    | Release       |
| partner-app       | Catalog load          | < 1.5s       | Lighthouse CI   | Warning       |
| Web LCP           | All web apps          | < 2.5s       | Lighthouse CI   | PR blocking   |
| Web CLS           | All web apps          | < 0.1        | Lighthouse CI   | PR blocking   |
| Web TBT           | All web apps          | < 200ms      | Lighthouse CI   | PR blocking   |
| JS bundle (web)   | All web apps          | < 12MB       | Vite analyzer   | Warning       |
| JS bundle (mobile)| buyer-app             | < 15MB       | Metro analyzer  | Release block |

---

## Passing a Load Test

A service passes its load test when ALL of the following hold for the entire test duration:

1. **p95 latency** ≤ baseline × 1.5 (no more than 50% degradation from baseline)
2. **Error rate** < 0.5% (excluding known rate-limited endpoints)
3. **Zero crashes** — no Sentry fatal/error events attributable to the load
4. **No connection pool exhaustion** — PostgreSQL connections < 80% of max, Redis connections < 80%
5. **Memory stable** — no monotonic memory growth (leak check)
6. **Autoscaling** works as configured — HPA scales replicas within 2 min of load increase
7. **Recovery** — p99 returns to baseline within 3 min of load returning to normal
