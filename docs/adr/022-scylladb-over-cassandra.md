# ADR-022: ScyllaDB over Apache Cassandra for Time-Series Data

**Status:** Accepted **Date:** 2026-07-18 **Last Updated:** 2026-07-18 **Cross-reference:**
[`SCYLLADB_MIGRATION.md`](../archive/SCYLLADB_MIGRATION.md), [`DATA_MODEL.md`](../DATA_MODEL.md),
[`ARCHITECTURE.md`](../ARCHITECTURE.md)

## Context

WerOne needs a time-series database for three high-write workloads: rider location history (50M writes/day per city),
analytics events (5M writes/day), and dispatch assignment logs (1M writes/day). Requirements:

| Requirement              | Target                   | Why                                                  |
| ------------------------ | ------------------------ | ---------------------------------------------------- |
| Write throughput         | 1M+ writes/s per cluster | Peak hours: 10K concurrent riders pinging every 5s   |
| Latency p99              | < 10ms per write         | Location ingestion is on the real-time dispatch path |
| Scaling model            | Linear, predictable      | Adding cities must not require re-architecture       |
| Cassandra API compatible | Yes                      | Ecosystem tooling (CDC, drivers, monitoring)         |
| Operations overhead      | Minimal                  | Team of 3 SREs covers 8 monolith modules (Stage 1, see ADR-043) |
| Licensing                | Apache 2.0               | No BSL/SSPL concern                                  |

## Options Considered

### Apache Cassandra

The incumbent for time-series at scale (Apple, Netflix, Instagram). CQL is the standard query language for wide-column
stores.

| Pro                                    | Con                                               |
| -------------------------------------- | ------------------------------------------------- |
| Mature ecosystem (15+ years)           | JVM-based — heap tuning, GC pauses, OOM risks     |
| Broad driver support                   | Operations-heavy: repair, compaction, nodetool    |
| Proven at global scale                 | Read repair and anti-entropy add latency variance |
| Cassandra API is the de facto standard | Compaction strategy tuning is an art, not science |

### ScyllaDB

C++ reimplementation of Cassandra, wire-compatible with CQL.

| Pro                                                     | Con                                                    |
| ------------------------------------------------------- | ------------------------------------------------------ |
| No JVM — single C++ binary, no GC                       | Smaller ecosystem (no DataStax enterprise tools)       |
| 2-5x throughput per node vs Cassandra v4                | Shard-per-core architecture requires NUMA-aware sizing |
| Sub-5ms p99 writes at high percentiles                  | Fewer community operators than Cassandra               |
| Built-in tiered storage to S3                           | Limitation: CDC connector maturity trail Kafka Connect |
| Linear scaling without tuning                           | —                                                      |
| Seastar framework: shard-per-core, no context switching | —                                                      |

## Options Rejected

| Option                       | Rejection Rationale                                                                                                                                                                                              |
| ---------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Apache HBase**             | Requires HDFS + ZK + RegionServer + HMaster. Operational complexity too high for a 3-person SRE team. Not Cassandra API compatible — would break ecosystem tooling.                                              |
| **TimescaleDB (PostgreSQL)** | Cannot handle 50M writes/day without aggressive partitioning. Would share PostgreSQL cluster with financial data, creating resource contention. Location data (append-only, no joins) does not benefit from SQL. |

## Decision

Use **ScyllaDB** as the time-series database for all three workloads. Deploy as a 3-node cluster per city region with
RF=3.

Key decision factors:

1. **No JVM, no GC pauses.** Cassandra's stop-the-world GC at 50M writes/day is a known pain point at scale. ScyllaDB's
   Seastar framework eliminates this entirely — each core runs its own shard with no shared state.

2. **Predictable performance under load.** ScyllaDB maintains sub-5ms p99 write latency at 80% utilization. Cassandra's
   read repair and hinted handoff cause latency spikes under sustained write load. WerOne's location ingestion cannot
   tolerate jitter — rider location staleness means failed dispatch matches.

3. **Linear scaling without tuning.** Adding a ScyllaDB node doubles throughput with no rebalancing tuning. Cassandra
   requires manual compaction strategy selection, GC tuning per workload, and read repair ratio adjustment. The team of
   3 SREs cannot dedicate capacity to Cassandra operations.

4. **Wire-compatible with CQL.** All drivers, tooling, and CDC connectors built for Cassandra work with ScyllaDB without
   change. Future migration to Cassandra (if needed) requires only a connection string change.

5. **Tiered storage to S3.** ScyllaDB's built-in tiered storage automatically moves cold data to S3. This eliminates the
   need for separate backup pipelines and reduces SSD costs by ~60% for warm data.

### Where ScyllaDB Is NOT Used

| Workload               | Store      | Rationale                                         |
| ---------------------- | ---------- | ------------------------------------------------- |
| Financial transactions | PostgreSQL | ACID compliance, Prisma ORM, audit requirements   |
| Hot inventory counters | Redis      | Microsecond latency, DECR atomicity               |
| Order state            | PostgreSQL | Strong consistency, complex queries with joins    |
| Product search         | Typesense  | Full-text search, typo tolerance, facet filtering |

## Consequences

- **Gain:** Sub-5ms p99 write latency. Linear scaling with node count. No GC tuning. Tiered storage to S3 eliminates
  cold data management. Same CQL API as Cassandra — no driver changes needed. RF=3 with QUORUM reads provides strong
  durability for append-only time-series.
- **Lose:** Smaller ecosystem than Cassandra — fewer community operators, less Stack Overflow mass. DataStax enterprise
  tooling (OpsCenter, Studio) is Cassandra-only. Shard-per-core architecture requires NUMA-aware deployment (1 core = 1
  shard, memory must be local). CDC connector ecosystem is less mature than Kafka Connect Cassandra connectors.
- **Cassandra migration path:** If ScyllaDB proves insufficient at 100+ node clusters, migration to Cassandra requires
  schema export/import + a planned migration window for data transfer. Application code does not change — both speak
  CQL.
- **Key invariant:** ScyllaDB holds only append-only time-series data. No updates, no deletes. TTL-based expiry (30 days
  default). This workload pattern matches ScyllaDB's strengths and avoids its weakness (range delete performance).
