# Serviceability Service

**Last Updated:** 2026-11-12
**Status: Partial** — runtime: `GET /config/serviceability` (config module) + GeoHash coverage index (Redis, reload endpoint) + **per-store coordinates/radius live** (`PATCH /config/stores/:storeId/geo` — overrides the city anchor for distance checks and index tiles). Buyer Home and RestaurantDetail use the outlet-aware result; cart quote/checkout revalidate the actual cart outlet. CDC/Redpanda pipeline remains target.

> Live surface: [IMPLEMENTATION_STATUS.md](./IMPLEMENTATION_STATUS.md) · [API.md](./API.md)

## Stage 7 lite (shipped)

| Piece | Behavior |
| --- | --- |
| HTTP | `GET /config/serviceability?lat=&lng=` (+ optional `citySlug`, `storeId`) JWT |
| Distance | Per-outlet Haversine to `Store.lat`/`lng` and `Store.radiusKm` when configured; city anchor is the legacy fallback |
| Hours | City `openLocal`/`closeLocal` in `timezone` (closed → not serviceable); partner intake (`isOpen` + `intakeMode`) is also checked per outlet |
| Restaurant approval | A restaurant (`cuisine` set) is not serviceable until `approvedAt` is stamped by admin. Grocery/dark stores (`cuisine=null`) do not use the restaurant approval gate. |
| Response | `{ lat, lng, scope, serviceable, best, hits[] }`; `scope=store` means outlet-scoped hits (GeoHash candidates plus persisted city-default stores without outlet coordinates), `scope=city` means legacy city-anchor-only fallback; hits carry cuisine, intake/hours, exact distance and radius |
| Client / UI | `checkServiceability` · buyer-web pin check |
| Checkout gate (Stage 8) | `POST /cart/quote` and `POST /cart/checkout` enforce hours and optional pin range (`serviceability_enforcement` flag); checkout requires a valid quoteId |
| GeoHash index | Redis HASH buckets `faltu:geo:store:{cell}` (res 7, fallback 6), coverage from city anchors plus per-store coordinates; `POST /config/serviceability/reload` (admin) rebuilds; candidate IDs narrow the DB query, then exact Haversine/intake/hours are checked; empty/unavailable index falls back to a DB scan |

### Post-order ETA is a separate contract

Pre-order `GET /config/serviceability` returns the configured city SLA when a store is eligible; it is not the live customer tracking ETA.

After an order is created, `GET /orders/:id/eta` uses the rider's last location only for ASSIGNED / PICKED_UP / IN_TRANSIT orders and only while the fix is no more than 10 minutes old. The monolith's detailed ETA provider reports `road` when Valhalla returns a route duration and `straight-line` when Valhalla is unavailable or unconfigured. Missing/stale fixes or missing drop-off coordinates fall back to a status-derived SLA estimate.

This ETA is not a calibrated probability window and does not include live traffic or kitchen/picker capacity prediction. Do not use the pre-order city SLA or a 10-minute product target as a universal delivery guarantee. See [the ETA measurement plan](audit/serviceability-eta-measurement-plan-2026-11-09.md).

**Not yet:** CDC/Redpanda pipeline. Outlet topology changes require an admin GeoHash reload; a non-empty but stale index can temporarily omit new outlets until rebuilt.

**No `storeId` → outlet discovery.** When `storeId` is omitted, the service asks the GeoHash index for candidate outlet IDs (res 7, fallback 6), narrows the geocoded-store query, verifies exact Haversine distance and partner intake, and returns sorted hits plus the nearest serviceable `best`. If the index is empty or unavailable, it falls back to scanning geocoded stores. During a mixed rollout, real `CityConfig.defaultStoreId` rows that have no outlet coordinates are also checked against their city anchor and included; geocoded outlets excluded by the candidate index are not reintroduced. If no outlet rows have coordinates, it returns city-anchor-only hits with `scope: "city"`; outlet-scoped hits use `scope: "store"`.

**Store-specific probe:** `?storeId=` fetches that Store directly, so restaurants without a `CityConfig.defaultStoreId` link can still be checked when they have per-store coordinates. The result includes that outlet hit even when it is closed, pending admin approval or outside radius; `serviceable`/`best` reflect eligibility. A restaurant row with `approvedAt = null` stays unavailable even if its intake fields are stale/defaulted to OPEN.

**Checkout authority:** cart quote and checkout pass the server-owned cart `storeId` into the same store-specific probe. A successful city/default-store check cannot authorize an order from a different restaurant. The `require_pin` flag still controls whether an exact saved/explicit pin is mandatory.

---

> Target: Redis-backed GeoHash index for O(1) resolution of which stores can serve a given Buyer location.

## Problem

Every order starts with a question: _Which stores can deliver to this Buyer's location within 10 minutes?_

Querying PostgreSQL at session start (`SELECT * FROM stores WHERE ST_DWithin(location, customer_point, radius)`) is too
slow for the hot path — it adds 50-200ms to every app open. At 300 RPS, that's 15-60 database queries per second just
for serviceability.

**Solution:** Pre-compute the store coverage map into an in-memory GeoHash index and reload only on topology changes.

## Architecture

```
Store topology change (new store, closed store, radius change)
    │
    ▼
PostgreSQL → Debezium CDC → Redpanda (topic: cdc.store.serviceability)
    │  (Debezium connector: table stores, column filter: radius)
    ▼
Serviceability Indexer (consumer group: serviceability-indexer)
    │
    ├─ Load incremental change from Redpanda topic
    ├─ Compute coverage polygon (store location + delivery radius)
    ├─ For each GeoHash tile (resolution 7, ~1.2km) intersecting polygon:
    │     └─ Add/remove storeId from tile set
    └─ Write to Redis: geo:{city}:{geohash} → [storeId, storeId, ...]
          │
          ▼
Redis (all reads served from memory, zero DB queries)
    │
    ├─ Buyer app session start → GET geo:gurgaon:ttk0z → [store_1, store_3, ...]
    ├─ Delivery Matching → GET geo:gurgaon:ttk0z → candidate stores for rider matching
    └─ Full rebuild (scheduled daily 3 AM): re-read all stores from PostgreSQL, swap atomically
```

## GeoHash Resolution Selection

| Resolution | Tile Size | Use Case | Memory per City (50K tiles) |
|---|---|---|---|
| 6 | ~4.9 km | Fallback cache (sparse areas) | ~50 MB |
| **7** | **~1.2 km** | **Default** — balances granularity vs memory | **~200 MB** |
| 8 | ~300 m | Hyperlocal, dense urban | ~800 MB |

Resolution 7 is the default. Resolution 8 may be needed for dense cities (Mumbai, Delhi) where a 1.2km tile covers 50+ stores. Resolution 6 is a fallback cache used when res 7 returns no results (rural/sparse areas).

## Redis Data Structure

```
# Store coverage: which stores serve a GeoHash tile
geo:{city}:{geohash} → Sorted Set of storeIds
    ZADD geo:gurgaon:ttk0z 1 "store_abc" 1 "store_def"

# Store details (for serviceability metadata)
store:{storeId}:serviceability → Hash
    { deliveryRadius: 3, avgPrepTime: 240, storeType: "dark_store" }
```

### City Scoping

Cities are isolated by key prefix: `geo:{citySlug}:{geohash}`. The city slug matches the H3 city slug in Location Ingestion (see [ADR-039](adr/039-geospatial-index-strategy.md)). Cross-city routing is handled at the API Gateway — a buyer in Gurgaon never queries a Delhi GeoHash key.

## API

### Endpoints

```
GET /v1/serviceability/stores?lat=28.4595&lng=77.0266
  → {
      "storeIds": ["store_abc", "store_def"],
      "coverageTiles": ["ttk0z", "ttk12"],
      "fallbackResolution": null
    }

GET /v1/serviceability/check?storeId=store_abc&lat=28.4595&lng=77.0266
  → {
      "serviceable": true,
      "distanceKm": 1.2,
      "etaMinutes": 4,
      "tile": "ttk0z"
    }

POST /v1/serviceability/reload
  → Triggers full index rebuild from PostgreSQL. Returns immediately. Indexer runs async.
  → Response: { "status": "rebuilding", "estimatedSeconds": 300 }
```

### Errors

| Status | Code | Condition |
|---|---|---|
| 422 | `OUT_OF_BOUNDS` | Lat/lng outside covered region |
| 503 | `INDEX_NOT_READY` | Index still building on first startup (unlikely — pre-seeded) |
| 503 | `REDIS_DOWN` | Redis unavailable. Fallback to PostgreSQL (see failure modes). |

## Index Freshness

### CDC Pipeline Detail

| Component | Detail |
|---|---|
| **Source** | PostgreSQL table `stores` (columns: `id`, `location`, `delivery_radius`, `status`, `updated_at`) |
| **CDC tool** | Debezium PostgreSQL connector (pgoutput plugin) |
| **Redpanda topic** | `cdc.store.serviceability` (1 partition per city, compaction policy) |
| **Message schema** | `{ op: "c"/"u"/"d", before: {...}, after: {...}, ts_ms: ... }` |
| **Consumer group** | `serviceability-indexer` (single consumer per city, auto-commit interval 5s) |
| **Indexer logic** | Upsert on `op = "c"` or `"u"`; remove on `op = "d"`. Tile membership recomputed for changed store. |

### Freshness Timeline

| Event | Action | Latency |
|---|---|---|
| New store opens | CDC → Redpanda → Indexer → Redis update | < 60s |
| Store closes | CDC → Redpanda → Indexer → Redis remove | < 60s |
| Delivery radius changes | CDC → Redpanda → Indexer → Redis update | < 60s |
| Store reopens after closure | CDC → Redpanda → Indexer → Redis add | < 60s |
| Full rebuild (scheduled) | Drop all keys for city, reload from PostgreSQL | < 5 min per city at 3 AM |
| Emergency reload | Manual via `POST /v1/serviceability/reload` | < 5 min per city |

### Index Rebuild Algorithm

```
function rebuildCity(citySlug):
  1. newKeys = []       // collect new tile entries
  2. FOR each store in SELECT * FROM stores WHERE city = citySlug AND status = 'active':
       a. coveragePolygon = ST_Buffer(store.location, store.delivery_radius)
       b. FOR each GeoHash tile at res 7 intersecting coveragePolygon:
            newKeys.append(("geo:{citySlug}:{tile}", store.id))
  3. pipeline = redis.pipeline()
  4. pipeline.unlink("geo:{citySlug}:old-hash")   // non-blocking key delete (Redis 4+)
  5. FOR each (tileKey, storeId) in newKeys:
       pipeline.zadd(tileKey, 0, storeId)
  6. pipeline.set("serviceability:{citySlug}:lastRebuilt", now())
  7. pipeline.execute()
```

**Why `UNLINK` not `DELETE`:** `DELETE geo:{citySlug}:*` with 50K+ keys would block the Redis event loop for seconds. Instead, the rebuild assigns all tiles to a new logical hash key, then `UNLINK`s the old one (O(1), non-blocking). During rebuild, readers continue to hit the old keys until the atomic swap completes.

Total time for 5,000 stores × 50 tiles/store × 1 ZADD each = ~250K ZADD commands = ~3 min at 1,400 ops/s. With Redis pipeline (non-blocking, 100 commands per pipeline) → ~10K ops/s → ~25s per city.

## Performance

| Metric | Target | Measurement |
|---|---|---|
| Query latency (p99) | < 5ms | Redis single-key GET, no computation |
| Index rebuild (5K stores) | < 5 min | ~250K ZADD commands |
| Memory per city (res 7, 50K tiles) | ~200 MB | Sorted Set overhead + keyspace |
| Memory per city (res 8, 50K tiles) | ~800 MB | 4× more tiles vs res 7 |
| Cache hit rate | > 99.9% | Only misses on topology changes (rare) |

### Memory Calculation at Scale

| City | Stores | Tiles (res 7) | Memory |
|---|---|---|---|
| Gurgaon | 300 | ~5,000 | ~20 MB |
| Delhi NCR | 3,000 | ~50,000 | ~200 MB |
| Mumbai | 5,000 | ~80,000 | ~320 MB |
| 10-city deployment | 50,000 | ~500,000 | ~2 GB |

At 10 cities and res 7, total Redis memory is ~2 GB — easily fits a `cache.r6g.large` (13.3 GB) with room for other Redis data.

## Edge Cases

### Store at GeoHash Tile Boundary

A store's delivery radius polygon may intersect multiple GeoHash tiles. The store is added to **all** intersecting tiles. This means a buyer at one tile corner may see stores whose radius barely covers that corner. Acceptable — the `/check` endpoint verifies actual distance before order placement. Over-inclusion in discovery is preferred over under-inclusion.

### Store Radius Change

Before: radius 2 km, tiles = [ttk0z, ttk12].
After: radius 3 km, tiles = [ttk0z, ttk12, ttk1a, ttk1b].

The indexer removes the store from tiles no longer covered and adds to new tiles. The store is unavailable for buyers in removed tiles for up to 60s.

### Cross-City Query

A buyer at lat/lng near the city border may fall into a GeoHash tile shared by two cities. The city is determined by the API Gateway from the buyer's registered city — `geo:{buyerCity}:{geohash}` is checked, not `geo:{storeCity}:{geohash}`. Stores from adjacent cities are not returned unless both cities share an index (explicitly configured in [MULTI_CITY_CONFIG.md](MULTI_CITY_CONFIG.md)).

### Empty Coverage (No Stores Serve This Tile)

The index returns an empty array. The buyer app shows "Currently not serviced" with an estimated expansion timeline from the operations team. The Serviceability index does not fall back to a wider resolution automatically — this is a product decision.

## Failure Modes

| Failure | Impact | Mitigation |
|---|---|---|
| Redis node failure | Serviceability returns empty for up to 30s | Redis Sentinel detects primary failure within 15s (3 × `down-after-milliseconds=5000`), promotes replica within 10s. During failover: fallback to PostgreSQL `ST_DWithin` (50–200ms per query, 10× slower but correct). CDC events buffer in Redpanda (topic retention: 7 days) — no data loss. |
| Index stale (store closed but still in index) | Buyer sees store that cannot deliver | Order validation at checkout queries real-time store status (separate Redis lookup). Stale index only affects discovery — checkout is always correct. |
| Index stale (new store not yet in index) | Store not visible to buyers | Max delay 60s. Store owner sees "Indexing in progress" status in partner dashboard. |
| CDC lag > 60s | Stale data | Alert if consumer group lag exceeds 60s. Check Debezium connector health. |
| Memory pressure (city growth) | Redis evicts serviceability keys | Split city into regions (e.g., `geo:delhi-north:`, `geo:delhi-south:`) or upgrade to larger Redis instance. Monitor eviction rate via `INFO stats`. |
| Index rebuild concurrent with CDC update | Partial data loss | Full rebuild drops all keys for a city then re-adds. CDC events arriving during rebuild are buffered in Redpanda (consumer offset lags behind). After rebuild completes, the consumer catches up, applying any missed changes. At worst, the gap between rebuild completion and consumer catch-up is ~60s. |

## Delivery Matching Integration

Delivery Matching calls Serviceability at assignment time (step 1 of the assignment algorithm). If Serviceability returns stale or empty data:

1. **Empty result (no stores):** Delivery Matching falls back to the store's delivery radius as a hardcoded coverage circle. This is less precise than the GeoHash index (may include/exclude stores incorrectly) but prevents halt.
2. **Stale result (store shown but closed):** Checkout validation catches this via real-time store status lookup. The rider is not dispatched to a closed store.
3. **Stale result (new store missing):** The buyer cannot discover this store for up to 60s. Acceptable — no orders are lost, only delayed discovery.

See [DELIVERY_MATCHING.md](DELIVERY_MATCHING.md) for the full assignment algorithm.

## Multi-City Deployment

| City | Redis Key Prefix | Tiles | Index Rebuild Schedule |
|---|---|---|---|
| Gurgaon | `geo:gurgaon:` | ~5,000 | Daily 3 AM IST |
| Delhi NCR | `geo:delhi-ncr:` | ~50,000 | Daily 3 AM IST |
| Mumbai | `geo:mumbai:` | ~80,000 | Daily 3:15 AM IST |

Cities are isolated in Redis by key prefix. Each city has its own Debezium CDC connector filtering on `stores.city = '<slug>'`. The indexer can be scaled horizontally by city — each city runs its own indexer process consuming from a separate Redpanda partition.

## References

| Doc | Content |
|---|---|
| [ADR-039](adr/039-geospatial-index-strategy.md) | GeoHash vs H3 rationale |
| [ADR-031](adr/031-postgresql-primary-oltp.md) | PostGIS for store geometry |
| [ADR-037](adr/037-redis-session-cache.md) | Redis Sorted Sets |
| [DELIVERY_MATCHING.md](DELIVERY_MATCHING.md) | Assignment algorithm consuming Serviceability data |
| [MULTI_CITY_CONFIG.md](MULTI_CITY_CONFIG.md) | Cross-city serviceability configuration |
