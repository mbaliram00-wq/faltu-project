**Status:** Partial

# Backend reliability execution plan — Swiggy pattern adaptation

**Date:** 2026-11-19  
**Repository:** `mbaliram00-wq/faltu-project`  
**Branch:** `feat/backend-reliability-hardening-20261119`  
**Scope:** Bihar-first grocery / quick commerce and restaurant delivery only.

## Executive decision

Faltu already has a TypeScript/Express modular monolith, PostgreSQL/Prisma business records, Redis coordination/cache/realtime paths, a separate WebSocket gateway, and an optional Kafka/Redpanda mirror. Preserve this architecture. Do not create a fleet of microservices merely to resemble Swiggy's historical architecture.

Use Swiggy's public engineering write-ups as pattern evidence, not as proof of its current private topology. Faltu's existing `docs/standards/SWIGGY_BACKEND_PATTERNS.md` is the evidence register and remains the canonical research source.

## What is known, inferred and unknown

### Publicly documented Swiggy facts

- **15 Mar 2021 — serviceability:** Swiggy described hyperlocal eligibility as a composite of distance, road access, traffic, delivery capacity, ETA, promotions and ranking; not a simple radius check.
- **24 Nov 2021 — resilience:** Swiggy described bounded dependency work, latency budgets, blackouts/brownouts and circuit-breaker patterns in a distributed environment.
- **15 Feb 2021 — logistics:** Swiggy described Task, Job, Job Leg and Trip abstractions to separate logistics work from commerce orders.
- **30 Oct 2023 — event migration incident:** an overly broad feature flag during an event-topic migration interrupted unrelated consumers; regression coverage needed to span unaffected consumers.
- **10 Apr 2026 — autocomplete:** a two-stage retrieval and bounded Learning-to-Rank rescore approach for a latency-sensitive search path.
- **28 Oct 2026 — Instamart search:** model-assisted intent understanding followed by deterministic catalogue/inventory verification and guarded caching.

These are dated public disclosures for Swiggy's systems at the time of publication. They do not reveal Swiggy's current internal services, databases, queues, schemas, algorithms or production guarantees.

### Faltu source facts

- `apps/backend/monolith` is the HTTP composition root; `apps/backend/ws-gateway` is a separate realtime process.
- Domain packages are under `packages/modules/*`; the current module inventory documents 22 namespaces imported by the monolith, but importing a package does not certify all capabilities.
- PostgreSQL/Prisma owns durable commerce facts. Redis is used for specified TTL, cache, coordination, rate-limit and pub/sub behavior.
- Existing order, payment, refund, webhook, inventory, dispatch, support and settlement flows already implement several idempotency, lease, journal and authorization controls.
- The inventory module documentation explicitly says order status + OrderEvent commit before the injected inventory side effect. Those are not one cross-domain transaction. A failed post-commit stock effect needs explicit detection/recovery.
- The optional broker does not replace PostgreSQL business truth. Redis Pub/Sub is not a durable event log.
- The implementation status says current CI runs previously failed before any project steps executed. Test files or merged code do not establish successful execution.
- Production deployment, traffic capacity, SLO attainment and current-head full CI remain unverified from this GitHub-only inspection.

## Target runtime shape

```text
Buyer / Restaurant Partner / Picker & Dark Store / Rider / Support / Admin
                              |
                    Express HTTP API (:3000)
             auth + policy + validation + rate limits
                              |
                 Monolith composition root
                              |
        +---------------------+----------------------+
        |                     |                      |
     Catalog / Cart       Order lifecycle        Payment / Refund
  Serviceability checks   canonical state       PSP + money ledger
        |                     |                      |
        +---------------------+----------------------+
                              |
                  Inventory / Fulfilment
              reservation, picking, packing, stock
                              |
                    Dispatch / ETA / Rider
                 offers, assignment, location, proof
                              |
                   PostgreSQL / Prisma
             durable commerce and audit records
                              |
                 durable per-domain workers
          refund outbox / partner webhook delivery / etc.
                              |
                 Redis cache + coordination
                     |                 |
                 WS gateway       Optional broker
                 fan-out            / analytics
```

Keep Order, Inventory, Payments, Catalog/Serviceability and Dispatch as separate domain owners. Cross-domain behavior is composed by injected interfaces at the monolith boundary. Do not allow sibling domain imports.

## Ranked engineering execution

### P0 — Commerce correctness: close the order ↔ inventory recovery gap

**Observed gap:** the documented order transition transaction and its later injected inventory operation are separate commits. A process crash or stock-service failure between them can leave a terminal order with an incomplete stock effect.

Required work:
1. Enumerate every order transition that causes reserve, release, consume, promote or restock effects. Include add-item and substitution paths; do not limit the review to terminal order reconciliation.
2. Define a stable operation identity for each business effect from the owning order/line/transition version and effect kind. Existing keys and journals must be reused where they already meet the invariant.
3. Ensure the source transition and a durable intent to perform the side effect commit atomically **only if** both rows can be safely written by the existing transaction owner without violating package boundaries. Otherwise design a domain-owned recovery protocol with explicit evidence and bounded repair.
4. Make effect application replay-safe using durable StockOperation identity and request fingerprint, including concurrent worker claim, process restart and ambiguous timeout.
5. Extend reconciliation to identify missing, duplicate, mismatched and stale operations for all supported effects; keep the report read-only.
6. Add an explicitly authorized operator repair action only after preview, ownership checks, idempotency and audit history are specified. Never auto-adjust stock from an inferred discrepancy.
7. Add PostgreSQL race/integration tests and a failure injection point for crash-after-order-commit-before-stock-effect.

Acceptance:
- Every allowed order path has an exact stock-effect matrix.
- Retrying the same effect cannot change stock twice.
- Same key + different effect payload is rejected.
- Concurrent workers cannot claim/process the same effect unsafely.
- Order and stock records remain independently auditable.
- Failures are visible as actionable discrepancies, not hidden by a successful HTTP response.
- Existing restaurant/menu flows are not given grocery stock semantics.

**Owners:** Order Lifecycle + Commerce Fulfilment, with Backend/Data coordinating the seam. Schema, state-machine, and composition-root changes require explicit review.

### P0 — Checkout and payment truth

Review and prove the end-to-end order quote → checkout → payment → order confirmation path:
- Server calculates totals in integer paisa; ignore client-submitted totals.
- Revalidate store serviceability, menu/catalogue availability, stock, delivery fee, promotions and quote expiry at commit time.
- Stable request fingerprint binds idempotency key to actor, operation and resolved payload.
- Payment confirmation is based on authenticated provider evidence; ambiguous provider timeouts reconcile by durable provider identifiers.
- A late/duplicate capture cannot leave funds attached to a cancelled or otherwise non-payable order.
- Refund, COD collection and payout have distinct immutable ledger evidence and replay behavior.
- No LLM or analytics operation belongs in financial decision or transaction paths.

### P0 — Tenant and staff authorization matrix

Generate and maintain a mounted-route × role × resource matrix for buyer, partner, manager, picker, packer, rider, support and admin. Verify object ownership and store scope from database-backed identity/assignment records, not caller-provided store IDs. Fail closed on entitlement lookup failures. Include cross-store and cross-account negative integration tests.

### P1 — Event delivery and worker guarantees

Inventory every event producer, transport, consumer, worker and downstream business side effect. For each event document:
- authoritative source record and commit boundary;
- event identity, schema version and producer;
- durable or best-effort delivery guarantee;
- duplicate and out-of-order handling;
- retry budget, backoff, poison-message behavior and operator recovery;
- metrics for publish failure, consumer failure, age of oldest backlog and replay count.

Do not call Redis Pub/Sub durable. Do not claim exactly-once delivery. Add a durable inbox/DLQ only for a specific critical consumer after its owner, operational UI and replay policy are funded. Keep analytics best effort and off critical order paths. Feature flags must be scoped per consumer/topic, not global transport kill switches.

### P1 — Dispatch and fulfilment as explicit operational work

Keep commercial Order state canonical. Track pickup, drop, proof and exception work within existing dispatch/fulfilment contracts. Defer generalized Task/Job/Job Leg/Trip until multi-order batching, split legs or hub transfer is a proven requirement. Improve rider matching only against measured acceptance, pickup delay, delivery ETA, rider fairness, cancellation and cost data. Do not use a rider's last GPS fix as proof of delivery.

### P1 — Composite serviceability and honest promise

At discovery, combine only available/authoritative signals: address quality, store coverage, store open/intake status, menu/catalogue eligibility, grocery stock, road ETA and delivery capacity. At quote/checkout, revalidate critical facts. Distinguish unavailable from unknown/degraded. Never convert a failed dependency into a false “out of service area” verdict or a false promise.

### P1 — Reliability and observability

Define route-specific SLOs only after traffic baselines exist. Measure p50/p95/p99, error ratio, saturation, dependency timeouts, DB pool waits, Redis availability, WebSocket reconnects, dispatch offer acceptance, stock-effect backlog and payment/refund reconciliation age. Use bounded deadlines and concurrency. Add graceful shutdown and worker drain only where source lifecycle supports it. Alert on customer-impacting backlog, not raw log volume.

### P2 — Search intelligence

Keep PostgreSQL and the optional Typesense path as the measured baseline. First-stage retrieval must be deterministic and constrained to the buyer's serviceable store/catalogue. Only rescore a bounded top-K set when relevance data supports it. LLM query understanding can be tested behind a separate deliberate route with deterministic catalogue, variant, size, quantity and stock verification. Never put remote LLM calls on every-keystroke search.

## Immediate investigation/implementation gates

1. Source audit of all Order → Inventory injected hooks and their StockOperation identities.
2. Source audit of cart quote / checkout / order creation / payment confirmation.
3. Route × role × store/owner authorization test inventory.
4. Event producer/consumer/worker matrix, including optional Redpanda paths.
5. CI runner incident recovery and exact-commit execution of focused unit, real Postgres/Redis integration, build, lint and API contract checks.
6. Staging-like failure-injection test before any production claim.

## Explicitly out of scope

- Copying Swiggy source, private API behavior, internal service topology, proprietary algorithms, names or branding.
- Building dozens of microservices, Temporal, a new database or mandatory Kafka before measured need.
- Dine-in, table booking, travel, rides or unrelated verticals.
- Enabling real-money payouts, changing PSP live configuration, or making production infrastructure changes.
- Declaring production readiness without executed evidence.

## Execution update — 2026-11-19

### Implemented on this branch

- `packages/modules/order/src/service.ts`: picker substitution now reserves/releases the aggregate quantity across every commercial line with the source SKU; `reconcileCommittedStockEffects` replays each aggregate replacement-reserve and original-product-release leg using the original idempotency keys and surfaces failed recovery. A persisted source SKU mapped to multiple replacement SKUs fails closed during recovery.
- `packages/modules/order/src/order.test.ts`: added unit regression coverage for substitution replay, failed original-stock release, and duplicate source-product line aggregation.
- `packages/modules/inventory/src/service.ts`: expanded the read-only store reconciliation to (a) compare active grocery-order item demand with aggregate HARD stock and flag aggregate shortfalls, (b) flag expired SOFT holds and missing SOFT expiry, (c) detect finalized short-pick lines whose missing quantity is not covered by a persisted substitution, and (d) inspect persisted substitution replacement promote/reserve and original-release journals, including kind/status/hash/effect snapshots.
- `packages/modules/inventory/src/inventory.integration.test.ts`: added four disposable-PostgreSQL integration cases covering open-order reservation shortfall + expired SOFT hold + finalized short pick, missing substitution release and recovery across duplicate commercial lines, multiple independent substitutions using SOFT→HARD promotion, and corrupt substitution journal kind/status/hash validation.
- Updated `docs/API.md`, `docs/API_CONTRACT_MATRIX.md`, `docs/modules/order.md`, `docs/modules/inventory.md`, and the inventory operator runbook to describe the actual recovery and read-only reconciliation contract.

This advances issues #172 and #229 substantially, but neither is ready to close until exact-head verification and owner review pass.

- **Issue #172 — reconciliation:** The HARD-demand check is aggregate only: shared HARD stock and standalone reserve calls mean unexplained excess may be legitimate and can mask a per-order shortage. SOFT demand cannot be compared with cart contents because no durable cart-line relation exists. Finalized short-pick warnings are exception signals only; they do not release stock, edit order quantity or calculate/refund money. Reconciliation remains read-only. No automatic stock repair or physical-count inference was added.
- **Issue #229 — add-items idempotency:** The branch includes an additive PostgreSQL `OrderMutationIdempotency` + per-order lease migration, buyer+order+request-key identity, payload conflict detection, request-scoped stock operations, saga states for reserve/payment-sync/order-line append/compensation, a server-required `Idempotency-Key`, and buyer mobile/web key persistence helpers. Same key retries resume the mutation; a new key permits an intentional identical add. The feature default remains disabled pending verification and payment-provider capability review. Payment amount synchronization is ledger-only; it does not recapture a real PSP payment.
- **Additional guards added in this execution:** `transitionOrder` now checks `findPendingAddItemsMutation` and rejects fulfilment transitions with `ADD_ITEMS_RECOVERY_REQUIRED` until the original request completes or compensates. Add-items re-reads the order after acquiring its per-order lease instead of creating a saga from a stale pre-lease snapshot. If order total/status has changed before any stock effect, a conditional `PREPARED → FAILED` update terminalizes the unused intent without overwriting another worker's progress. Regression tests cover the stale-snapshot rebase and the no-stock precondition rejection. Add-items also prices customizations from active server-side add-on records, ignoring client-supplied `pricePaisa`; a regression covers a zero-priced request for a paid add-on and an inflated unknown add-on price.
- Order creation idempotency documentation now correctly identifies PostgreSQL as authoritative rather than Redis.

Remaining P1/P2 work includes per-order stock attribution (requires a durable cart/order reservation relation), actionable discrepancy ownership and resolution audit, a reviewed manual physical-count repair workflow, PSP-safe payment increase semantics, full route/role/store authorization matrix review, and event/worker reliability. Do not automate stock repair or financial corrections from inferred order intent.

### Verification status

Source, migrations, mobile/web callers and test assertions were inspected through GitHub. Tests are **not executed**: no local checkout, Node/pnpm runtime or disposable PostgreSQL/Redis environment was available. No typecheck, build, lint, API-contract check or docs generator ran. Current catalog rows report `order.test.ts` 167 tests, `inventory.integration.test.ts` 19 tests, and 5 add-items key-helper tests in each buyer client. Confirm generated freshness with `pnpm check:docs`.

The most recent recorded Actions runs before this execution were blocked before runner steps by issue [#54](https://github.com/mbaliram00-wq/faltu-project). Require a current-head green CI gate, guarded PostgreSQL integration, Mobile CI, security scans, `pnpm check:api-contract`, `pnpm check:docs`, and `pnpm verify` before merge. No production inventory or payment data was accessed or mutated.

## Addendum — order mutation concurrency hardening (2026-11-19)

A further source review found a race between post-checkout add-items intent creation and order lifecycle transitions. The service-level pending-mutation check and the mutation insert were separate reads/writes; without a common database serialization point, cancellation/fulfilment could pass its check while an add-items intent was being created, or add-items could price against an earlier order snapshot.

Implemented on `feat/backend-reliability-hardening-20261119`:

- `repository.updateOrderStatus` now takes a PostgreSQL `FOR UPDATE` lock on the Order row before reading current state, checking pending add-items mutations and appending the OrderEvent.
- It revalidates the canonical state-machine edge and caller's expected status against the locked row; stale or illegal transitions fail closed.
- `repository.createAddItemsMutation` takes the same Order row lock, then re-reads buyer, status and total before insertion. It rejects terminal/non-payable orders, changed totals, conflicting idempotency payloads and a different unfinished mutation.
- The two operations therefore serialize on one durable row: intent-first blocks the transition; transition-first causes intent creation to reject the updated order.
- Added `packages/modules/order/src/order-mutation.integration.test.ts` with two disposable-PostgreSQL cases: the concurrent add-items/cancellation race and stale-total rejection. Added the suite to `docs/TEST_CATALOG.md`; unit-test transaction mocks now expose the raw-query seam.

**Verification:** these new tests, the existing order suite and the full integration suite are authored but not executed in this environment. The branch has not been merged. Require exact-head PostgreSQL integration and `pnpm verify` after GitHub runner allocation is restored. This does not enable add-items, alter payment-provider behavior, or authorize stock repair.
