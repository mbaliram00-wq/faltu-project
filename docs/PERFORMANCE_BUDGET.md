# Performance Budgets & Capacity Planning

**Last Updated:** 2026-07-25
**Status: Partial** — Stage 1 API budgets are working targets; load baselines Planned ([LOAD_TESTING.md](./LOAD_TESTING.md)).

> **Product constraint:** 10 minutes order-to-doorstep p95 (end-to-end).
> **Related:** [SLA_SLO.md](./SLA_SLO.md) · [APP_PERFORMANCE.md](./APP_PERFORMANCE.md) · [OBSERVABILITY.md](./OBSERVABILITY.md) · [COST_OPTIMIZATION.md](./COST_OPTIMIZATION.md)

---

## 1. Budget layers

| Layer | What we measure |
| --- | --- |
| Product | Doorstep time (multi-service; Planned end-to-end telemetry) |
| API | Monolith latency per route |
| Dependencies | Postgres, Redis |
| Client | App start / screen (Planned — no apps in repo) |

## 2. Stage 1 API latency budgets (targets)

| Endpoint class | p50 | p95 | p99 | Notes |
| --- | --- | --- | --- | --- |
| `GET /health` | &lt; 20ms | &lt; 50ms | &lt; 100ms | Includes DB+Redis checks |
| `GET` reads (order/payment/inventory) | &lt; 30ms | &lt; 100ms | &lt; 200ms | Single-region, warm DB |
| `POST /orders` | &lt; 50ms | &lt; 150ms | &lt; 300ms | Write + items |
| `POST /payments/*` | &lt; 50ms | &lt; 150ms | &lt; 300ms | Confirm path idempotent |
| `PATCH` status | &lt; 40ms | &lt; 120ms | &lt; 250ms | + OrderEvent insert |

Measure via access-log `duration` field until Prometheus exists.

## 3. Error & availability budgets

See [SLA_SLO.md](./SLA_SLO.md). Stage 1 practical targets:

| Signal | Target |
| --- | --- |
| Availability (non-maintenance) | 99.9% monthly (stretch) |
| 5xx rate | &lt; 0.1% of requests |
| Global rate limit | `RATE_LIMIT_MAX` / 60s (default 200) — protect capacity |

## 4. Capacity model (Stage 1 single monolith)

| Resource | Guidance |
| --- | --- |
| Node process | 1–N replicas behind LB; sticky sessions are not required when all replicas share the same Redis session store. Each authenticated request depends on Redis session lookup and revocation checks, so track Redis latency, saturation and failover. |
| Postgres connections | Size pool per replica; watch active connections under load |
| Redis | Small footprint for rate-limit + pub/sub |
| Body size | 1mb JSON limit |

Rough starting point for a single city pilot: size for **peak RPS** from load tests, not marketing DAU slides. Revisit after first `LOAD_TESTING` baseline.

## 5. Scaling triggers (ops)

| Signal | Action |
| --- | --- |
| p95 API &gt; budget for 15m | Investigate slow queries / scale replicas |
| DB CPU &gt; 80% sustained | Indexes, read path, vertical scale |
| Redis memory high | Review keys; rate-limit cardinality |
| Event loop lag (future metric) | Profile handlers |

## 6. Client budgets (Planned)

See [APP_PERFORMANCE.md](./APP_PERFORMANCE.md). Enforce when first Expo/web app lands.

## 7. Review cadence

- After every load-test run
- Quarterly with SLO review
- After major schema or endpoint changes

## 8. References

- [FAILURE_MODES.md](./FAILURE_MODES.md)
- [CACHING_STRATEGY.md](./CACHING_STRATEGY.md)
