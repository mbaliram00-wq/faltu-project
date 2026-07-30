# Caching Strategy

**Last Updated:** 2026-07-24
**Status: Partial**

> **Stage 1 live Redis use:** rate-limit store + WS pub/sub. Multi-layer HTTP/CDN/catalog cache designs below are mostly
> **Planned**. Cross-ref: [ARCHITECTURE.md](ARCHITECTURE.md), [ADR-037](adr/037-redis-session-cache.md), [RATE_LIMITING.md](./RATE_LIMITING.md).

---

## Principles

1. **Redis is not a database.** All data in Redis must be recoverable from PostgreSQL or event replay.
2. **Cache consistency is bounded, not guaranteed.** If a cache is stale for < 2s, that's acceptable for all non-financial paths.
3. **Financial data is never cached.** Order status, payment state, payout amounts are always read from PostgreSQL.
4. **Cache is write-through or write-invalidate, never write-behind.** Writes always hit the source of truth first; cache is updated or invalidated synchronously.

## Cache Layers

| Layer | Location | Latency | TTL Range | Data |
|---|---|---|---|---|
| L1 — In-memory (service instance) | Process memory | < 1μs | 30-60s | Hot catalog, serviceability GeoHash. Cross-instance invalidation via Redis pub/sub — when a write occurs, the writing instance publishes the key to a `cache.invalidate.l1` channel; all instances subscribe and evict locally. |
| L2 — Redis (shared) | Redis cluster | < 1ms | 30s-24h | Session, rate-limit counters, ETA cache, inventory |
| L3 — CDN (edge) | Cloud CDN | < 10ms (edge hit) | 5min-24h | Product images, static assets |

## Cache Invalidation Architecture

### Invalidation Flow

All cache invalidation flows from a single source of truth: **PostgreSQL data changes**. The invalidation path is:

```
PostgreSQL change
  ├── Write-through (synchronous, same request):
  │     Route: Service → PostgreSQL → Service → Redis SET/DEL
  │     Used for: Inventory DECR, session writes
  │     Consistency: Strong (write succeeds only if both DB and cache written)
  │
  └── CDC-based (asynchronous, < 2s lag):
        Route: PostgreSQL → Debezium → Redpanda → Cache Invalidation Consumer
        Used for: Catalog updates, price changes, stock reconciliation
        Consistency: Eventual (< 2s)
```

### Invalidation Event Bus Contract

Events published to Redpanda topic `cache.invalidation` follow this schema:

```typescript
interface CacheInvalidationEvent {
  entityType: string;    // "product", "store", "price", "stock"
  entityId: string;      // "prod_123" or wildcard "store_abc:*"
  action: 'update' | 'delete' | 'reload';
  timestamp: string;     // ISO-8601
  reason: string;        // "price_change", "stock_reconciliation"
  ttl?: number;          // New TTL in seconds (optional)
}
```

Any service can consume this topic to invalidate its own caches. The event is idempotent — processing it twice is safe.

## Per-Service Cache Rules

### Catalog Service (:3001)

| Cache | Key Pattern | TTL | Invalidation |
|---|---|---|---|
| Store list | `catalog:stores` | 5min | CDC on `stores` table |
| Store products | `catalog:store:{id}:products` | 60s | CDC on `products` table, write-through on partner price update |
| Product detail | `catalog:product:{id}` | 60s | CDC on `products` table |
| Master product | `catalog:master:{id}` | 5min | Write-through on master update |

### Cart Service (:3019)

| Cache | Key Pattern | TTL | Invalidation |
|---|---|---|---|
| Active cart | `cart:{userId}` | 24h | Write-through on add/remove, write-through on checkout |
| Soft reservation | `cart:reservation:{slotId}` | 60s | Redis TTL expiry, promotion to HARD at checkout |

### Inventory Service (:3012)

| Cache | Key Pattern | TTL | Invalidation |
|---|---|---|---|
| Stock count (hot) | `inventory:stock:{storeId}:{sku}` | 30s | Write-through on DECR, CDC on reconciliation. Order creation does a second PostgreSQL check to prevent oversell on stale cache. |
| Stock count (cold) | PostgreSQL query | — | — (no cache for cold SKUs) |

### Serviceability (:3018)

| Cache | Key Pattern | TTL | Invalidation |
|---|---|---|---|
| GeoHash index | `serviceability:geohash:{hash}` | 24h | Rebuilt on store open/close events |
| Store coverage | `serviceability:store:{id}:coverage` | 24h | Rebuilt on store config change |

### Logistics (:3003)

| Cache | Key Pattern | TTL | Invalidation |
|---|---|---|---|
| ETA (origin→destination) | `logistics:eta:{from}:{to}` | 30s | Cleared on route deviation event |
| Rider location (hot) | `logistics:rider:{id}:location` | 5s | Written every 5s by Location Ingestion |

### User Service (:3014)

| Cache | Key Pattern | TTL | Invalidation |
|---|---|---|---|
| User profile | `user:{id}:profile` | 5min | Write-through on profile update |
| User address list | `user:{id}:addresses` | 5min | Write-through on address add/remove |

### Search (:3010 / Typesense)

| Aspect | Strategy | Detail |
|---|---|---|
| Query result cache | Redis (TTL 60s) | Cache frequent search queries by normalized query hash. Key: `search:query:{query_hash}`. Invalidated when catalog product changes (via CDC). |
| Embedding cache | Redis (TTL 24h) | Cache Qwen2 embedding vectors for search queries. Key: `embedding:{text_hash}`. Invalidated on model version change. |
| Autocomplete suggestions | Redis sorted set | Top-10 search terms by frequency, refreshed every 5 min. Key: `search:suggestions:{prefix}`. |
| Facet counts | No cache | Facet counts (category, brand, price range) are computed per-query. Acceptable since Typesense returns sub-20ms. |
| Cache-aside pattern | Read-through | Application checks Redis cache first (get → miss → query Typesense → set cache → return). TTL refresh on every hit. |

**Cache warming:** On new store activation, pre-populate top-100 search queries from the store's catalog. Run via a cron job triggered by store activation event.

## Catalog Cache Warming

For stores with high traffic, catalog cache is proactively warmed:

1. Analytics service identifies top-25 stores by traffic (rolling 1h window).
2. Catalog service pre-fetches products for those stores into Redis.
3. Warming runs every 5 minutes.
4. If Redis evicts a warmed entry, it's treated as a regular cache miss (not re-warmed until next cycle).

## Anti-Patterns (Forbidden)

| Pattern | Why |
|---|---|
| **Cache-aside with lazy write** | Data can be lost if the cache entry expires before the DB write propagates |
| **Caching financial data** | Stale financial data causes settlement errors |
| **Unbounded cache keys** | Every cache key must have a TTL. No permanent entries |
| **Cache-as-primary for cross-service reads** | If service A reads service B's cached data directly, the bounded context is violated |
| **Ignoring cache invalidation events** | A service that consumes a data type must subscribe to its invalidation events |

## Monitoring

| Metric | Alert Threshold | Action |
|---|---|---|
| Redis hit rate | < 80% for 5 min | Review TTLs and working set size |
| Cache invalidation lag | > 5s from CDC event to Redis delete | Investigate Debezium or consumer lag |
| Redis eviction rate | > 0 for 5 min | Increase maxmemory or reduce TTLs |
| Stale cache reads | > 1% of reads served from >2x TTL | Investigate invalidation consumer health |

## Reference

- [ARCHITECTURE.md §16.3](ARCHITECTURE.md#163-caching-strategy): Caching strategy overview
- [ADR-037](adr/037-redis-session-cache.md): Redis as session/cache layer
- [INVENTORY_SYSTEM.md](INVENTORY_SYSTEM.md): Hot-path inventory caching design
