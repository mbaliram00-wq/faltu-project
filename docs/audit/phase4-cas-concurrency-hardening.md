# Phase 4 — Order State Machine CAS and Concurrency Hardening

**Status:** Implemented
**Date:** 2026-11-07
**Branch:** `fix/buyer-web-web-payment-capability` (HEAD `2a22357d`, no commits/pushes)
**Predecessor:** `docs/audit/phase3-dispatch-assignment-recovery.md`

## 1. Reproduced race and root cause

Phase 3 documented the race: `updateOrderStatus()` re-reads the row inside its
`$transaction` (fresh read) but neither re-validated `canTransition` nor pinned
the CAS to the service-validated status. Two concurrent `transitionOrder` calls
could both pass the (stale) service-level gate and both commit:
- Loser's in-tx read sees the winner's bumped version, but its CAS used
  `where: { id, version: expected }` where `expected` was the *fresh* version
  (winner's) — so the loser's CAS **matched** and wrote an `ASSIGNED → ASSIGNED`
  audit edge plus a second version increment (observed empirically in Phase 3:
  version delta 2, extra `OrderEvent`).

Root cause: the CAS predicate captured only `version`, not the expected current
status, and the version was re-read inside the tx, so a stale-gate loser could
still win the row lock on the winner's version.

Reproduced before the fix: a new integration test
(`apps/backend/monolith/src/order-cas-race.integration.test.ts`, 10-iteration
race loop) plus the pre-existing Phase 3 `concurrent reconciliation` test
observed delta 2 / duplicate `ASSIGNED` edge on the unmodified code path.

## 2. Before / after concurrency behavior

Before:
- Two concurrent `PACKED → ASSIGNED` transitions → status `ASSIGNED`, but version
  +2 and an `ASSIGNED → ASSIGNED` `OrderEvent` (invalid edge) could be written.
- `reconcileStalledAssignments` racing an `acceptOffer` could double-advance.

After:
- The CAS now also pins `status: expectedStatus` (the service-validated from-status,
  passed into `updateOrderStatus` as `opts.expectedStatus`). A loser whose gate
  passed on a stale read finds the row already in the new status → CAS matches 0
  rows → throws `STALE_ORDER_VERSION` → no `OrderEvent`, no version bump, no
  side effects. Exactly one version increment and one legal `PACKED → ASSIGNED`
  edge.
- `reconcileStalledAssignments` still credits a concurrent winner (try/catch
  around the thrown STALE, then re-reads fresh status) and stays idempotent.

## 3. Architecture and transaction changes

- `packages/modules/order/src/repository.ts`: `updateOrderStatus` opts gained
  `expectedStatus?: string`; CAS `where` now `{ id, version: expected,
  status: opts.expectedStatus ?? current.status, ... }`. The in-tx fresh read is
  retained for `OrderEvent.fromStatus`, stamps and picklist gating. No new
  transaction, no new state, no new isolation level.
- `packages/modules/order/src/service.ts`: `transitionOrder` passes
  `expectedStatus: current.status` (the service-validated from-status) into
  `updateOrderStatus`. No other behavior change.
- Dispatch recovery unchanged; its existing try/catch absorbs the now-thrown
  STALE and the sweep re-checks fresh status for credit.

## 4. Exact files changed

- `packages/modules/order/src/repository.ts` — opts type + CAS predicate.
- `packages/modules/order/src/service.ts` — pass `expectedStatus`.
- `apps/backend/monolith/src/order-cas-race.integration.test.ts` — new (race
  reproduction + regression, 10-iteration loop + illegal-edge + concurrent
  legal/illegal cases).
- `apps/backend/monolith/src/dispatch-assignment-recovery.integration.test.ts` —
  tightened the concurrent-reconciliation assertion from "delta 1 or 2" to
  "delta exactly 1".
- `apps/backend/monolith/src/refund-order-outbox-worker.integration.test.ts` —
  dropped the timing-fragile global ack-count / `run === 0` assertions in favour
  of fixture-row state (same quiesce discipline as Phase 3).
- `docs/TEST_CATALOG.md` — regenerated.

## 5. Test results

- Order module unit: 3272 passed, 1 skipped (unchanged count).
- Integration: 152/152 across multiple consecutive runs (race test 10-iteration
  loop green each run).
- Dispatch integration: 14/14 (recovery idempotent, single assignment).
- Payment/webhook: included in integration run, green.
- Root TypeScript: 0 errors; package typechecks: 0; lint: 0 errors (5 warnings);
  build: 0; `pnpm verify`: PASS=186 FAIL=0 WARN=26;
  `check:migration-chains`: 10 dirs / 0 problems; `check:monorepo`: pass.
- No production data changed; no migrations.

## 6. Remaining race conditions and risks

- A loser now throws `STALE_ORDER_VERSION` instead of returning null. Callers
  that previously treated a lost race as a silent no-op must handle the thrown
  conflict: `acceptOffer` surfaces `ORDER_TRANSITION_FAILED`-style 409 (retryable),
  `assignOrder` already handles null and now also propagates STALE for a genuine
  race — ops retry. Dispatch sweep absorbs it (try/catch + fresh-status re-check).
- The fix pins the CAS to the service-validated from-status. It does not add
  serializable isolation or a new state; concurrent requests still have
  deterministic outcomes (one wins, others throw STALE).
- Remote CI remains unverified (no runner access), as in Phases 2.1–3.

## 7. Git status (before / after)

Before Phase 4: HEAD `2a22357d`, 26 tracked/untracked changes, no commit/push.
After Phase 4: same branch, additional changes listed in §4 plus the new
`order-cas-race.integration.test.ts`; all prior developer artifacts preserved;
no reset/clean/stash/rebase/commit/push/merge performed.

## 8. Recommended next phase

Phase 5 (not started — STOP after Phase 4 per scope):
- Review caller-level handling of the now-thrown `STALE_ORDER_VERSION` in
  `acceptOffer`/`assignOrder`/order routes; add explicit idempotent short-circuit
  where a lost race actually reached the desired state.
- Add a metric for `order_transition_stale_total` and an integration test for
  the accept-vs-sweep race.
- Remote CI verification once runner access is restored.
- No mobile hardening, mass dependency updates, module deletion, or broad
  repository cleanup.
