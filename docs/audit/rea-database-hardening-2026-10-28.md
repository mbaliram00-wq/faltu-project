# Database REA: Faltu hardening plan

**Date:** 2026-10-28  
**Repository baseline:** `master`  
**Scope:** PostgreSQL/Prisma transactional database, Redis-assisted operations, and event projections.  
**Purpose:** Record code-backed findings and the next safe implementation sequence. This document does not claim that production infrastructure was accessed or tested.

## Architecture confirmed from the repository

- PostgreSQL + Prisma is the transactional source of truth for orders, order events/items, payments/refunds, inventory slots and inventory operation journal.
- Redis is used for selected fast state, cart, rate limits, pub/sub and cache/dispatch helpers. It must not be the only durable evidence that a stock or financial mutation committed.
- The backend is a modular monolith. Domain modules share a database package.
- Redpanda is documented as a development-profile event bus. PostgreSQL/Redis remain authoritative for transactional state.
- ScyllaDB/warehouse projection is not implemented. Flink SQL is explicitly marked unverified against a live JobManager. Temporal worker is absent.
- The database deploy wrapper has a fail-closed preflight: it checks migration ledger hygiene and required objects, then checks post-deploy parity. Its integration test uses a disposable database.

## Existing safeguards confirmed in code

| Area | Existing control | Evidence |
|---|---|---|
| Order lifecycle | Version-based compare-and-set and state machine | `packages/modules/order/src/` |
| Order creation | Durable idempotency record and unique key | `packages/modules/order/src/repository.ts`, Prisma schema |
| Inventory | Conditional stock updates and multi-line transactions | `packages/modules/inventory/src/service.ts` |
| Inventory retries | `StockOperation` journal shares the transaction with stock mutation; request hash checked on replay | `packages/modules/inventory/src/service.ts` |
| Inventory reconciliation | Read-only store reconciliation; exposes negative stock, reservation mismatch and missing operation journal evidence | Inventory service/routes |
| Payment/refund | Idempotency, webhook signature verification seam and durable refund ledger | `packages/modules/payment/src/` |
| Database deploy | Structured fail-closed probe and post-deploy schema parity | `scripts/db-deploy.mjs`, `scripts/db-deploy-lib.mjs` |
| Schema-less database regression | Integration test rejects a converged-looking migration ledger without the expected schema | `scripts/db-deploy.integration.test.ts` |

## Highest-priority implementation work

### P0 — Deployment and recovery evidence

1. Run the database deploy wrapper only against an isolated disposable PostgreSQL database in CI.
2. Verify that migrations are pending/applied as expected, and that preflight refuses missing ledger, unknown ledger entries, missing required objects and unexplained schema drift.
3. Add or maintain a documented backup/restore drill. A backup is not proven useful until a clean restore is checked.
4. Never apply the journal migration to production from this audit. Production migration requires an authorized operator, a verified backup and a reviewed deployment window.

Acceptance: CI records exact commands and outcomes; the disposable database is isolated from development/production; restore evidence records row counts and key integrity checks without exposing personal data.

### P1 — Transaction and idempotency fault injection

Run focused real-PostgreSQL integration tests for:

- Two buyers competing for the final available unit: exactly one reservation wins.
- Concurrent retries with the same inventory operation key: one stock movement and one journal row.
- Same key with a different request hash: conflict and no additional movement.
- Process/connection failure after commit, followed by retry: no duplicate stock movement.
- Duplicate, delayed and out-of-order payment webhooks: one effective confirmation/refund and a reconcilable provider ledger.
- Cancellation/refund partial failure: retry or explicit operational exception; never silently report money returned when provider refund failed.
- Store/buyer/rider cross-tenant requests: denied at the mounted route and service layer.

Acceptance: tests use a disposable PostgreSQL database, include failure injection and assert persisted state after retries. Do not substitute mocks for the concurrency proof.

### P1 — Inventory reconciliation follow-up

The dark-store audit identifies a remaining reconciliation limitation: hook detection assumes one operation per (order, status), while re-substitution can create multiple reserve operations.

Implement only after adding a regression fixture for multiple substitutions on one order. Track the expected operation keys at the hook level rather than inferring a single operation from order status. Preserve read-only reconciliation; do not auto-correct stock balances.

Acceptance:
- Multiple substitutions are not reported as false stuck operations.
- A genuinely missing operation is still surfaced.
- Reconciliation does not mutate stock.
- Unit and real-PostgreSQL integration tests cover both healthy and missing-journal cases.

### P1 — Query/index evidence

Do not add speculative indexes. Collect query plans from representative staging data for:

- Store discovery and serviceability filtering.
- Product/menu listing and catalog search.
- Buyer order history and support timelines.
- Picker queue and store-scoped inventory.
- Dispatch offers and rider assignment.
- Payment/refund reconciliation and operational alerts.

For each slow query, record the SQL shape, row counts, latency percentiles, buffer reads and `EXPLAIN (ANALYZE, BUFFERS)`. Add an index only when the plan demonstrates a useful selectivity/order benefit and measure its write/storage cost.

Acceptance: before/after plan and benchmark are attached to the change; migrations are additive and reversible where practical.

### P2 — Analytics and event infrastructure

Keep PostgreSQL authoritative. Keep event consumers idempotent and tolerate duplicates. Do not introduce ScyllaDB, a separate warehouse, Temporal or a database-per-service split until an explicit workload/operational requirement justifies it.

Before claiming Flink is operational, run the jobs against the intended JobManager and validate connector compatibility, topic schemas, event-time windows, TTL/state semantics, restart behavior and reconciliation.

## Swiggy REA boundaries

Public engineering articles and authorized observation can establish user-visible workflows and published engineering lessons; they do not establish Swiggy's full internal schema or current database topology. All comparisons must label each claim as **Fact**, **Inference** or **Unknown**. Never invent Swiggy table names, indexes, replication setup or proprietary implementation details.

## Suggested verification commands

Run in a developer environment configured for a disposable test database only:

```bash
pnpm typecheck
pnpm exec vitest run scripts/db-deploy.test.ts
pnpm test:integration
pnpm check:monorepo
```

Run the database-deploy integration suite only when `TEST_DATABASE_URL` points to a dedicated disposable-test PostgreSQL server and the repository's isolation guard passes. Never set it to a production URL.

## Explicit non-goals

- No schema reset, destructive migration or production database write.
- No speculative database/vendor adoption.
- No claims that production backup restoration, live PSP behavior, mobile runtime E2E or production migrations were verified by this documentation change.
