# ADR-037: Redis as Session/Cache Layer

**Status:** Proposed **Date:** 2026-07-18 **Last Updated:** 2026-07-21 **Cross-reference:**
[ARCHITECTURE.md](../ARCHITECTURE.md#persistence-architecture), [DATA_MODEL.md](../DATA_MODEL.md)

## Context

We need a fast in-memory data store for hot-path state: inventory DECR operations at p99 < 5ms during flash sales,
session tokens for auth, H3 hex membership sets for nearest-rider queries, and rate-limit counters for the API gateway.
Requirements include sub-millisecond latency, support for rich data types (sorted sets for rate limiting, hashes for
sessions, geospatial containers), and configurable eviction policies.

## Decision

Adopt Redis for both state and cache, deployed as two separate tiers to prevent eviction pressure on session data. Redis provides proven sub-millisecond latency, a rich set of data structures
(String, Hash, Sorted Set, Geo, Stream), LFU eviction with `allkeys-lfu` for cache entries, and Redis on Flash for a
cold tier to extend effective capacity beyond DRAM.

- **Two-tier deployment:**
  - **Redis (state):** no eviction (`allkeys-noeviction`), RDB + AOF persistence. Holds sessions, rate-limit counters, inventory DECR counters, surge multipliers.
  - **Redis (cache):** LFU eviction (`allkeys-lfu`), no persistence. Holds GeoHash indexes, Cart hot data, ETACache, cached catalog, RiderScore.
- **Use cases:**
  - **Sessions (state tier):** Hash with fields for `userId`, `role`, `expiresAt`, TTL-bound
  - **Rate limiting (state tier):** Sorted Set with sliding-window algorithm per client
  - **Inventory DECR (state tier):** Pre-warmed stock counters, atomic DECR with watch for flash sale contention
  - **H3 hex membership sets (cache tier):** Redis Sorted Sets (`ZADD`/`ZREVRANGE`) for H3-based nearest-rider queries. Not Redis Geo — H3 is chosen for uniform hexagon neighbor distance (see ADR-039).
  - **Idempotency keys (state tier):** String with TTL, returns cached response on collision
  - **General cache (cache tier):** LFU eviction, per-key TTL configurable by service
- **Persistence:** RDB snapshots every 5 min (state tier), AOF every 1s (state tier). Cache tier: no persistence.
- **Deployment:** ElastiCache (Redis OSS) or self-hosted with sentinel/ cluster mode

## Consequences

- **Gain:** Sub-millisecond latency for cache hits — critical for inventory DECR, session validation, and rate-limit
  checks on the request path.
- **Gain:** Rich data type support — sorted sets for rate limiting (sliding window) and H3 hex membership, hashes for sessions, streams for lightweight pub/sub.
- **Gain:** Two-tier isolation prevents cache eviction from dropping session/rate-limit state. State tier uses
  `allkeys-noeviction` so writes fail under memory pressure rather than silently evicting session data.
- **Lose:** Two Redis instances increase infrastructure cost and operational complexity (two monitoring dashboards, two
  failover paths).
- **Lose:** Memory-bound at scale — all state must fit in DRAM; cache tier can use Redis on Flash with performance trade-offs.
- **Lose:** Single-threaded event loop is a CPU bottleneck for pipelined bulk operations or multi-key commands on large
  datasets.

## Alternatives Considered

- **memcached:** Simpler but no data structures beyond String, no persistence, no replication — unsuitable for sessions
  and rate-limiting use cases.
- **Dragonfly:** Newer, smaller ecosystem, fewer client libraries, less battle-tested in production at scale.
- **KeyDB:** Redis fork with multi-threading, but smaller community, slower release cycle, and risk of lagging behind
  Redis OSS features.
