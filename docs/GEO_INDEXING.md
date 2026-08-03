# Geo-Indexing, GPS Ingestion & Map Matching

**Last Updated:** 2026-08-03
**Status: Partial** — H3 res-9 hex membership index (`packages/modules/dispatch/src/h3-index.ts`, `h3-js` v4) + kRing nearest-rider query live on `GET /dispatch/nearest` (k_ring 0–4, limit ≤ 20, 422 OUT_OF_BOUNDS, 400 over-budget). Coarse geohash buckets still serve wide-radius pool scans. Location Ingestion Service (:3013), Redpanda cold path, Valhalla/OSRM map match ❌.

> Target / design document. Live surface: [IMPLEMENTATION_STATUS.md](./IMPLEMENTATION_STATUS.md) · [API.md](./API.md).


> Real-time rider location is the backbone of dispatch. At scale, Firestore geo-queries are insufficient. This document
> defines the H3-based geo-indexing pipeline.

## Architecture Overview

```
Delivery App
    │
    ├─ GPS update (1/5s, rate-limited)
    │
    ▼
Location Ingestion Service (:3013)
    │
    ├─ Validate lat/lng (bounds check, speed sanity)
    ├─ Encode to H3 hex (resolution 12)
    ├─ Store in Redis Sorted Set per city hex
    ├─ Batch to Redpanda for cold path (analytics, historical replay)
    └─ Map match via Valhalla/OSRM (snap to road)
          │
          ▼
    Redis: rider:{riderId}:location (current snapped position)
    Redis: hex:{city}:{h3Index} (sorted set of rider IDs in hex)
          │
          ▼
Dispatch Service  ◄─── Buyer App (via WebSocket push / Firestore)
    │
    ├─ Nearest rider query → H3 kRing + GEORADIUS
    └─ Eagle Eye telemetry → Ops dashboard
```

## H3 Geo-Indexing

### Why H3 (Uber's Hexagonal Grid)?

| Feature | H3 | GeoHash | S2 (Google) | | --- | ---------|----|---------|-------------| | Cell shape | Hexagon
(uniform) | Rectangle | Square | | Hierarchy | 15 resolutions | 12 resolutions | 31 levels | | Neighbor query | Exact
(kRing) | Approximate | Exact | | Distortion | Minimal | High at poles | Minimal | | Library support | JS, Go, Python,
Rust | Native | C++, Go, Python |

H3's hexagon shape means all neighbors are equidistant (unlike GeoHash rectangles). This is critical for nearest-rider
queries.

### Resolution Selection

| Resolution | Hex Edge Length | Use Case | | --- | -----------|-----------------|----------| | 8 | ~460m | Store
coverage area | | 9 | ~170m | Neighborhood dispatch | | 10 | ~65m | Rider hex assignment | | 11 | ~25m | ETA calculation
| | 12 | ~9m | Snapped rider position | | 13 | ~3m | Map matching output |

**Default:** Resolution 12 for rider position storage. Resolution 9 for dispatch queries.

### Redis Data Structures

```
# Current rider position (snapped, map-matched)
rider:{riderId}:location → { lat, lng, h3Index, speed, heading, timestamp }

# All riders in a hex (for nearest-rider query)
hex:{citySlug}:{h3Index} → Sorted Set of { riderId → timestamp }
    ZADD hex:gurgaon:8b62a3b 1690000000 "rider_abc123"

# Rider's hex history (last 24h, for analytics)
rider:{riderId}:hex-history → Redis Stream (TTL: 24h)
```

## Nearest-Rider Query

### Algorithm

```
Input: storeLat, storeLng, limit (default: 5)
Output: [{ riderId, distance, eta }]

1. Encode store lat/lng to H3 at resolution 9.
2. kRing(storeHex, ringSize=3) → 37 hexagons.
3. For each hex, ZREVRANGE hex:{city}:{hex} 0 -1 → get rider IDs.
4. For each rider, GET rider:{riderId}:location → get lat/lng.
5. Filter inactive riders (last update > 30s ago).
6. Sort by Haversine distance.
7. Return top `limit` riders.
```

### kRing Size vs Performance

| kRing | Hexagons | Coverage (res 9) | Avg Riders Found | Redis ops | | --- |
-------|----------|-----------------|------------------|-----------| | 0 | 1 | ~0.09 km² | 0-1 | 1 | | 1 | 7 | ~0.63 km²
| 1-3 | 7 | | 2 | 19 | ~1.71 km² | 3-8 | 19 | | 3 | 37 | ~3.33 km² | 5-15 | 37 | | 4 | 61 | ~5.49 km² | 10-25 | 61 |

**Default: kRing=2** (19 hexagons, balances coverage vs query time).

## Map Matching

### Why Map Matching?

GPS noise from mobile devices can show riders off-road or inside buildings. Map matching snaps GPS points to the road
network, improving:

- ETA accuracy (road distance vs straight-line).
- Dispatch decisions (rider on the correct side of the road).
- Buyer trust (rider shown on road, not in a building).

### Architecture

```
Raw GPS → Filter (speed > 250 km/h? reject) → H3 encode → Map match → Store snapped position
```

- **Filter:** Reject points with speed > 250 km/h (GPS glitch), or where H3 hex jumps > 5 hexes in 5s (likely signal
  loss).
- **Map match:** Use Valhalla `trace_route` API or OSRM `match` service. Snap to nearest road segment.
- **Fallback:** If map matching fails (rider in area with no road data), use raw GPS + H3 hex center.

### Implementation Decision

| Option | Pros | Cons | Decision | | --- | --------|------|------|----------| | Valhalla | Open source, self-hosted,
good India road data | Requires ~4GB RAM per instance | **Default** — self-hosted per city | | OSRM | Fast, lightweight,
good for trace matching | Less accurate for dense urban areas | Fallback if Valhalla is down | | Google Roads API | Most
accurate | Costly, rate-limited, requires API key | Not used (cost) |

## GPS Ingestion Pipeline

### Rate Limiting

- **Per rider:** 1 write per 5 seconds. Enforced at API Gateway + Location Ingestion service.
- **Burst allowance:** 1 write immediate, then 1/5s. If rider sends more, 429 Too Many Requests.
- **Batch window:** Location Ingestion buffers updates for 100ms before batch writing to Redis. Reduces Redis write load
  by 10x at peak.

### Data Retention

| Data | Hot storage | Retention | | --- | ------|-------------|-----------| | Current position | Redis | Until next
update | | Hex membership | Redis | 30s TTL (renewed on each GPS update) | | Hex history | Redpanda + S3 | 24h hot, 7d
in S3 | | GPS trail (snapped) | PostgreSQL | 30 days (for analytics, fraud detection) | | Raw GPS (unprocessed) |
Nowhere | Discarded after ingestion |

## Eagle Eye (Ops Dashboard Telemetry)

Rider positions are visualized on the ops dashboard as:

- **Heatmap** by H3 hex (number of riders per hex). Helps Ops see coverage gaps.
- **Active riders** by city zone.
- **Stale riders** (last update > 60s ago) highlighted in red.
- **Store coverage** — Hexes where dispatch time > 5 min (no riders nearby).

## Failure Modes

| Failure | Impact | Mitigation | | --- | ---------|--------|------------| | Redis node failure | Location queries
return empty | Redis Sentinel auto-failover. Location Ingestion buffers writes locally. | | Map matching timeout | Rider
shown at raw GPS position | Fallback to H3 hex center. Log timeout for investigation. | | GPS signal loss (indoor) |
Rider position freezes | Show stale indicator on buyer app. Dispatch uses last known position + average walking speed to
estimate location. | | GPS spoofing | Fake rider positions | Speed sanity check (> 250 km/h rejected). Hex jump limit (5
hexes/5s). Flag suspicious patterns for fraud review. |
