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

- `packages/modules/order/src/service.ts`: `reconcileCommittedStockEffects` now replays the replacement-reserve and original-product-release legs for substitutions represented by persisted `OrderItem.substituteOfProductId`. It reuses the exact operation keys from the original substitution path, so a journalled success replays as a no-op. A failed reserve/release returns a specific conflict instead of being hidden.
- `packages/modules/order/src/order.test.ts`: added regression coverage for both-leg replay and failed original-stock release.
- `docs/API.md`, `docs/API_CONTRACT_MATRIX.md`, and `docs/modules/order.md`: corrected same-status replay wording; it adds no new `OrderEvent`, but it does attempt idempotent stock recovery.

This is a narrow recovery improvement, not completion of issue #172. It does not add open-order SOFT/HARD reservation reconciliation, add-items recovery, a durable cross-domain outbox, or physical stock adjustment. It does not fix the separate post-checkout add-items idempotency issue #229. No schema, public endpoint, payment, or state-machine change was made.

### Verification status

The changed source and test files were reviewed through GitHub and the test assertions were authored. No local checkout, Node/pnpm environment, disposable PostgreSQL/Redis instance, test runner, typecheck, build or staging environment was available to this execution. The new tests are **not executed**. `docs/TEST_CATALOG.md` was updated for the two added direct `it` declarations (159 → 161) and the current date, following the generator's output format. The generator's `--check` mode itself was not executed; verify it with `pnpm check:docs` after checkout.

The latest PR head `daa160e17b8ea50b2fc6d70056e7098e63d3f86e` triggered GitHub Actions on 2026-11-19:
- Security run [44440834431](https://github.com/mbaliram00-wq/faltu-project/actions/runs/44440834431): all security jobs failed; the sampled secret-scan job returned an empty step list.
- CI run [44440834534](https://github.com/mbaliram00-wq/faltu-project/actions/runs/44440834534): gate, integration, Docker and required-result jobs failed with zero recorded steps.
- Mobile CI run [44440834448](https://github.com/mbaliram00-wq/faltu-project/actions/runs/44440834448): mobile typecheck and build jobs failed with zero recorded steps.

The sampled gate, integration, Docker, secret-scan and buyer-mobile job step endpoints all returned empty arrays. These runs are not passes and provide no code-level test/build evidence; they also do not demonstrate a source regression because no project step ran. Repository issue [#54](https://github.com/mbaliram00-wq/faltu-project/issues/54) remains the runner-allocation blocker.

Before merge: have Order Lifecycle and Commerce Fulfilment review the change; run the focused order unit suite, then guarded PostgreSQL/Redis integration tests, `pnpm check:api-contract`, `pnpm check:docs`, and exact-head `pnpm verify`. CI runner allocation issue #54 remains a blocker; do not treat zero-step Actions failures as passes. No production inventory or payment data was accessed or mutated.
