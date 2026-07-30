# Location Ingestion Service

**Last Updated:** 2026-07-24
**Status: Planned**

> Target / design document. Not a Stage 1 runtime contract. Live surface: [IMPLEMENTATION_STATUS.md](./IMPLEMENTATION_STATUS.md) · [API.md](./API.md).


> Real-time GPS ingestion pipeline — 2,000 writes/s per city, single source of truth for rider position.
> See [ADR-041](adr/041-location-ingestion-pipeline.md) for the architecture decision.

---

## Overview

The Location Ingestion Service (`:3013`) ingests GPS updates from the delivery app, validates, H3-encodes, map-matches to the road network, publishes the snapped position to Redis (hot path, available within 1s for dispatch), Redpanda (event stream), and ScyllaDB (30-day history). During Stage 1, it also writes to Firestore for client-side real-time sync.

```mermaid
flowchart LR
    DA[Delivery App] -->|1/5s rate-limited| GW[API Gateway]
    GW -->|PATCH /v1/location/ingest :3013| LI[Location Ingestion]
    LI -->|HSET snapped position| RD[Redis :6379<br/>rider:riderId:location]
    LI -->|ZADD hex membership| RD
    LI -->|ProduceAsync| RP[Redpanda :9092<br/>rider.location.updated]
    LI -->|async batch| SC[ScyllaDB :9042<br/>rider_location TTL 30d]
    LI -.->|Stage 1 only| FS[Firestore<br/>riders/riderId/location]
```

---

## API

| Endpoint | Method | Purpose | Client | Rate Limit |
|---|---|---|---|---|
| `/v1/location/ingest` | PATCH | Update rider GPS location | Delivery app | 1/5s per rider, burst 1 |
| `/v1/location/nearest` | GET | H3 kRing nearest-rider query | Delivery Matching, Dispatch | 60/min |
| `/v1/location/ingest/batch` | POST | Batch GPS history write | Analytics (replay) | 1/10s per rider |

> **Routing note:** The API Gateway rewrites legacy `/v1/logistics/location` → `:3013`. External clients use `/v1/location/ingest`.

### `PATCH /v1/location/ingest`

**Request body:**
```json
{
  "riderId": "rider_gur_abc123",
  "latitude": 28.4595,
  "longitude": 77.0266,
  "speed": 12.5,
  "heading": 180,
  "accuracy": 8,
  "batteryLevel": 85,
  "timestamp": 1721452800000
}
```

`riderId` includes the city prefix (`gur_` = Gurgaon). The service extracts the city slug from the prefix for key scoping.

**Response:** `204 No Content`

| Status | Code | Condition | Suggested Client Action |
|---|---|---|---|
| 204 | — | Success | None |
| 429 | `RATE_LIMITED` | More than 1 request in 5s sliding window | Retry after `Retry-After: 5` |
| 422 | `OUT_OF_BOUNDS` | Lat/lng outside [-90,90] × [-180,180] | Validate client-side before retry |
| 422 | `SPEED_ANOMALY` | Speed > 250 km/h | Discard point, flag for fraud review |
| 422 | `HEX_JUMP_ANOMALY` | > 5 H3 hexes (res 12) in 5s | Validate GPS hardware, flag for fraud review |

### `GET /v1/location/nearest`

**Query parameters:**
| Parameter | Type | Default | Description |
|---|---|---|---|
| `lat` | float | required | Store latitude |
| `lng` | float | required | Store longitude |
| `limit` | int | 5 | Max riders to return (cap: 20) |
| `k_ring` | int | 2 | H3 kRing radius (0=current hex only, max: 4) |

**Response:**
```json
{
  "riders": [
    {
      "riderId": "rider_gur_abc123",
      "lat": 28.461,
      "lng": 77.028,
      "distanceKm": 0.4,
      "heading": 180,
      "h3Index": "8b62a3bf3ffffff",
      "lastPingAge": 2
    }
  ]
}
```

**Errors:** `422 OUT_OF_BOUNDS` if lat/lng invalid. `400` if `k_ring > 4` (exceeds timeout budget).

---

## Pipeline Summary

| Stage | Action | Latency Budget | Failure Behaviour |
|---|---|---|---|
| 1 | Validate GPS reading | < 1ms | Return 4xx |
| 2 | H3 encode at res 12 | < 1ms | Cannot fail (pure math) |
| 3 | Map match (Valhalla/OSRM) | < 50ms p95 | Degrade provider, fallback to raw GPS |
| 4 | Write Redis (HSET + ZADD pipelined) | < 5ms | Skip write, log, rider invisible until next update |
| 5 | Produce Redpanda event | < 50ms p95 (async) | Retry queue up to 1000, drop oldest |
| 6 | Write Firestore (Stage 1 only) | < 200ms p95 (async) | Log + skip |
| 7 | Batch write ScyllaDB | < 200ms (async window) | Drop batch, alert if > 1% loss |
| **Total synchronous (stages 1–4)** | | **< 100ms p99** | |

Full pipeline detail: [ADR-041](adr/041-location-ingestion-pipeline.md).

---

## City Scoping

All Redis keys are scoped to a single city:

| Key Pattern | Type | Example |
|---|---|---|
| `rider:gur_rider_abc123:location` | Hash | Current snapped position |
| `hex:gurgaon:8b62a3bf3ffffff` | Sorted Set | Rider IDs in this H3 hex |

The city slug is encoded in the `riderId` at registration time (prefix: `{city}_`). The service extracts it without a database lookup — the first 4 characters of the `riderId` after `rider_` map to the city slug. In Redis key patterns, the city slug is the full city name (`gurgaon`, `delhi-ncr`, `mumbai`).

Cross-city movement requires re-registration (new riderId with new city prefix). This is by design — a rider switching cities invalidates their old hex membership (30s TTL) naturally.

---

## Handling Specific Failure Scenarios

| Scenario | Observable Symptom | Automated Response | Recovery SLA |
|---|---|---|---|
| **Single Valhalla instance crash** | 5 consecutive timeouts → OSRM activated | Circuit breaker opens for Valhalla, health-check every 30s | < 30s to OSRM, < 5 min to Valhalla restore |
| **All Valhalla instances down** (city-wide) | All map-matching falls to OSRM | Automatic — no operator action needed | Immediate |
| **Redis node failover** | 5–30s of dropped Redis writes | Sentinel promotes replica. Writes resume to new primary | < 30s (Sentinel detection + promotion) |
| **Redpanda broker down** | Produce errors | Client-side retry queue. Buffer grows until broker recovers or buffer overflows (1000 events). | Up to broker recovery time. Buffer overflow = data loss on oldest events only. |
| **ScyllaDB node down** (RF=3, 1 node lost) | Write timeouts to down node | Driver's `RetryPolicy` retries on remaining 2 nodes. Consistency: `QUORUM` = 2 nodes. | < 200ms per write. Degraded but available. |
| **Firestore quota exceeded** | Write errors (Stage 1 only) | Log + skip. Buyer app shows stale rider position. | Manual: request quota increase or migrate to WebSocket. |
| **Instance restart** | All in-memory state lost | Riders reconnect within 1/5s per rider. Redis repopulated within 30s. | < 30s for full position recovery. |
| **Deployment (rolling update)** | Brief connection drain | Graceful shutdown: finish in-flight requests (5s timeout), reject new. LB health-check fails → traffic routed to remaining instances. | 0 (no per-rider data loss — next GPS write repopulates any missed updates) |

---

## Scaling

| Riders | Raw GPS/s | Redis writes/s | Valhalla instances | ScyllaDB nodes (RF=3) | Est. infra cost/month |
|---|---|---|---|---|---|
| 10,000 | 2,000 | 220 (HSET) + 220 (ZADD) | 5 (20 GB) | 3 | ~$4,500 |
| 50,000 | 10,000 | 1,100 + 1,100 | 25 (100 GB) | 6 | ~$18,000 |
| 100,000 | 20,000 | 2,200 + 2,200 | 50 (200 GB) | 9 | ~$35,000 |

The service is horizontally scalable **per city**. Each city runs an independent deployment with isolated Redis, Valhalla cluster, and ScyllaDB ring. Cross-city routing is at the API Gateway level — the gateway determines the rider's city from the `riderId` prefix and routes to the correct city's Location Ingestion cluster.

**Instance type (suggested):** `c6g.xlarge` (4 vCPU, 8 GB RAM) for Location Ingestion app instances. At 10K riders, 2 instances in active-active behind an internal ALB handle 2,000 GPS/s with ~30% CPU headroom.

---

## Monitoring

| Metric | Alert Threshold | Why |
|---|---|---|
| `location_ingestion_latency_p99` | > 150ms for 5 min | Exceeds 100ms budget — dispatch impacted |
| `redis_write_error_rate` | > 1% for 1 min | Rider positions failing to reach Redis |
| `valhalla_timeout_rate` | > 10% for 1 min | Valhalla degraded — automatic OSRM fallback should have activated |
| `map_match_fallback_rate` | > 5% for 5 min | Too many raw GPS fallbacks — Valhalla/OSRM both underprovisioned |
| `scylladb_write_drop_rate` | > 1% for 5 min | History data loss exceeds acceptable threshold |
| `redpanda_buffer_overflow` | > 0 in 1 hour | In-memory event buffer full — events dropped |

---

## References

| Doc | Content |
|---|---|
| [ADR-041](adr/041-location-ingestion-pipeline.md) | Pipeline stages, downstream contracts, degradation isolation |
| [ADR-039](adr/039-geospatial-index-strategy.md) | H3 resolution 12 rationale |
| [ADR-040](adr/040-map-matching-strategy.md) | Valhalla + OSRM strategy, instance sizing, failover |
| [ADR-022](adr/022-scylladb-over-cassandra.md) | ScyllaDB for GPS history |
| [ADR-037](adr/037-redis-session-cache.md) | Redis Sorted Sets for hex membership |
| [GEO_INDEXING.md](GEO_INDEXING.md) | H3 indexing, kRing algorithm, Eagle Eye telemetry |
| [SERVICEABILITY.md](SERVICEABILITY.md) | Store coverage GeoHash index |
