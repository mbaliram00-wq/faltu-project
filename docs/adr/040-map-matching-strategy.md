# ADR-040: Map Matching Strategy — Valhalla + OSRM Fallback

**Status:** Accepted **Date:** 2026-07-20 **Last Updated:** 2026-07-20
**Cross-reference:** [GEO_INDEXING.md](../GEO_INDEXING.md#map-matching), [ADR-039](039-geospatial-index-strategy.md), [ADR-041](041-location-ingestion-pipeline.md)

## Context

Raw GPS coordinates from mobile devices exhibit noise up to 20m (consumer-grade GPS), building/canyon reflections, and intermittent signal loss in indoor/semi-indoor environments. Map matching — snapping raw GPS to the road network — directly affects three system properties:

| Property | Without map matching | With map matching | Delta |
|---|---|---|---|
| **ETA accuracy** | Straight-line distance × 1.3 road-correction factor | Road-network distance via Valhalla | 20–35% p50 error reduction (Indiana University routing study, 2024) |
| **Dispatch correctness** | Rider position ±20m from actual road location | Rider position on correct road segment | Eliminates wrong-side-of-road assignments (estimated 2–5% of all dispatch decisions affected at 20m noise) |
| **Buyer trust** | Rider shown inside buildings, off-road | Rider shown on road network | Qualitative — measurable via WISMO ticket rate reduction |

Requirement: snap **2,000 GPS updates/second per city** (10K riders × 1 write/5s) with p99 latency **< 100ms** on the write path. The map-matching step is on the critical synchronous path through Location Ingestion.

## Decision

Use **Valhalla** as the primary map-matching engine with **OSRM** as the hot-standby fallback, both **self-hosted per city**.

| Component | Role | Rationale |
|---|---|---|
| **Valhalla** | Primary matcher | Open source, self-hosted, OpenStreetMap road data with good India coverage. `trace_route` API supports batch GPS point matching. 4 GB RAM/instance, ~100 req/s sustained. |
| **OSRM** | Fallback | Lightweight (~1 GB RAM/instance), ~500 req/s, lower accuracy in dense urban grids (no elevation data, grid-simplified routing). Activated when Valhalla has 5 consecutive timeouts. |
| **Self-hosted per city** | Deployment model | Each city has an independent OSM extract → pre-built Valhalla routing graph. No cross-city routing. Graph build: ~2 hours initial, 15 min incremental weekly. |
| **Selective matching** | Throughput optimization | Skip map matching when rider's H3 hex is unchanged from previous position. Reuse last snapped position. Detailed below. |

### Not chosen

| Alternative | Rejection reason |
|---|---|
| **Google Roads API** | Cost-prohibitive: $5–10/1K requests × 172.8M requests/day (10K riders × 288 updates/rider/day) = **$864K–$1.7M/day**. Rate-limited (no published per-project limit for batch matching). Single-vendor lock-in. |
| **Mapbox Matching API** | Same cost structure (~$5/1K matching calls). Vendor lock-in for map tiles + matching. |
| **Raw GPS only** | Zero infrastructure cost but 20–35% ETA accuracy degradation and unacceptable buyer UX (rider shown off-road). |

### Architecture

```
GPS point → Location Ingestion
  Stage 1: Validate (bounds, speed, hex-jump)
  Stage 2: H3 encode (res 12)
  Stage 3: Check selective-matching cache
  │         ├─ H3 hex unchanged → reuse last SnappedPosition → skip to Stage 4
  │         └─ H3 hex changed   → proceed to map matching
  Stage 3a: Valhalla trace_route(lat, lng, prev_lat, prev_lng)
  │         ├─ Success     → store snapped lat/lng + mapMatchProvider='valhalla'
  │         ├─ Timeout (5) → OSRM match(lat, lng)
  │         │              ├─ Success → store + mapMatchProvider='osrm'
  │         │              └─ Timeout → raw GPS + H3 hex center + mapMatchProvider='fallback'
  │         └─ Permanent error → same as timeout, execute OSRM immediately
  Stage 4: Write to Redis + Redpanda + ScyllaDB
```

### Selective Matching Optimization

Only ~25% of GPS updates trigger a map-matching request. Riders follow predictable routes (straight roads, stop-and-go) where H3 hex (res 12, ~9m edge) does not change between 5s intervals under normal conditions:

| Rider behavior | H3 hex changes? | Map match needed? | Proportion of updates |
|---|---|---|---|
| Idle (waiting for order) | No | No — reuse last position | ~40% |
| Moving straight (speed > 0, same road segment) | No (H3 res 12 covers ~9m; at 30 km/h, rider moves ~42m/5s = 4–5 hexes) | No — reuse last snapped position, project forward along road using speed + heading | ~35% |
| Turning/changing direction | Yes | Yes | ~20% |
| GPS jump (signal loss/reacquire) | Yes (5+ hex jump) | Yes + fraud flag | ~5% |

Net effect: 2,000 raw GPS/s → ~500 map-matching requests/s at 10K riders.

**Instance counts at scale:**

| Rider Count | Raw GPS/s | Map-match req/s (25%) | Valhalla instances (100 req/s) | Total Valhalla RAM |
|---|---|---|---|---|
| 10,000 | 2,000 | 500 | 5 | 20 GB |
| 25,000 | 5,000 | 1,250 | 13 | 52 GB |
| 50,000 | 10,000 | 2,500 | 25 | 100 GB |
| 100,000 | 20,000 | 5,000 | 50 | 200 GB |

At 100K riders, Valhalla costs dominate the Location Ingestion infrastructure budget (~$20K/month at cache.r6g.xlarge pricing via spot instances). Mitigation: evaluate Mapbox at 100K+ if per-request pricing becomes cheaper than 50 self-hosted instances.

### Failover Behavior

| Condition | Action | Recovery |
|---|---|---|
| 5 consecutive Valhalla timeouts (5s each) | Switch write path to OSRM. | Health-check Valhalla `/status` endpoint every 30s. Restore on first 200 response. |
| OSRM timeout | Fall back to raw GPS + H3 hex center. Set `mapMatchProvider = 'fallback'`. | Health-check OSRM every 30s. Restore Valhalla-first on recovery. |
| OSRM returns stale graph (city where OSM data is > 4 weeks old) | Routing may use closed roads or miss new roads. No automated detection — monitor via ETA accuracy alerts. | Weekly OSM data refresh + graph rebuild. |
| Valhalla returns wrong segment (incorrect snap in dense parallel roads) | Rider shown on wrong road. Dispatch ETA may be biased by 30–60s. | No automated mitigation. Log `mapMatchProvider` + `snappedLat/Lng` + Haversine distance from raw GPS. Alert if snap distance > 50m for > 1% of requests in a city. |

### Instance Sizing

| Parameter | Valhalla | OSRM |
|---|---|---|
| RAM per instance | ~4 GB (India OSM extract: 2.5 GB + elevation: 1 GB + routing graph: 0.5 GB) | ~1 GB (compressed graph, no elevation) |
| Throughput per instance (p95) | ~100 req/s (`trace_route` with default config, 4 worker threads) | ~500 req/s (bare match endpoint, no elevation) |
| Graph build time | ~2 hours initial, ~15 min incremental weekly | ~30 min initial, ~5 min weekly |
| Cold start | 4 min (graph load from disk) | 30s |

## Consequences

| Area | Impact | Mitigation |
|---|---|---|
| **ETA accuracy** | +20–35% improvement vs raw GPS | Measurable via A/B test: serve map-matched vs raw positions to two rider cohorts for 1 week, compare p50/p95 delivery times |
| **Infrastructure cost** | 5–50 Valhalla instances per city | Selective matching reduces by 4×. OSRM fallback at 1/4 the RAM cost when Valhalla is degraded. At 100K+ riders, evaluate cloud API cost parity. |
| **OSM data quality risk** | India road data quality varies regionally (rural Assam vs Delhi NCR) | Monitor `mapMatchProvider = 'fallback'` ratio per city. If > 5% of updates fall back, the routing graph needs improvement (manual OSM edits or alternative provider for that city). |
| **Weekly graph rebuild** | 15 min of reduced Valhalla throughput per city per week | Stage rebuilds across cities (Mumbai 2 AM, Delhi 2:15 AM, etc.) to avoid simultaneous degradation. Each city's riders are unaffected if staggered — 15 min/city × 10 cities = 2.5 hours of rebuild windows. |

## Alternatives Considered

| Option | Map Quality | Throughput | Cost/req (10K riders) | Decision |
|---|---|---|---|---|
| **Valhalla** | Best (elevation, turn restrictions, traffic) | 100 req/s/instance | $0 (self-hosted) + ~$1K/month/instance | **Primary** |
| **OSRM** | Good (grid-snapping, no elevation) | 500 req/s/instance | $0 + ~$250/month/instance | **Fallback** |
| **Google Roads API** | Best (proprietary, real-time traffic) | Rate-limited | $864K+/day | **Rejected** (cost) |
| **Mapbox Matching** | Best (proprietary, real-time traffic) | No hard limit | $864K+/day | **Rejected** (cost + lock-in) |
| **Raw GPS only** | Worst (20m noise, off-road) | Unlimited | $0 | **Rejected** (ETA accuracy) |

## Related ADRs

| ADR | Relationship |
|---|---|
| [ADR-039](039-geospatial-index-strategy.md) | H3 grid for snapped position storage — map matching outputs snapped lat/lng + H3 hex |
| [ADR-041](041-location-ingestion-pipeline.md) | Pipeline orchestration — Stage 3 is the map-matching step within the 6-stage Location Ingestion pipeline |
| [ADR-022](022-scylladb-over-cassandra.md) | ScyllaDB stores `snapped_lat`, `snapped_lng`, `map_match_provider` as columns in `rider_location` |
| [ADR-031](031-postgresql-primary-oltp.md) | PostgreSQL stores snapped GPS trail for offline analytics (30-day retention) |
