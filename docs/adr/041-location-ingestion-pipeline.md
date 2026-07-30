# ADR-041: Location Ingestion Pipeline

**Status:** Accepted **Date:** 2026-07-20 **Last Updated:** 2026-07-20
**Cross-reference:** [GEO_INDEXING.md](../GEO_INDEXING.md), [ADR-039](039-geospatial-index-strategy.md), [ADR-040](040-map-matching-strategy.md), [LOCATION_INGESTION.md](../LOCATION_INGESTION.md)

## Context

The Location Ingestion Service is the highest-write-path service in the platform. It sits on the critical path of every dispatch decision — rider position staleness directly increases assignment latency (see [Delivery Time Equation](../ARCHITECTURE.md#31-delivery-time-equation), Assignment Delay target: < 60s).

| Metric | Stage 1 (10K riders) | Stage 2 (50K) | Stage 3 (100K) |
|---|---|---|---|
| Raw GPS writes/s | 2,000 | 10,000 | 20,000 |
| Writers (concurrent riders) | 10,000 | 50,000 | 100,000 |
| Consumers of position data | 3 (Redis, Redpanda, Firestore) | 4 (+ WebSocket) | 4 |
| p99 latency budget (write path) | < 100ms | < 100ms | < 100ms |
| Rider position → dispatch-visible | < 1s | < 1s | < 1s |

Downstreams have fundamentally different latency and durability requirements:

| Downstream | Required Latency | Durability | Data Use | Can drop writes? |
|---|---|---|---|---|
| **Redis** (hot-path cache) | < 5ms | 0 (ephemeral — recoverable from next GPS write) | Nearest-rider kRing queries | Yes — rider invisible temporarily |
| **Redpanda** (event stream) | < 50ms (async produce) | At-least-once | Analytics, fraud, replay | No — event loss is data loss |
| **ScyllaDB** (history) | < 200ms (async batch) | Best-effort | 30-day GPS trail | Yes — cold path |
| **Firestore** (client sync, Stage 1) | < 200ms | At-least-once | Buyer app real-time rider map | Yes — migrating to WebSocket |
| **WebSocket** (client sync, Stage 2) | < 100ms | At-most-once | Buyer app real-time rider map | Yes — position updates are idempotent |

## Decision

Adopt a **synchronous staged pipeline** with independent degradation per downstream. Each stage writes to its target; failures in one do not cascade to others.

```
Delivery App
  │ PATCH /v1/location/ingest (rate-limited 1/5s at client + Redis sliding window)
  ▼
API Gateway (auth check, route to :3013, enforce burst: 1 immediate + 1/5s beyond)
  ▼
Location Ingestion Service
  │
  Stage 1 — Validate
  │   ├─ Bounds check: lat [-90, 90], lng [-180, 180]
  │   ├─ Speed sanity: ≤ 250 km/h else 422 + fraud flag
  │   └─ Hex jump: ≤ 5 hexes (res 12) in 5s else 422 + fraud flag
  │
  Stage 2 — H3 encode at res 12 (ADR-039)
  │
  Stage 3 — Map match (ADR-040)
  │   ├─ H3 hex unchanged → reuse last SnappedPosition (skip map matching)
  │   ├─ Valhalla (primary) → snapped lat/lng + provider='valhalla'
  │   ├─ OSRM (fallback) → snapped lat/lng + provider='osrm'
  │   └─ Both fail → raw GPS + H3 hex center + provider='fallback'
  │
  Stage 4 — Write Redis (blocking, < 5ms budget)
  │   ├─ HSET rider:{riderId}:location (Hash, overwrite)
  │   └─ ZADD hex:{city}:{h3Index} ... + EXPIRE 30 (Sorted Set, buffered 100ms)
  │
  Stage 5 — Produce Redpanda (async, fire-and-forget with retry)
  │   └─ topic: rider.location.updated (key: riderId)
  │
  Stage 6 — Write Firestore (async, Stage 1 only)
  │   └─ riders/{riderId}/location
  │
  Stage 7 — Queue for ScyllaDB batch writer (async, 100ms / 1000 events)
      └─ rider_location table TTL 30 days
```

### Stage Sequencing Rationale

Stages 4–7 are parallel fan-out, not sequential — Redis write does not block Redpanda produce. The sequencing in the diagram reflects dependency: all downstream writes consume the `SnappedPosition` output of Stage 3.

**Critical path:** Stage 1 + 2 + 3 + 4 (Redis write) = synchronous. If this exceeds 100ms p99, the rider's position is not available for dispatch. Stages 5–7 run in background goroutines and do not contribute to write latency.

### Component Contracts

**API Gateway:**
- Route: `PATCH /v1/location/ingest` → Location Ingestion at `:3013`
- Rate limit: 1 write/5s per rider, enforced via `INCR` + `EXPIRE` on key `ratelimit:{riderId}:location`
- Burst allowance: 1 write immediate (resets the 5s window), subsequent writes within 5s → 429
- Passes through: `riderId`, `lat`, `lng`, `speed`, `heading`, `accuracy`, `batteryLevel`, `timestamp`

**Location Ingestion Service:**
- Accepts HTTP, never queues — each request is processed synchronously through Stage 3 (map matching is the bottleneck at ~50ms p95)
- Redis writes use pipelining: `HSET` + `ZADD` + `EXPIRE` in a single round-trip
- Redpanda produce uses `ProduceAsync` with no `WaitForCompletion` — fire-and-forget with internal retry queue
- ScyllaDB batch writer receives from a Go channel: 100ms flush interval or 1000 events, whichever arrives first. Backpressure: if channel buffer (10,000) is full, oldest 1,000 events are dropped (accepted data loss on cold path).
- Firestore write: `SetDoc` with merge — overwrites rider location document. Retry once on failure, then log and skip.

**Redis:**
- Key `rider:{riderId}:location`: Hash, TTL none (overwritten on each update). Contains: `lat`, `lng`, `h3Index`, `speed`, `heading`, `snappedLat`, `snappedLng`, `mapMatchProvider`, `timestamp`.
- Key `hex:{city}:{h3Index}`: Sorted Set, member = `riderId`, score = `timestamp`. TTL 30s, renewed on each GPS write via `EXPIRE`. The 30s TTL ensures stale riders auto-evict from the nearest-rider index.
- No Redis Geo data type (see ADR-039).

**Redpanda:**
- Topic: `rider.location.updated` — 3 partitions per city, keyed by `riderId % 3` for ordering per rider
- Value: JSON-serialized `SnappedPosition`
- Retention: 24h on SSD, tiered to S3 for 7 days
- Consumers: Analytics Service (heatmaps, telemetry), Fraud Detection (speed/hex-jump checks), historical replay

**ScyllaDB:**
- Table: `rider_location` — partitioned by `(rider_id, bucket_ts)` where `bucket_ts = ts rounded to hour`
- 30-day TTL via `default_time_to_live = 2592000`
- `TimeWindowCompactionStrategy` with 1-hour windows — avoids read/write amplification at 2K writes/s

**Firestore (Stage 1 only):**
- Collection: `riders/{riderId}/location` — single document per rider
- Field: `coordinates: new GeoPoint(lat, lng)` — native Firestore Geopoint for client-side querying
- Migrates to WebSocket push in Stage 2 per ADR-020

### Data Model

```typescript
// From delivery app → Location Ingestion
interface GPSReading {
  riderId: string;
  latitude: number;    // WGS84, ±90°
  longitude: number;   // WGS84, ±180°
  speed: number;       // m/s, 0–100 (device GPS)
  heading: number;     // degrees true north, 0–360
  accuracy: number;    // meters horizontal, 0–65 (device GPS — logged, not persisted)
  batteryLevel: number; // 0–100 (device — logged, not persisted as of Stage 1)
  timestamp: number;   // Unix ms, client-generated
}

// Stored in Redis + Redpanda + ScyllaDB (canonical output of pipeline)
interface SnappedPosition {
  riderId: string;
  lat: number;          // snapped latitude (raw GPS if fallback)
  lng: number;          // snapped longitude (raw GPS if fallback)
  h3Index: string;      // H3 at res 12, derived from snapped position
  speed: number;        // unchanged from GPSReading
  heading: number;      // unchanged from GPSReading
  snappedLat: number | null;  // null if map matching failed (provider = 'fallback')
  snappedLng: number | null;  // null if map matching failed
  mapMatchProvider: 'valhalla' | 'osrm' | 'fallback';
  timestamp: number;    // Unix ms (same as GPSReading.timestamp)
}
```

### Degradation Isolation

Each downstream failure is independently handled — no single failure blocks ingestion:

| Downstream | Failure Mode | Behaviour | Impact on dispatch |
|---|---|---|---|
| **Redis** (write) | Connection error, timeout > 5ms | Skip Redis write. Log. Attempt next write (1/5s later). | Rider invisible to kRing for up to 5s (best case) or until Redis recovers. Dispatch may assign to a farther rider in the meantime. |
| **Valhalla** | Timeout (5 consecutive) | Switch to OSRM as described in ADR-040. | ETA accuracy degrades by ~15% during OSRM window (no elevation, simplified road graph). |
| **Redpanda** | Produce error, broker unavailable | Retry with backoff: 100ms, 500ms, 2s, 5s. Buffer up to 1000 events in memory. If buffer overflows, drop oldest (ring buffer). | None — analytics/fraud events are delayed but rider position is already in Redis. |
| **ScyllaDB** | Write timeout, connection error | Drop write. Log. Alert if > 1% of writes drop in a 5-minute window. | None — ScyllaDB is cold-path history. |
| **Firestore** | Write error, quota exceeded | Log + skip. Firestore is Stage 1 only. | Buyer app may show stale rider position for up to 5s (next Firestore write). Acceptable in Stage 1. |
| **Memory** (in-process) | Redpanda buffer overflow + ScyllaDB channel full simultaneously | Block the map-matching goroutine until at least one downstream accepts the write. If blocked > 500ms, drop the GPS reading entirely and return 500. | Rider position not written — next GPS write (5s later) will recover. |

## Consequences

| Area | Impact | Acceptability |
|---|---|---|
| **Write latency (p99)** | < 100ms synchronous (Stages 1–4). Background stages add 0ms to request latency. | Within <60s assignment budget — consumes <0.17% |
| **Data durability (hot path)** | Redis is ephemeral — restart loses current positions. Recovery: riders reconnect within 1/5s per rider, fully repopulated within 30s of Redis recovery. | Acceptable — rider position is self-healing |
| **Data durability (history)** | ScyllaDB window between batch flush and Redis write: ~100ms. If instance crashes in that window, last 100ms of positions for ~200 riders are lost. | Acceptable — 30-day history needs p99.9+ coverage, not p100 |
| **Firestore cost** | 2,000 writes/s × 2 readers (buyer map + Eagle Eye) = ~345M reads/day = ~$20K/month at Firestore pricing. | Acceptable in Stage 1. **Must migrate to WebSocket before exceeding 30K riders** per the bottleneck analysis. |
| **Operational complexity** | 7 pipeline stages, 4 downstreams, 3 failure isolation boundaries. | Justified by high-write-path criticality. Stage-by-stage health metrics in Grafana. |

## Alternatives Considered

| Alternative | Rationale for Rejection |
|---|---|
| **Write to Redpanda first, process async** | Adds ~100ms event bus latency before rider position reaches Redis. Dispatch needs position within 1s — consuming 10% of budget on bus latency alone is unacceptable. |
| **Single Kafka/Redpanda topic for all cities** | Per-city Redis and per-city Valhalla require per-city data affinity. A single topic with `city` partition key would scatter writes across partitions — acceptable for throughput but complicates consumer group management. Current design: 1 Redpanda cluster, topic per city, 3 partitions per topic. |
| **Skip map matching entirely** | Reduces Stage 3 from ~50ms to ~1ms but degrades ETA by 20–35%. Unacceptable for 10-minute delivery SLA where ETA is the primary buyer-facing promise. |
| **All containers in Docker** | Would simplify deployment but add filesystem mount latency for hot-reload. Rejected per the local-dev architecture principle in SETUP.md. |

## Related ADRs

| ADR | Relationship |
|---|---|
| [ADR-039](039-geospatial-index-strategy.md) | H3 encoding at resolution 12 — Stage 2 of pipeline |
| [ADR-040](040-map-matching-strategy.md) | Valhalla + OSRM map matching — Stage 3 of pipeline |
| [ADR-022](022-scylladb-over-cassandra.md) | ScyllaDB for GPS history — Stage 7, table schema, 30-day TTL |
| [ADR-020](020-5-layer-realtime-sync.md) | WebSocket migration target for Firestore — Stage 6 is temporary |
| [ADR-037](037-redis-session-cache.md) | Redis Sorted Sets for hex membership — Stage 4 writes |
