# ADR-014: ETA Engine — Weighted Ensemble

**Status:** Accepted **Date:** 2026-07-09 **Last Updated:** 2026-07-17 **Cross-reference:**
[`DECISIONS.md`](../DECISIONS.md#adr-014-eta-engine--weighted-ensemble)

## Context

ETA calculations used `Math.random()`-based estimates during early development, providing no accuracy or consistency.
Delivery time is the single most important metric in q-commerce — inaccurate ETAs erode trust and increase churn. The
system needed a deterministic, composable ETA engine that degrades gracefully when data is unavailable.

## Decision

Replace `Math.random()`-based ETA with the **WeightedEnsemble engine** (`eta-engine.go`) using three adapter models:

| Adapter                  | Data Source                                           | Weight | Degradation                     |
| ------------------------ | ----------------------------------------------------- | ------ | ------------------------------- |
| `HistoricalModelAdapter` | Redis-backed travel times from past deliveries        | 0.5    | Falls back to city-wide average |
| `LiveModelAdapter`       | Rider velocity, queue depth, time-of-day              | 0.3    | Falls back to historical-only   |
| `FallbackAdapter`        | Deterministic formula (distance / avg_speed + buffer) | 0.2    | Always available                |

Each adapter returns a confidence score (0.0–1.0). The ensemble weights are dynamic — lower-confidence adapters
contribute less to the final estimate.

## Consequences

- **Gain:** Deterministic, composable ETA. Graceful degradation when data is missing (never returns NaN/0). Easy to add
  new adapters. Each adapter independently testable.
- **Lose:** More complex than a single formula. Requires Redis for historical data. Initial weights are hand-tuned (ML
  optimization deferred to Stage 2).
- **Invariant:** ETA must never be NaN, 0, or negative. FallbackAdapter guarantees this.
