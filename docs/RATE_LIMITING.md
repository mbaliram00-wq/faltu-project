# Rate Limiting Strategy

**Last Updated:** 2026-12-26
**Status: Implemented** — global limiter + per-endpoint limiters live on the monolith (`apps/backend/monolith/src/server.ts`, `makeLimiter`), Redis-backed when `REDIS_URL` is ready, in-memory fallback otherwise.

> Library = `express-rate-limit` + `rate-limit-redis`. Standard rate-limit headers enabled; legacy `X-RateLimit-*` headers disabled. 429 body: `{ error: { code: 'RATE_LIMITED', message: 'Too many requests', details: { retryAfterSec } } }` with `Retry-After` header set.

## Active Redis counters

Each policy uses `rl:<family>:<identity>`. Replicas share counters for the
same family and identity. A public request still spends the global budget.
It no longer spends the authentication budget just because the same IP
visits both endpoints. Limits, identities and windows are unchanged.

| Family | Per-minute maximum | Identity |
|---|---|---|
| `global` | `RATE_LIMIT_MAX` (default 200) | User ID or IP |
| `auth` | 10 | IP |
| `orders-post` | 30 | User ID or IP on the orders router |
| `cart` | 100 | User ID or IP |
| `location-ingest` | 60 | Rider ID or IP |
| `admin` | 30 | Admin ID with role prefix, otherwise IP |
| `webhook` | 100 | One shared bucket for matched payment callbacks |
| `public` | 60 | IP |
| `catalog` | 200 | User ID or IP on the inventory mount |
| `ai` | 30 | User ID or IP |

The per-route limits scale by 1,000 only when `RATE_LIMIT_MAX > 5000`.
Verify login after ordinary browsing at normal limits. Memory fallback is
process-local. Track initialization and recovery separately under #471.

Coordinate replica updates. During the change old and new versions count
independently for up to a window after the last old replica drains. Leave
previous counters to expire. Avoid clearing Redis or rolling back to the
shared prefix during a traffic spike.

## Mobile-Specific Rate Limiting (planning targets)

| Concern | Strategy |
|---|---|
| Token bucket per device | `X-Device-Id` header + user id → composite key in Redis (`deviceLimiter`, 120/min) |
| Burst allowance | 2× base limit for the first 10s after cold start (device limiter above) |
| Offline queue flush | Flushed at 1 req/500ms per endpoint — never burst all queued actions at once |
| Push notification delivery | FCM: 600 req/s per project (Google limit). APNs: varies by connection. Queue with max 10/s per device |
| Retry-After header | Client must respect `Retry-After` header from 429 responses. Exponential backoff starts after first 429 |

## Architecture

```text
Monolith Express → express-rate-limit
  ├── global limiter (all routes)
  ├── per-endpoint limiters (route middleware, keyed per above)
  └── store: rate-limit-redis (REDIS_URL) when Redis ready, else memory
```

`app.set('trust proxy', 1)` when `NODE_ENV=production` so the limiter sees the real client IP behind a reverse proxy (Caddy).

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