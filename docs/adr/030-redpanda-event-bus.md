# ADR-030: Redpanda as Event Bus

**Status:** Accepted (implementation deferred — Stage 3)
**Date:** 2026-07-18
**Last Updated:** 2026-07-25
**Supersedes:** [ADR-016](016-redpanda-event-bus.md)
**Cross-reference:** [SAGA_PATTERNS.md](../SAGA_PATTERNS.md), [ARCHITECTURE.md](../ARCHITECTURE.md), [IMPLEMENTATION_STATUS.md](../IMPLEMENTATION_STATUS.md)

## Context

We need an event bus for asynchronous service-to-service communication. Requirements include Kafka API compatibility for
ecosystem reuse, low latency for real-time order state propagation, tiered storage for replayability, and minimal
operational complexity.

## Decision

Adopt Redpanda as the event bus. Redpanda is Kafka API-compatible, written in C++ (no JVM), and provides tiered storage
to S3 for long-term event retention without managing local disk capacity.

- **Topics:** Domain-scoped (e.g., `order.*`, `inventory.*`, `payment.*`, `dispatch.*`)
- **Schema registry:** Confluent-compatible schema registry at `schema-registry.faltu.internal:8081` (Stage 2). Stage 1 uses JSON with `schema_version` header on each message and consumer-side Zod validation. Stage 2 enforces Avro with BACKWARD compatibility on all production topics.
- **Retention:** Tiered storage — hot on local SSD (24h), cold on S3 (30 days)
- **Client libraries:** Kafka protocol — existing Kafka clients work without modification

## Consequences

- **Gain:** ~2x throughput vs Apache Kafka at equivalent cluster size due to C++ I/O and thread-per-core architecture.
- **Gain:** Simpler operations — no ZooKeeper dependency, no JVM GC tuning, single binary deployment.
- **Gain:** Schema registry enables contract-first event evolution with BACKWARD/TRANSITIONAL/FORWARD compatibility rules.
  Prevents producers from silently breaking consumers.
- **Lose:** Avro schema management adds overhead — every topic needs a `.avsc` file, schema version must be coordinated
  across producers and consumers, new service onboarding requires schema registration step.
- **Lose:** No Kafka Streams support — stream-processing workloads require external processors (KSQL, custom consumers,
  or Flink).

## Alternatives Considered

- **Apache Kafka:** JVM overhead, ZooKeeper dependency (or KRaft in newer versions), requires significant tuning for
  low-latency workloads.
- **Pulsar:** Complex operations (BookKeeper dependency), smaller ecosystem of tools and connectors, steeper learning
  curve for the team.
