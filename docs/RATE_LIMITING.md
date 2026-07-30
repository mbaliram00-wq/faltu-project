# Rate Limiting Strategy

**Last Updated:** 2026-07-24
**Status: Partial** (Stage 1 global limit Implemented; per-endpoint tables Planned)

> **Stage 1 (implemented):** A single global limiter on the monolith applies to all routes after auth middleware.
> Window = 60s, max = `RATE_LIMIT_MAX` (default **200**). Store = Redis when ready, else in-memory.
> Library = `express-rate-limit` + `rate-limit-redis`. Standard rate-limit headers are enabled; legacy
> `X-RateLimit-*` headers are disabled. See [API.md § Rate Limiting](./API.md#13-rate-limiting).
>
> The per-endpoint tables below are the **target design** for multi-service / gateway extraction. They are **not**
> separate Redis buckets on Stage 1.

## Stage 1 — Implemented

| Scope | Limit | Window | Keying |
|---|---|---|---|
| Entire monolith | `RATE_LIMIT_MAX` (default 200) | 1 minute | Library default (IP-based when no custom key) |

On limit exceeded: HTTP **429**. Clients should back off and retry after the window resets.

## Target — Per-Endpoint Rate Limits (not Stage 1)

| Endpoint Group | Limit | Window | Applies To |
|---|---|---|---|
| Auth endpoints | 10 req/min per IP | 1 min sliding | All clients |
| `POST /orders` | 30 req/min per user | 1 min sliding | Buyer app |
| Catalog (future) | 200 req/min per user | 1 min sliding | Buyer app |
| Cart (future) | 100 req/min per user | 1 min sliding | Buyer app |
| Location ingest (future) | 60 req/min per rider | 1 min sliding | Delivery app |
| Search (future) | 100 req/min per user | 1 min sliding | Buyer app |
| Admin (future) | 30 req/min per admin | 1 min sliding | Admin app |
| Support (future) | 20 req/min per agent | 1 min sliding | Support agent app |
| Webhook endpoints (future) | 100 req/min per provider | 1 min sliding | PSPs, SMS providers |
| Public endpoints | 60 req/min per IP | 1 min sliding | Unauthenticated |

## Mobile-Specific Rate Limiting

| Concern | Strategy |
|---|---|
| Token bucket per device | `X-Device-Id` header + user id → composite key in Redis |
| Burst allowance | 2× base limit for the first 10s after cold start (accounts for cache warmup) |
| Offline queue flush | Flushed at 1 req/500ms per endpoint — never burst all queued actions at once |
| Push notification delivery | FCM: 600 req/s per project (Google limit). APNs: varies by connection. Queue with max 10/s per device |
| Retry-After header | Client must respect `Retry-After` header from 429 responses. Exponential backoff starts after first 429 |

## Architecture

### Stage 1 (current)

```text
Monolith Express → express-rate-limit
  └── store: rate-limit-redis (REDIS_URL) when Redis ready, else memory
```

### Target (gateway extraction)

```text
API Gateway (Express) → Redis token bucket (sliding window)
  ├── Per-IP: unauthenticated endpoints
  ├── Per-user: authenticated endpoints (userId from JWT)
  └── Per-device: `X-Device-Id` header (rate limiter bypass for offline-synced requests)
```

Target design: rate limit state in Redis **state tier** (`allkeys-noeviction`); per-user/per-device buckets and
`Retry-After` on 429.

## iOS/Android Push Notification Rate Limits

| Provider | Limit | Strategy |
|---|---|---|
| FCM | 600 requests/second per project | Throttle at API Gateway, batch notifications per topic |
| APNs | 75 connections per second per host | Reuse HTTP/2 connections, queue excess |

## Monitoring

| Alert | Condition | Severity |
|---|---|---|
| Rate limit hit rate > 5% of total requests | Legitimate users throttled | P2 |
| Burst > 10× normal rate | Potential DDoS | P0 |
| Redis rate limit key count > 1M | Memory pressure from stale keys | P2 |
