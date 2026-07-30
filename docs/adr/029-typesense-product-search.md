# ADR-029: Typesense for Product Search

**Status:** Accepted (implementation deferred — Stage 3)
**Date:** 2026-07-18
**Last Updated:** 2026-07-25
**Supersedes:** [ADR-017](017-typesense-search.md)
**Cross-reference:** [SEARCH_ARCHITECTURE.md](../SEARCH_ARCHITECTURE.md), [ADR-034](034-microservice-decomposition.md), [IMPLEMENTATION_STATUS.md](../IMPLEMENTATION_STATUS.md)

## Context

We need a search engine for the product/store catalog. Requirements include sub-20ms latency at p99, typo tolerance,
geo-filtering for serviceability, and minimal operational overhead. The search engine must serve buyer-facing discovery
surfaces — home screen, search results, category browse — at hyperlocal q-commerce scale.

## Decision

Adopt Typesense as the primary search engine for product and store catalog search. Typesense (Rust, single binary)
delivers sub-20ms p99 latency, built-in typo tolerance with configurable proximity, geo-filtering via GeoHash/H3
coordinates, and a single-node simplicity that avoids the operational burden of a JVM-based cluster.

- **Indexed entities:** Products (per store), Stores, MasterProduct metadata
- **Sync mechanism:** CDC via Debezium → Redpanda → indexer worker
- **Deployment:** Single primary with replica for HA; no cluster orchestration required
- **Query path:** Search Service → Typesense → ranked results → client

## Consequences

- **Gain:** Simpler operations compared to Elasticsearch — single binary, no JVM tuning, no cluster state management.
- **Gain:** Sub-20ms p99 achievable with single-node deployment, meeting Order SLA budget.
- **Lose:** Typesense lacks Kafka Streams or similar stream-processing primitives — index sync must be handled
  externally.
- **Lose:** Different search engine from log analytics (OpenSearch) — team must maintain two search stacks.

## Alternatives Considered

- **Elasticsearch:** High operational overhead (JVM heap tuning, cluster topology, shard rebalancing), BSL license
  change creates long-term risk. Overkill for catalog search scale.
- **MeiliSearch:** Smaller ecosystem, fewer client libraries, no geo-filtering at the time of evaluation.
- **Algolia:** SaaS — vendor lock-in, cost scales with search volume, no self-hosted option for data sovereignty
  requirements.
