# ScyllaDB Migration — Time-Series Data

**Last Updated:** 2026-07-17

> Migrating time-series workloads (rider location history, analytics events) from Firestore to ScyllaDB. ScyllaDB
> provides linear scalability, high write throughput, and tunable consistency — ideal for append-only time-series data.

## Why ScyllaDB?

| Feature | Firestore | ScyllaDB | | --- | ---------|-----------|----------| | Write throughput | Limited by document
writes | 1M+ writes/s per node | | Cost at scale | Read-heavy cost model ($0.06/100k reads) | Predictable node-based
pricing | | Consistency | Eventual | Tunable (ANY → QUORUM → ALL) | | Query pattern | Document reads/writes |
Partition-range scans, time-series | | Scaling | Automatic but expensive | Linear — add nodes = add throughput | |
Self-hosted | No | Yes (Docker/K8s) |

## Migration Scope

| Data | Current Store | Target Store | Volume | Retention | | --- |
------|--------------|--------------|--------|-----------| | Rider location history (snapped) | Firestore
`riders/{riderId}/location` | ScyllaDB `rider_location` | 10M writes/day per city | 30 days | | Rider location history
(raw) | Firestore (partial) | ScyllaDB `rider_location_raw` | 50M writes/day per city | 7 days | | Analytics events
(order funnels) | PostgreSQL (slow) | ScyllaDB `analytics_events` | 5M writes/day | 90 days | | Dispatch assignment log
| PostgreSQL | ScyllaDB `assignment_log` | 1M writes/day | 30 days |

## Schema Design

### `rider_location`

```sql
CREATE TABLE rider_location (
    rider_id UUID,
    ts TIMESTAMP,  -- bucket by hour for time-series
    lat DOUBLE,
    lng DOUBLE,
    h3_index TEXT,
    speed DOUBLE,
    heading DOUBLE,
    snapped_lat DOUBLE,
    snapped_lng DOUBLE,
    map_match_provider TEXT,  -- 'valhalla' | 'osrm' | 'fallback'
    PRIMARY KEY ((rider_id, bucket_ts), ts)  -- bucket_ts is ts rounded to hour boundary
) WITH default_time_to_live = 2592000  -- 30 days
  AND compaction = { 'class': 'TimeWindowCompactionStrategy', 'compaction_window_size': 1, 'compaction_window_unit': 'HOURS' };
```

### `analytics_events`

```sql
CREATE TABLE analytics_events (
    event_type TEXT,
    bucket_hour TIMESTAMP,
    event_id UUID,
    store_id UUID,
    order_id UUID,
    payload JSONB,
    created_at TIMESTAMP,
    PRIMARY KEY ((event_type, bucket_hour), event_id)
) WITH default_time_to_live = 7776000  -- 90 days
  AND compaction = { 'class': 'TimeWindowCompactionStrategy', 'compaction_window_size': 1, 'compaction_window_unit': 'HOURS' };
```

## Migration Strategy

### Phase 1: Dual-Write (Shadow Mode)

```
Old path:  Location Ingestion → Firestore
New path:  Location Ingestion → Firestore + ScyllaDB (shadow)

- Compare read results between Firestore and ScyllaDB.
- Validate latency, consistency, and data completeness.
- No impact on production — ScyllaDB writes are async.
```

### Phase 2: Read from ScyllaDB

```
Location Ingestion → ScyllaDB (primary) + Firestore (backup)
Services read from ScyllaDB. Fallback to Firestore on ScyllaDB failure.
```

### Phase 3: Cut Over

```
Location Ingestion → ScyllaDB only
Firestore dependency removed. Firestore data retained for 30 days as backup.
```

## Performance Targets

| Metric | Current (Firestore) | Target (ScyllaDB) | | --- | --------|--------------------|--------------------| | Write
throughput per node | ~1000 writes/s | 1M+ writes/s | | Write latency p99 | ~50ms | < 5ms | | Read latency p99 (by
rider_id + time range) | ~30ms | < 10ms | | Read latency p50 (by rider_id + time range) | ~10ms | < 2ms | | Cost per GB
stored | ~$0.15/GB (Firestore) | ~$0.02/GB (ScyllaDB on SSD) |

## Node Sizing

| City Scale | Orders/Day | Riders | ScyllaDB Nodes | Storage per Node | | --- |
-----------|-----------|--------|----------------|------------------| | Gurgaon (launch) | 10,000 | 500 | 3 | 200 GB SSD
| | Delhi NCR | 100,000 | 5,000 | 6 | 500 GB SSD | | Mumbai | 200,000 | 10,000 | 9 | 1 TB SSD | | Pan-India (10 cities)
| 2M | 100,000 | 30 (3 per city) | 1 TB SSD |

## Failure Modes

| Failure | Impact | Mitigation | | --- | ---------|--------|------------| | ScyllaDB node failure | Partial time-series
unavailability | RF=3, QUORUM reads. Cluster remains available. Node rebuild from streaming. | | Write timeout | Latest
location not persisted | Write to local buffer, retry. Fallback to Firestore in Phase 1-2. | | Read timeout | Rider
history unavailable | Retry once. Fallback to Firestore (Phase 1-2) or return stale data. | | Compaction storm |
Increased read latency | TWCS prevents compaction storms. Monitor SSTable count. | | TTL expiration | Data deleted
permanently | Ensure retention matches requirements. Archive to S3 before TTL expiry if needed. |
