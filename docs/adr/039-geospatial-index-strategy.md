# ADR-039: Geospatial Index Strategy — H3 + GeoHash

**Status:** Accepted **Date:** 2026-07-20 **Last Updated:** 2026-07-20
**Cross-reference:** [GEO_INDEXING.md](../GEO_INDEXING.md), [SERVICEABILITY.md](../SERVICEABILITY.md), [CONTEXT.md](../CONTEXT.md#geospatial-index-h3--geohash)

## Context

Three distinct workloads with incompatible access patterns drive the geospatial index choice:

| Workload | Read Pattern | Write Pattern | Latency Budget | Peak Throughput |
|---|---|---|---|---|
| **Nearest-rider query** | kRing neighbor enumeration + Haversine sort across candidates | 1 H3 encode per GPS write (1/5s per rider) | < 200ms p95 end-to-end (assignment SLA) | 2K writes/s, ~3 queries/s per city |
| **Serviceability lookup** | O(1) key: lat/lng → store list | Index rebuild on topology change only (~5K ZADD/h, full rebuild once daily) | < 5ms p99 | ~300 reads/s (app opens + checkout checks) |
| **ETA / routing** | Point-to-point road distance via routing engine | On-demand, cached 30s | < 100ms per call | ~300 queries/s peak |

Nearest-rider needs uniform-distance hexagon neighborhoods for unbiased proximity ranking. Serviceability needs pre-computed tile membership where writes are rare but reads must be single-key. ETA needs road-network routing — no grid system can substitute.

No single geospatial index satisfies all three without unacceptable trade-offs in cost, latency, or accuracy.

## Decision

Use **three complementary systems**, each matched to workload requirements:

| System | Workload | Resolution | Key Primitive | Storage Backend | Read Cost |
|---|---|---|---|---|---|
| **H3** (Uber hexagonal grid) | Rider position, nearest-rider kRing | 12 (~9m) for position, 9 (~170m) for dispatch | `kRing(n)` uniform neighbor enumeration | Redis Sorted Sets | O(19) ZREVRANGE calls per query (kRing=2) |
| **GeoHash** | Store serviceability coverage | 7 (~1.2km) for coverage index | Pre-computed tile membership | Redis Sorted Sets | O(1) GET |
| **PostGIS** (vector) | Source of truth for store geometry, admin queries | N/A (continuous) | `ST_DWithin`, polygon intersection | PostgreSQL | Never on hot path |

### Why H3 for nearest-rider (reject GeoHash, reject S2)

| Property | H3 | GeoHash | S2 |
|---|---|---|---|
| Neighbor distance variance | 0% (regular hexagon, 6 equidistant neighbors) | Up to 41% (4 edge + 4 corner at 1.4× distance) | 0–30% (irregular at pentagon vertices) |
| kRing result determinism | Exact: kRing(n) returns same set regardless of center orientation | Approximate: 8-direction scan may miss cells at corners | Exact but irregular count near pentagons |
| Library coverage (target languages) | JS ✓, Go ✓, Python ✓, Rust ✓ | Native (all) | C++, Go, Python (no JS SDK) |
| Community maturity | Uber, widely adopted in logistics (Deliveroo, DoorDash) | Universal (PostGIS, Redis, database-native) | Google, strong in geofencing (Snap, Uber POI) |

H3's zero-variance neighbor distance is decisive: nearest-rider ranking must be spatially unbiased. A rider at the far edge of a GeoHash rectangle is 1.4× farther than a rider at the near edge of the same rectangle, introducing systematic ranking errors at zone boundaries. At 10K riders per city, this bias would cause ~200 misrankings per hour at zone edges — unacceptable for a <60s assignment SLA.

S2's irregular pentagon vertices (12 per globe) cause unpredictable kRing count at those locations. In dense urban deployments, the probability of a dispatch query landing on a pentagon vertex in a busy area is non-trivial (~1–2% per query in a city H3 coverage area).

### Why GeoHash for serviceability (reject H3, reject S2)

| Property | GeoHash (res 7) | H3 (res 9, equivalent tile count) | S2 (level 13, equivalent area) |
|---|---|---|---|
| Tile count per city (50×50 km) | ~1,700 (res 7, 1.2km) | ~86,000 (res 9, 170m) | ~400,000 (level 13) |
| Memory at 100 bytes/tile | ~170 KB | ~8.6 MB | ~40 MB |
| Prefix-based hierarchy | Yes: `ttk0z` prefix covers all children | No: requires explicit child enumeration | No: requires `S2CellId::children()` |
| Geometry intersection complexity | Rectangle←→circle: O(n) with n = tile count | Hexagon←→circle: O(n) with 2× polygon edges | Square←→circle: O(n) with axis-aligned edges |

GeoHash at res 7 (~1.2km) maps directly to the typical delivery radius (1–3 km). The prefix property enables `geo:{city}:ttk` to match all tiles in the `ttk` macrocell — a no-cost coarse lookup before narrowing to exact tile. H3 lacks this property entirely, requiring explicit listing of 86K hexagons to span the same area.

### Why PostGIS for offline queries (not the hot path)

PostGIS vector geometry is the system of record for store locations and delivery radius polygons. It is used only for:
- Index rebuild: computing which GeoHash tiles intersect each store's `ST_Buffer(location, delivery_radius)`
- Admin queries: store topology, coverage heatmaps, zone planning
- Failure fallback: if the Redis GeoHash index is unavailable, `ST_DWithin` queries serve degraded results at 50–200ms per call

PostGIS is **never queried on the hot path** for any workload. All runtime reads hit Redis.

### Resolution Selection

| Resolution | Edge length | Use | Rationale |
|---|---|---|---|
| H3 res 12 | ~9m | Raw rider position storage | Matches GPS accuracy floor (8–10m consumer GPS). Each position occupies one hex. Higher resolution (res 13, ~3m) would exceed GPS accuracy — storing noise rather than signal. |
| H3 res 9 | ~170m | Dispatch nearest-rider query | kRing(2) at res 9 covers ~1.71 km² with 19 hexagons. At this radius, spatial constraint matches batching limit (2.0 km from DISPATCH_ENGINE.md). A typical dense hex at res 9 holds 3–8 riders at 10K riders/city. |
| GeoHash res 7 | ~1.2km | Store coverage index | Matches delivery radius range (1–3 km). A store's coverage polygon typically intersects 10–50 tiles at this resolution. Coarser resolution (res 6, ~4.9 km) would miss stores whose coverage barely reaches a buyer's location. |
| GeoHash res 6 | ~4.9km | Fallback for sparse areas | Used when res 7 returns zero results (sparse suburban/rural areas). ~50 MB/city. |

### Cross-Index Mapping

Delivery Matching must bridge both systems at assignment time (see DELIVERY_MATCHING.md §Assignment Algorithm):

```
Input: storeLat, storeLng
  Step 1 (GeoHash):    encode(storeLat, storeLng, res=7) → tile
                        GET geo:{city}:{tile} → candidate storeIds
  Step 2 (H3):         encode(storeLat, storeLng, res=9) → hex
                        kRing(hex, 2) → 19 hexagons
                        for each hex: ZREVRANGE hex:{city}:{hex} → riderIds
  Step 3 (coordinate):  for each rider: GET rider:{riderId}:location
                        Haversine sort
```

H3 hex centers and GeoHash tile centers both resolve to (lat, lng) pairs. Translation between the two systems is always O(1) — grid-to-coordinate is a library function, not a grid-to-grid conversion. Overhead: < 1ms.

## Consequences

| Area | Impact | Magnitude |
|---|---|---|
| **Dependency count** | Two geospatial libraries (H3 + GeoHash) in addition to PostGIS | +2 npm/PyPI packages; no license conflict (Apache 2.0 + MIT) |
| **Build complexity** | Cross-index mapping in Delivery Matching | ~50 lines of glue code, tested via property-based tests for edge-case consistency at zone boundaries |
| **Memory cost** | Dual index in Redis | H3 hex sets: ~12 MB/city at 10K riders. GeoHash tiles: ~200 MB/city at res 7. Total: ~212 MB/city. |
| **Freshness gap** | GeoHash stale for up to 60s after topology change | Acceptable: checkout path verifies real-time store status. Over-indexing (store visible but closed) is caught before order placement. Under-indexing (new store not visible) delays discovery by < 60s. |
| **Scaling risk** | 100K+ stores per city at GeoHash res 7 | ~2 GB/city. Mitigation: split into regions or switch to res 6 (~400 MB) + PostGIS fallback for edge-store resolution. |

## Alternatives Considered

| Alternative | Rationale for Rejection |
|---|---|
| **Unified H3 only** — H3 for both nearest-rider and serviceability | Serviceability at H3 res 9 requires ~17 GB/city (86K hexagons × 200 bytes). 85× more memory than GeoHash res 7. Not cost-effective for a lookup that changes hourly at most. |
| **Unified GeoHash only** — GeoHash for both | Nearest-rider ranking would inherit GeoHash's 41% neighbor distance variance at rectangle corners. Systematic dispatch bias at zone boundaries — unacceptable for a fairness-sensitive scoring model. |
| **S2 only** | Excellent Go library but no JS SDK for mobile apps. Mobile apps need client-side decoding for H3 hex display (buyer sees rider on map). Target languages (Go, TS, Rust, Python) all have native H3 support. S2 would require maintaining a JS FFI bridge. |
| **Typesense geopoint only** | Typesense geo is designed for filtered search results (product/store discovery), not high-write-rate position ingestion (2K writes/s) or O(1) serviceability lookup. Architecture mismatches on write throughput and query structure. |

## Related ADRs

| ADR | Relationship |
|---|---|
| [ADR-022](022-scylladb-over-cassandra.md) | ScyllaDB store of rider location history — stores snapped H3 index but does not participate in geospatial indexing |
| [ADR-029](029-typesense-product-search.md) | Typesense geopoint fields for search geo-filtering — unrelated to serviceability or nearest-rider |
| [ADR-031](031-postgresql-primary-oltp.md) | PostGIS for source-of-truth store geometry — consumed by Serviceability Indexer at index rebuild time |
| [ADR-037](037-redis-session-cache.md) | Redis Sorted Sets for H3 hex membership — NOT Redis Geo data type (see line 23) |
