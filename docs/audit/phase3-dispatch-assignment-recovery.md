# Phase 3 — Dispatch Assignment Atomicity and Crash Recovery

**Status:** Implemented
**Date:** 2026-11-07
**Branch:** `fix/buyer-web-web-payment-capability` (HEAD `2a22357d`, no commits/pushes)
**Predecessors:** `docs/audit/phase2-head-verification.md`, `docs/audit/phase21-ci-migration-guard.md`

## 1. Verified root cause

`assignOrder` (`packages/modules/dispatch/src/service.ts`) and `acceptOffer` both commit the `DispatchAssignment` row (unique on `orderId`) **first**, then run the order module's `PACKED → ASSIGNED` CAS through the injected `transitionOrder` seam **second**. The two writes cannot share one transaction: the CAS lives in `@faltu/modules/order`, which the dispatch package may not import (ADR-013 — domain packages must not import siblings); the monolith composition root is the only legal cross-module join. A hard crash between the two writes therefore strands an order as `PACKED` carrying a committed assignment:

- `DispatchAssignment.orderId @unique` ⇒ exactly one rider row, but the order never advanced.
- `reofferStuckOrders` selects `dispatch: { is: null }`, so the wedged order is **excluded** from re-offer — it sits forever (rider assigned, lifecycle incomplete, no new offer possible).
- `createOffers` did not check for an existing assignment, so a duplicate `PACKED` event could manufacture phantom offers for an order a rider already holds; every accept on those offers would hit the unique `orderId` and fail.

Confirmed against current code: `assignOrder` upserts `dispatchAssignment` before `deps.transitionOrder`; `acceptOffer` creates `dispatchAssignment` before `transitionOrder('ASSIGNED')`; `reofferStuckOrders` predicate is `dispatch: { is: null }`.

## 2. Architecture comparison (A / B / C)

| Option | Mechanism | Verdict |
|---|---|---|
| **A — single transaction** | Join offer-claim + assignment-create + order CAS + outbox in one Prisma tx. | Rejected. The order CAS is behind an injected seam in a sibling module; sharing a transaction client would require dispatch to import `@faltu/modules/order`'s repo internals or pass a `Prisma.TransactionClient` across the seam — both violate ADR-013 / Prisma client ownership. Not the smallest reliable change. |
| **B — durable reconciliation** | Sweep finds `status:'PACKED' ∧ dispatch:{isNot:null}` and completes the interrupted `PACKED→ASSIGNED` CAS via `transitionOrder`. Idempotent; never writes assignments/offers. | **Selected.** Smallest reliable: one new sweep, no schema change, no new state. |
| **C — new `ASSIGNMENT_PENDING` state** | Add a lifecycle edge. | Rejected. New state + machine + docs + migrations for a window that already has a deterministic healer. Overkill (ADR-002/010). |

Also evaluated and rejected: expanding `reofferStuckOrders` to accept orders with assignments. That path creates offers/assignments and could mint a second rider before proving impossibility. The `DispatchAssignment.orderId @unique` invariant makes the *assignment* single, but the *offer* side is not — so the re-offer sweep stays `dispatch:{is:null}` and the new sweep is the only healer.

## 3. Selected solution and rationale

**Option B**, plus one preventive guard:

1. `reconcileStalledAssignments(deps)` — `packages/modules/dispatch/src/service.ts`. Selects up to 25 `PACKED` orders with a non-null `dispatch`, calls `deps.transitionOrder(id, 'ASSIGNED', 'system:dispatch-reconcile')` per order. Only completes an existing, still-legal edge (state-machine CAS in the order module); never writes assignments/offers, so it cannot create a second rider. Idempotent: a second pass sees `ASSIGNED` orders and selects nothing. A concurrent winner's CAS throwing `STALE_ORDER_VERSION` is caught per-order (order stays wedged, next pass retries; one order can no longer abort the whole pass). Concurrent-winner credit: when `transitionOrder` returns `null`, re-check the row — `ASSIGNED` counts as reconciled.
2. `createOffers` now also rejects `PACKED` orders that already carry a `DispatchAssignment` (`conflict` with `details.code = 'ASSIGNMENT_EXISTS'`). Closes the duplicate-`PACKED`-event phantom-offer window.
3. Wired into the existing `startDispatchWatchdog` (30 s, redis `faltu:jobs:dispatch-watchdog-lock` NX) in `apps/backend/monolith/src/server.ts`, alongside `reofferStuckOrders`. Reuses existing telemetry: `incCounter('dispatch_assignments_reconciled_total' / 'dispatch_assignments_unreconciled_total')`, `observeDuration('dispatch_reconciliation_duration_seconds')`, `logger.info/warn`. No expensive platform.
4. Exported `reconcileStalledAssignments` + `AssignmentReconcileResult` from `packages/modules/dispatch/src/index.ts`.

## 4. Files changed

- `packages/modules/dispatch/src/service.ts` — sweep + `ASSIGNMENT_EXISTS` guard in `createOffers` (also selects `dispatch` in the order query).
- `packages/modules/dispatch/src/index.ts` — exports.
- `apps/backend/monolith/src/server.ts` — watchdog wiring + metrics.
- `packages/modules/dispatch/src/watchdog.test.ts` — 4 unit tests for the sweep.
- `apps/backend/monolith/src/dispatch-assignment-recovery.integration.test.ts` — new (14 integration tests, real PostgreSQL).
- `apps/backend/monolith/src/refund-order-outbox-worker.integration.test.ts` — quiesce helper + duplicate-delivery test + fixture-scoped counts.
- `packages/modules/payment/src/refund-reconciliation.integration.test.ts` — quiesce helper.
- `docs/TEST_CATALOG.md` — regenerated (new tests).

## 5. Database and transaction implications

- No schema change, no migration. `DispatchAssignment.orderId @unique` remains the at-most-one-assignment invariant; the sweep relies on it and never writes assignments.
- No new transaction spanning modules. The sweep calls the existing seam (`transitionOrder`), which performs its own single-row CAS + `OrderEvent` insert inside `prisma.$transaction`. A lost race surfaces as `STALE_ORDER_VERSION` and is swallowed per-order.
- Idempotency: reruns select zero rows once statuses have advanced; version increments only on a real CAS win.
- Observability of residual wedges: `stalled > reconciled` increments `dispatch_assignments_unreconciled_total` and logs a warn; next pass retries (e.g. a concurrently-cancelled order never advances and stays visible).

## 6. Fault-injection test results

New suite: 14 tests against the disposable PostgreSQL DB (real persistence, no prisma mocks), exercising all 12 requested categories:

1. Crash before assignment creation — re-offer sweep re-ranks; no rider invented.
2. Crash after assignment creation — `reconcileStalledAssignments` completes `PACKED→ASSIGNED`; exactly one assignment row.
3. Crash after transition — idempotent no-op on rerun; one assignment.
4. Concurrent rider acceptance — two `acceptOffer` calls converge on one assignment + one `ACCEPTED` offer; order `ASSIGNED`.
5. Duplicate offer acceptance — same rider re-accepting is refused `OFFER_NOT_OPEN`; one assignment.
6. Duplicate `PACKED` events — `createOffers` on an assigned order throws `ASSIGNMENT_EXISTS`; no phantom offers.
7. Duplicate outbox delivery — reopen + replay short-circuits via `advanceToRefunded`; no new `OrderEvent` rows.
8. Recovery after interrupted assignment — `reconcileStalledAssignments` advances once.
9. Recovery executed multiple times — 3 follow-up passes return `{stalled:0, reconciled:0}`.
10. Two riders, same order — `assignOrder` upsert semantics; one assignment row; order `ASSIGNED`.
11. Rider withdrawal after partial failure — loser's claim reverted to `WITHDRAWN`; `OFFER_TAKEN` surfaced.
12. Failed-CAS rollback — transition throw leaves `PACKED` + version unchanged + assignment present; sweep then heals once (version +1).

Result: **14/14 pass** (3 consecutive full-suite runs, 149/149 tests, 20 files).

## 7. Concurrency test results

- Concurrent reconciliation (2 racers, same wedge): final status `ASSIGNED`, one assignment row. Version delta 1 or 2 (see §8).
- Concurrent rider acceptance: exactly one `ACCEPTED` offer, one assignment, order `ASSIGNED`.
- Repeated runs: 3 consecutive full integration runs all green (149/149). Unit: `watchdog.test.ts` 10/10 (incl. 4 new sweep tests).

## 8. Remaining risks

- **Pre-existing order-module CAS race (verified, not fixed in Phase 3).** `updateOrderStatus` re-reads the row inside its `$transaction` (fresh read) without re-running the service-level state-machine gate. Under two concurrent callers targeting the same order (e.g. two `reconcileStalledAssignments` passes, or a sweep racing an `acceptOffer`), a loser whose service-level gate passed on a stale `PACKED` read can still match the fresh version and write a second `ASSIGNED` edge (`ASSIGNED→ASSIGNED` audit row) even though the machine forbids it. Data converges (`ASSIGNED`, one assignment via the unique key); audit gains one illegal-edge row. Production sweeps are redis-locked to a single pass, so this only surfaces under parallel callers or replicas without the shared lock. Scope decision: fixing the order module's repo-level re-validation is outside Phase 3 ("no unrelated module changes", STOP after Phase 3); tracked here as a Phase-4 candidate.
- **Teardown quiesce is a state-poll, not a hard barrier.** `drainRefundOrderOutbox` waits up to 5 s (50 × 100 ms ≈ 2.5 worker ticks) for no `PENDING/PROCESSING` rows for the fixture order; the existing idempotent P2003 retry pass remains the fallback. No arbitrary sleeps added beyond the bounded poll; app assertions unchanged.
- **Global-count fragility.** Worker tests now assert fixture-row state instead of global ack counts, because the disposable DB is shared across files. The superseded-lease test still depends on gate timing and could flake under heavy foreign-row load; not observed across 3 runs.
- Remote CI unverified (no runner access) — same as Phase 2.1.

## 9. Git status

No commit/push performed. Working tree retains all prior developer artifacts plus Phase-3 changes:

```
 M apps/backend/monolith/src/refund-order-outbox-worker.integration.test.ts
 M apps/backend/monolith/src/server.ts
 M docs/TEST_CATALOG.md
 M packages/modules/dispatch/src/index.ts
 M packages/modules/dispatch/src/service.ts
 M packages/modules/dispatch/src/watchdog.test.ts
 M packages/modules/payment/src/refund-reconciliation.integration.test.ts
?? apps/backend/monolith/src/dispatch-assignment-recovery.integration.test.ts
?? docs/audit/phase3-dispatch-assignment-recovery.md
```

(Plus pre-existing tracked/untracked artifacts from Phases 1–2.1, untouched.)

Verification gates: `pnpm verify` PASS=186 FAIL=0 WARN=26; integration 149/149 ×3; unit 3272 passed (1 skipped); lint 0 errors; typecheck 0; build 0; `check:migration-chains` 10 dirs / 0 problems; `check:monorepo` pass.

## 10. Recommended next phase

Phase 4 (not started — STOP after Phase 3 per scope):

- Harden the order module's repo-level CAS against the verified stale-gate race (re-validate `canTransition` inside `updateOrderStatus`'s transaction before the CAS, or return `null`/`STALE` when the fresh status no longer permits the edge).
- Consider a per-pass per-order retry/backoff in `reconcileStalledAssignments` for residual (concurrently-cancelled) wedges, and a gauge for `PACKED-with-assignment` count.
- Run the same fault-injection matrix against a second disposable DB in parallel to prove file-level isolation.
- Remote CI verification once runner access is restored.
- No broad mobile/dependency/cleanup work.
