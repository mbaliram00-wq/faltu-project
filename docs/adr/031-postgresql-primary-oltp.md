# ADR-031: PostgreSQL as Primary OLTP

**Status:** Proposed **Date:** 2026-07-18 **Last Updated:** 2026-07-18 **Cross-reference:**
[DATA_MODEL.md](../DATA_MODEL.md), [ARCHITECTURE.md](../ARCHITECTURE.md#persistence-architecture)

## Context

We need a relational database for financial ledgers (transaction records, payouts), order data (orders, order_events),
and user profiles (accounts, roles). Requirements include strong ACID guarantees, a rich extension ecosystem for
partitioning and indexing, and first-class Prisma ORM support for the TypeScript backend.

## Decision

Adopt PostgreSQL as the primary OLTP database. PostgreSQL provides battle-tested ACID compliance, a mature extension
ecosystem (pg_partman for time-based partitioning, PostGIS for geospatial queries, pgvector for ML embeddings), and
first-class Prisma ORM support.

- **Managed service:** RDS PostgreSQL or Aurora PostgreSQL
- **Extensions:** pg_partman (order table partitioning by date), PostGIS (store/zone geometry), pg_stat_statements
  (query performance monitoring)
- **ORM:** Prisma for type-safe database access from TypeScript services
- **CDC:** Debezium PostgreSQL connector for streaming changes to Redpanda

## Consequences

- **Gain:** High team familiarity — widely used across the industry, extensive documentation and community support.
- **Gain:** pg_partman simplifies time-based partitioning for order_events and transaction tables, critical for
  retention policies.
- **Lose:** Manual sharding required at extreme scale — PostgreSQL has no built-in distributed sharding; requires
  application-level sharding or middleware like Citus.

## Alternatives Considered

- **MySQL:** Weaker JSON support, less mature partitioning tooling, no pgvector equivalent for ML embeddings.
- **CockroachDB:** Higher latency due to consensus protocol, smaller ecosystem of extensions and tooling.
- **Spanner-compatible (GCP Spanner/Yugabyte):** Cloud lock-in for Spanner, higher operational complexity for
  self-hosted alternatives.
