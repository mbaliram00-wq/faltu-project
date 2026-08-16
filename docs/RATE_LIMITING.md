# Rate Limiting Strategy

**Last Updated:** 2026-08-16
**Status: Implemented** — global limiter + per-endpoint limiters live on the monolith (`apps/backend/monolith/src/server.ts`, `makeLimiter`), Redis-backed when `REDIS_URL` is ready, in-memory fallback otherwise.

> Library = `express-rate-limit` + `rate-limit-redis`. Standard rate-limit headers enabled; legacy `X-RateLimit-*` headers disabled. 429 body: `{ error: { code: 'RATE_LIMITED', message: 'Too many requests', details: { retryAfterSec } } }` with `Retry-After` header set.

## Global limiter (applies to every route)

| Scope | Limit | Window | Keying |
|---|---|---|---|
| Entire monolith | `RATE_LIMIT_MAX` (default **200**) | 1 minute | IP (`req.ip`) when no custom key |

## Per-endpoint limiters (live)

Applied as route-level middleware in `server.ts`. Limits below are for `NODE_ENV != test` (test mode scales by 1000).

| Endpoint Group | Limit | Window | Keying |
|---|---|---|---|
| Auth endpoints | 10 req/min | 1 min sliding | IP |
| `POST /orders` | 30 req/min | 1 min sliding | User (`auth.sub`) fallback IP |
| Catalog / inventory | 200 req/min | 1 min sliding | User fallback IP |
| Cart | 100 req/min | 1 min sliding | User fallback IP |
| Location ingest (`/dispatch/location`) | 60 req/min | 1 min sliding | Rider (user) fallback IP |
| Search | — | — | (Typesense not mounted; catalog limiter covers search path when added) |
| Admin (`/payouts`, `/config`, `/webhooks`, `/moderation`, …) | 30 req/min | 1 min sliding | `admin:{sub}` when role=admin, else IP |
| Support | 20 req/min | 1 min sliding | `support:{sub}` when role support/admin, else IP |
| Webhook endpoints (`/payments/webhook`) | 100 req/min | 1 min sliding | `x-webhook-provider` header, fallback `user-agent`, fallback IP |
| Public endpoints | 60 req/min | 1 min sliding | IP |
| Device (`X-Device-Id`) | 120 req/min | 1 min sliding | `x-device-id` header — 2× base for cold-start burst |

## Mobile-Specific Rate Limiting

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