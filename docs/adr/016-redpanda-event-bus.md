# ADR-016: Redpanda over Apache Kafka for Event Bus

**Status:** Superseded by [ADR-030](030-redpanda-event-bus.md)
**Date:** 2026-07-17
**Last Updated:** 2026-07-25
**Superseded:** 2026-07-25

> **Canonical write-up:** [ADR-030: Redpanda as Event Bus](030-redpanda-event-bus.md).
> This record is retained for history. Do not implement from this file.

## Context

Event bus is the backbone of async communication. Requirements: at-least-once delivery, partition-based scaling, Kafka API compatibility, tiered storage to S3, low operations overhead.

## Decision (historical)

Use **Redpanda** (C++ Kafka-compatible event streaming platform) as the primary event bus for Stages 1-2. Migrate to Apache Kafka in Stage 3 only if Kafka Streams or the connector ecosystem becomes a hard requirement.

## Why superseded

ADR-030 expands the same decision with topic naming, schema registry stages, retention tiers, and alternatives. Prefer ADR-030 for all new work.

## Consequences (historical)

- **Gain:** No JVM dependency; Kafka API compatibility; tiered storage.
- **Lose:** No Kafka Streams; smaller connector ecosystem.
