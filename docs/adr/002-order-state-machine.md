# ADR-002: Append-Only Order Events over Direct State Mutation

**Status:** Accepted **Date:** 2026-03-15 **Last Updated:** 2026-07-17 **Cross-reference:**
[`DECISIONS.md`](../DECISIONS.md#adr-002-append-only-order-events-over-direct-state-mutation)

## Context

Order state transitions are the most critical data in the system. Direct `UPDATE orders SET status = X` destroys the
OrderEvent audit trail. Financial settlement requires knowing exactly when each transition happened and who triggered it.

## Decision

State transitions append a new row to `order_events` (called `history` in Prisma). The `orders.status` column is updated
as a cache but the OrderEvent log is the source of truth.

## Consequences

- **Gain:** Full OrderEvent audit trail. Support can replay any order's history. Payout reconciliation has timestamps. Compliance
  is provable.
- **Lose:** Slightly more complex query pattern (join with history). Extra DB writes per transition.
- **Invariant:** Enforced by AGENTS.md auditor (check #9). Direct UPDATE on order status fails CI.
