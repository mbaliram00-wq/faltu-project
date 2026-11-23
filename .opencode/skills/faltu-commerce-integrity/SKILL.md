---
name: faltu-commerce-integrity
description: Use for Faltu checkout, prices, inventory reservations, order states, rider dispatch, COD, online payments, refunds and settlement; enforce cross-domain integrity under failures and retries.
---

# Faltu commerce integrity

This is a checklist, not new authority. Read AGENTS.md, relevant .opencode/agents profiles, source, Prisma constraints, route wiring and tests. Preserve the existing modular monolith and explicit injected interfaces.

## Authority matrix

| Source of truth | Owner |
| --- | --- |
| Pre-order catalog/menu, serviceability and store eligibility | serviceability-marketplace-engineer |
| Grocery stock counts, reserve/release/consume, substitutions and physical returns | commerce-fulfillment-engineer |
| Canonical transitions, OrderEvent, acceptance/cancellation and commercial returns | order-lifecycle-engineer |
| Financial validation, PSP callbacks, refund execution, COD/ledger and settlement | payments-ledger-engineer |
| Rider offers, GPS freshness, assignment and routing | dispatch-routing-engineer |
| Shared API, schema and composition root | backend-data-engineer with faltu-lead approval |

Cart and returns are mixed seams: coordinate owners before changing either. Restaurant menu 86/unlist is not a grocery StockSlot; kitchen preparation is not dark-store picking.

## Change design

1. Trace request, authoritative server quote, store/tenant authorization, current stock/serviceability, persisted order and payment facts, outbox/event or side effects and buyer/read model. Distinguish what is implemented from target design.
2. All money is integer paisa and recomputed server-side. Reject client-supplied amount, payee, tax, discount or refund conclusions without validation. Validate final fee/price, availability and stock at commit.
3. Identify durable idempotency constraints, database transactions and state machine. A retry, callback or timeout must not create a second order, reservation, refund, payout or rider assignment. Reconcile uncertain results rather than marking success.
4. Authenticate inbound PSP callbacks using the current provider's signed raw bytes, validate provider event identity and replay/order handling. An accepted payment, refund or payout request is not proof of captured or settled funds. COD cash collection is a separate reconciled fact.
5. Ensure store-scoped inventory reserve/release/consume is atomic, role-authorized and safe under concurrent checkout, shortages and cancellation. Redis, catalog visibility and push events are not stock truth.
6. Use only packages/modules/order/src/state-machine.ts for order transitions and preserve OrderEvent audit. No second status graph in UI, worker, support or dispatch.

## Negative test selection

At least the applicable cases: two buyers race for last unit; duplicate key same and different payload; retry after committed DB write; mismatched quote; cross-store access; invalid/duplicate/out-of-order PSP webhook; failed payment and stock release; repeated refund/amount above captured funds; picker substitution; delivery reassignment with stale GPS; partial cross-domain failure and recovery. Require deterministic synthetic PSP events and guarded disposable database/Redis only.

## Handoff

Provide a state/money/stock trace, owners approving each seam, exact source anchors, focused test names and exit codes, unreconciled failure modes, rollback and accounting/operational reconciliation plan. Missing DB/PSP authorization is BLOCKED, never PASS.
