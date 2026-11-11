# Phase 2 — Current-HEAD Verification & Migration Integrity

**Date:** 2026-11-07 · **Branch:** `fix/buyer-web-web-payment-capability` · **HEAD at start and end:** `2a22357d47305b00fff8a298a981aa20bd272ea9` (upstream-synced, `0/0` divergence). No commit, push, merge, rebase, reset or clean performed; no production DB touched; everything below is uncommitted working-tree state (same rule as Phase 1).

## 1. Actual git state

Verified with `git status --short --branch` / `git rev-parse`:

```
M  apps/backend/monolith/src/refund-order-outbox-worker.integration.test.ts    (Phase 1)
M  apps/backend/monolith/src/refund-reconciliation.integration.test.ts        (Phase 2, §7)
M  packages/modules/webhooks/webhooks.delivery.integration.test.ts            (Phase 1)
M  package.json                                                               (Phase 2, §5)
D  packages/db/prisma/migrations/20261107120000_payment_razorpay_order_correlation/migration.sql  (Phase 1: moved into the active chain — the untracked sibling under migrations-baseline/ carries it)
?? docs/audit/*  (incl. phase1-integration-recovery.md, this file), qa/, apps/restaurant-mobile/android/.kotlin/
?? docs/scripts/check-migration-chains.mjs + check-migration-chains.d.mts
?? scripts/check-migration-chains.test.ts
?? packages/db/prisma/migrations-baseline/20261107120000_payment_razorpay_order_correlation/
```

`docs/TEST_CATALOG.md` is **not** modified: it derives from packages/apps test files only (root `scripts/*.test.ts` are out of its scan — verified: `db-deploy.test` is also absent from it, so the new guard test follows the same precedent), and `sync-test-catalog.mjs` exits 0 with no diff.

## 2. Phase-1 diff review (2E)

**Webhook lease 75s→120s** (`webhooks.delivery.integration.test.ts`): a one-line timeout bump plus a three-line comment carrying the evidence — two observed ~750s-ms timeouts of a ~46s real lease-expiry wait when the suite ran its files in parallel against a 1-CPU database. The wait is dominated by the lease boundary itself, not by test-controlled sleeps, so wall-clock headroom is the correct knob and 120s (~74s of margin over the observed failure point) is evidence-sized. All assertions unchanged; no further increase sanctioned.

**Refund-outbox notification cleanup** (`refund-order-outbox-worker.integration.test.ts`): added `prisma.notification.deleteMany({ where: { userId } })` between order/store and user deletion, with an inline comment naming the race (the shared pending-suite monolith can materialize a durable Notification during or even after the test resolves, blocking the User FK). Scope verified: keyed to the fixture buyer only; runs after the app assertions have already executed, so it can neither mask an application failure nor remove other users' notifications. The same wipe already existed in `refund-reconciliation.integration.test.ts:92-93`, i.e. this is the established house pattern, not a Phase-1 invention.

## 3. Verification results (2A)

- `pnpm verify` on HEAD **plus** the Phase-1 working-tree state: exit 0, `PASS=186 FAIL=0 WARN=26` (`/tmp/opencode/p2-verify.log`) — build:packages, root typecheck, unit suite with coverage floor, buyer-mobile tsx, app-coverage, lint, app builds, workspace/api-contract/hook-order/docs checks.
- `pnpm check:monorepo` after wiring the new guard: exit 0 (`/tmp/opencode/p2-monorepo.log`).
- Guard unit tests: 10/10 pass (`scripts/check-migration-chains.test.ts`, tmp fixtures, no DB).
- Integration suite, full reporter:
  - Run 1 (pre-§7 fix): **133/134** — the sole failure was the teardown FK race in the reconciliation test described in §7. App assertions all passed.
  - Runs 2–4 (post-§7 fix): three consecutive full-suite runs, **134/134** each.

## 4. Migration integrity findings (2B)

- `packages/db/prisma/prisma.config.ts` sets `migrations.path = 'prisma/migrations-baseline'` — the only directory the Prisma CLI discovers, resolved relative to `packages/db`.
- Active chain: 10 migration dirs + `migration_lock.toml` (postgresql); every dir carries a non-empty `migration.sql`; timestamps strictly ascending.
- Archive chain `packages/db/prisma/migrations` (26 dirs): pre-baseline history only; the sole active∩archive overlap is the frozen `20261025150000_baseline_schema` copy — by design.
- Fresh-database behavior is covered at the DB level: `scripts/init-database.mjs` in CI, plus the fail-closed `db-deploy` wrapper's disposable-DB integration suite with probe-based invariants.
- But **no file-level placement guard existed anywhere**: `pnpm verify`, CI, and all existing checkers leave the Phase-1 failure class (a forward migration committed into the archive, silently skipped by `migrate deploy`, surfaced only at the parity wrapper) unguarded.

## 5. Migration guard (2C)

`docs/scripts/check-migration-chains.mjs` — following the `check-*.mjs` house style (no deps, exit 0/1, path-specific errors, summary tile) with a sibling `check-migration-chains.d.mts` declaration (same pattern as `scripts/db-deploy-lib.d.mts`), tests in `scripts/check-migration-chains.test.ts` (10 tmp-fixture cases), and `check:migration-chains` wired into both `check:monorepo` and `verify`. Purely file-based, zero DB I/O, catches:

1. Missing/blank `migrations.path` in `prisma.config.ts` → fail-closed.
2. Deployable (post-baseline) history outside the discovery directory → the exact Phase-1 shape, error names the directory and the fix.
3. Naming `<14-digit timestamp>_<snake_case>`, non-empty `migration.sql` per dir, `migration_lock.toml` in the active dir.
4. Duplicate timestamps per chain; the same post-baseline dir in both chains; pre-baseline dirs leaking into the active chain — the baseline copy is the only legal overlap.
5. Test coverage: canonical layout, Phase-1 failure shape (forward in archive), both-chains duplicate, missing/empty SQL, bad names, duplicate timestamps, legal baseline overlap, pre-baseline-in-active, missing config, name regex.

## 6. J1/J2 dispatch-concurrency assessment (2D)

J1/J2 from the Phase-1 audit remain **not reproducible at HEAD** (unit emitters verified; monolith request logs show correct counters), judged environmental. Mechanism-level findings from the actual code:

- **PACKED event handling** (`apps/backend/monolith/src/order-reactions.ts:203-209`): the `offerOnReady` call is try/caught inside the reaction; a thrown offer never rolls back the status write, and the order-events bus is outbox-backed with redelivery — no lost or duplicated PACKED handling.
- **Offer-creation idempotency** (`reofferStuckOrders`/`createOffers` require `PACKED ∧ dispatch: none ∧ no OFFERED offer`) with `(orderId, riderId)` idempotency keys preventing pool-inner duplicates.
- **Concurrent rider acceptance** (`packages/modules/dispatch/src/service.ts:1690-1763`): the claim is a single-row conditional update (`updateMany` OFFERED→ACCEPTED; `claim.count === 0 → OFFER_TAKEN`), the assignment is an INSERT racing on the unique `DispatchAssignment.orderId` (loser gets the FK conflict, not an overwrite), with a compensating `{status:'WITHDRAWN'}` revert on the claim key. Already covered deterministically by `offers.test.ts:331/341/351`.
- **CAS transitions**: `transitionOrder` (`packages/modules/order/src/service.ts:2008`) → `updateOrderStatus` (`repository.ts:635`) inside `prisma.$transaction` with the `order_version` guard from migration `20260918120000_order_version`.
- **Duplicate-event delivery / retry**: outbox redelivery plus CAS makes double-application converge instead of double-commit.
- **Assignment-consistency**: `reofferStuckOrders` (`service.ts:1794`) filters `PACKED ∧ dispatch: { is: null } ∧ no OFFERED offer`, anchored on TTL-stale offer age (or pack time for never-offered orders), cold-started only when somebody touches the offer path (`expireStaleOffers` runs on demand).

**Residual (documented, deliberately not changed):** `assignOrder`/`acceptOffer` commit the assignment row first and perform the PACKED→ASSIGNED CAS second; a hard crash between the two commits could strand a PACKED order with an existing assignment row, which the `reofferStuckOrders` predicate (`dispatch: { is: null }`) excludes, so the wedge persists until manual repair. Changing the predicate or moving the pair into one transaction is a lifecycle-semantics decision — out of Phase-2 scope per the brief; the residual is the only top-risk finding in dispatch at HEAD and is otherwise non-blocking.

## 7. Third fixture race discovered & fixed (2E-beyond)

**Observed in Phase-2A run 1** (`/tmp/opencode/p2-integration.log`): `packages/modules/payment/src/refund-reconciliation.integration.test.ts:131` — teardown ran `orderEvent.deleteMany` then `order.deleteMany`; the shared monolith's refund-order outbox worker (**2s tick**, `apps/backend/monolith/src/server.ts:3148`) wrote an `ORDER_REFUNDED` OrderEvent in that gap → `OrderEvent_orderId_fkey` FK violation (Prisma `P2003`) in cleanup, killing the otherwise green test. This is the same late-writer family Phase 1 fixed for Notifications in the sibling outbox test, and the file this time is unmodified by our diff — it simply hadn't been observed before.

**Fix applied** (test-infra only, app code untouched): the teardown pass is idempotent (`deleteMany` everywhere), so the cleanup now reruns the whole pass on `P2003`, 5 attempts with 700ms spacing (~3.5s budget ≥ one 2s worker tick), then rethrows non-FK errors unchanged. App assertions have already run at that point and are neither re-run nor affected. Validated by three consecutive full-suite 134/134 runs.

**Deferred alternative:** a harness-wide "await order-bus drain" quiesce seam before teardown (§9 debt item 2) would be the cleaner systemic fix; the bounded retry is the minimal, precedent-consistent step.

## 8. Files changed (cumulative, uncommitted)

| File | Change | Phase |
| --- | --- | --- |
| `packages/db/prisma/migrations-baseline/20261107120000_payment_razorpay_order_correlation/` | new (carried from archive side) | 1 |
| `packages/db/prisma/migrations/…/migration.sql` | deleted at old location | 1 |
| `packages/modules/webhooks/webhooks.delivery.integration.test.ts` | lease timeout 75s→120s + evidence comment | 1 |
| `apps/backend/monolith/src/refund-order-outbox-worker.integration.test.ts` | fixture-scoped notification cleanup | 1 |
| `docs/audit/phase1-integration-recovery.md` (+ other audit notes) | reporting artifacts | 1 |
| `docs/scripts/check-migration-chains.mjs` | new guard | 2 |
| `docs/scripts/check-migration-chains.d.mts` | declarations (root-typecheck requirement) | 2 |
| `scripts/check-migration-chains.test.ts` | new guard tests (10) | 2 |
| `package.json` | `check:migration-chains` + wiring into `check:monorepo` and `verify` | 2 |
| `apps/backend/monolith/src/refund-reconciliation.integration.test.ts` | teardown FK tolerance (§7) | 2 |

## 9. Remaining technical debt

1. **Dispatch assignment/transition atomicity** (§6 residual): wedge is documented, not fixed — lifecycle-semantics decision deliberately deferred.
2. **Integration-harness quiesce contract** (§7): fixed locally; a shared "await order-bus drain before teardown" seam would distribute to all fixtures — dedicated pass recommended.
3. **Baseline/active duplication** remains manual housekeeping: the guard verifies the invariant but the frozen copy still needs a fresh squash when schema changes accumulate.
4. **CI wiring:** `init-database` + `migrate deploy` exist in CI, but the new guard is currently enforced only via `pnpm verify` locally (`ci.yml` untouched per scope).
5. **Root `scripts/*.test.ts` are invisible to `docs/TEST_CATALOG.md`** (pre-existing precedent alongside `db-deploy`); harmless today, worth noting if catalog scope later widens.

## 10. Next recommended phase

1. Add `pnpm check:migration-chains` to the CI workflow next to `migrate deploy` (one line in `.github/workflows/ci.yml`).
2. Decide the dispatch wedge fix (single-transaction assignment+transition, or widen the `reofferStuckOrders` predicate to `PACKED ∧ assignment ∧ no open offer`).
3. Design the integration harness "await quiesce" seam for teardown.

STOP — Phase 2 complete at this point per the brief; mobile hardening, dependency upgrades, refactors, package retirement, commits and pushes are all out of scope.
