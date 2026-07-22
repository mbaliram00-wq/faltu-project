# Rate Limiting Strategy

**Last Updated:** 2026-07-21

## Per-Endpoint Rate Limits

| Endpoint Group | Limit | Window | Applies To |
|---|---|---|---|
| `/v1/auth/*` | 10 req/min per IP | 1 min sliding | All clients |
| `/v1/orders` (POST) | 30 req/min per user | 1 min sliding | Buyer app |
| `/v1/catalog/*` | 200 req/min per user | 1 min sliding | Buyer app |
| `/v1/cart/*` | 100 req/min per user | 1 min sliding | Buyer app |
| `/v1/location/*` | 60 req/min per rider | 1 min sliding | Delivery app |
| `/v1/search/*` | 100 req/min per user | 1 min sliding | Buyer app |
| `/v1/admin/*` | 30 req/min per admin | 1 min sliding | Admin app |
| `/v1/support/*` | 20 req/min per agent | 1 min sliding | Support agent app |
| Webhook endpoints | 100 req/min per provider | 1 min sliding | PSPs, SMS providers |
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

```text
API Gateway (Express) → Redis token bucket (sliding window)
  ├── Per-IP: unauthenticated endpoints
  ├── Per-user: authenticated endpoints (userId from JWT)
  └── Per-device: `X-Device-Id` header (rate limiter bypass for offline-synced requests)
```

Rate limit state lives in Redis **state tier** (`allkeys-noeviction`). `X-RateLimit-Remaining` and `X-RateLimit-Reset` headers returned on every response.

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
