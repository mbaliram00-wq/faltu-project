# ADR-034: 25-Service Microservice Decomposition

**Status:** Proposed **Date:** 2026-07-18 **Last Updated:** 2026-07-18 **Cross-reference:**
[ARCHITECTURE.md](../ARCHITECTURE.md), [BACKEND_CANONICAL.md](../BACKEND_CANONICAL.md)

## Context

We need to organize approximately 25 domain services across 3 bounded contexts — Core Fulfilment (orders, inventory,
payments, dispatch), Discovery (catalog, search, recommendations, stores), and Ecosystem (identity, notifications,
support, B2B). Requirements include team autonomy per bounded context, clear ownership boundaries, and a pragmatic
extraction strategy that avoids premature distribution.

## Decision

Decompose by business capability into ~30 target services aligned to bounded contexts. Stage 1 ships as 8 monolith modules (see ADR-043) with extraction triggers. Start as a modular monolith (modules with
strict interface boundaries, in-process calls) and extract to network services only when threshold triggers are hit.

**Extraction thresholds** (any one triggers extraction):

- **Latency:** An unrelated request experiences >200ms p99 due to shared resource contention
- **Cache pressure:** Cache eviction rate exceeds 20% due to unrelated data competing for memory
- **Queue depth:** Event queue consistently exceeds 100K messages for a single subscriber
- **Team autonomy:** Two teams need to deploy on independent schedules for the same module

**Bounded contexts:**

| Context         | Services                                                                                                                 | Team            |
| --------------- | ------------------------------------------------------------------------------------------------------------------------ | --------------- |
| Core Fulfilment | Order, Payment, Inventory, StockSlot, Dispatch, Delivery Matching, Logistics, Picker Service, Payout, Settlement, Refund | Fulfilment Team |
| Discovery       | Catalog, Search, Store, Recommendations, Dynamic Pricing, Surge                                                          | Discovery Team  |
| Ecosystem       | Identity, Notification, Support, B2B Supply Chain, Partner, Supplier, Admin, Feature Flag, Experiment                    | Platform Team   |

## Consequences

- **Gain:** Team autonomy per bounded context — independent deployments, ownership, and technology choices within
  context boundaries.
- **Gain:** Threshold-based extraction prevents premature distribution — services start as modules and split only when
  measurably justified.
- **Lose:** Distributed debugging complexity — request tracing (correlation IDs), distributed logging, and eventual
  consistency reasoning required for cross-context flows.

## Alternatives Considered

- **Monolith:** Faster iteration in early stages, harder to scale team beyond 2-3 squads, deployment coupling slows all
  teams.
- **Modulith with no extraction plan:** Module boundaries degrade over time — no triggers to enforce separation, leading
  to leaky abstractions and tight coupling.
