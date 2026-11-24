# PR #347 local verification — 2026-11-24

**Status:** Partial

## Scope

Independent local verification of
[PR #347](https://github.com/mbaliram00-wq/faltu-project/pull/347)
(`integration/architecture-remediation-20261124`, draft) against its stated base.

- **PR head verified:** `60f3fb053b39d3e6a4c8060bf7fe2d949da9bb28`
- **Base:** `047ffb02adeb9a75c930fd5476c0ae4ddfeb93e6` (current `master`)
- **Merge base:** `047ffb02` — branch is additive and up to date with master
- **Verification host:** local Linux worktree, Node v26.7.0, pnpm 10.33.0,
  PostgreSQL 17 and Redis 7 from `docker-compose.yml`
- **Not verified here:** Android/device UAT, browser UAT, multi-process runtime
  fencing, deployment/rollback compatibility, live money, CI (see below)

## CI status is not code evidence

Every GitHub Actions job for this head failed in 2–4 seconds with zero steps.
The check-run annotation states:

> The job was not started because recent account payments have failed or your
> spending limit needs to be increased. Please check the 'Billing & plans'
> section in your settings.

All red CI checks in this table are therefore account billing failures, not test
results. Local gates below are the only executed evidence.

## Gate results

Commands were run on the PR head in an isolated worktree.

| Command | Exit | Result |
|---|---:|---|
| `pnpm install --frozen-lockfile` | 0 | PASS (base `047ffb02` fails this: `vite` lockfile `^6.3.5` vs manifest `^8.3.8`; PR reconciles it) |
| `pnpm check:monorepo` | 1 → 0 | FAIL first: stale `docs/TEST_CATALOG.md`; PASS after regeneration |
| `pnpm typecheck` (root) | 0 | PASS |
| `pnpm build:packages` | 0 | PASS |
| `pnpm lint` | 0 | PASS, 0 errors / 305 warnings |
| `pnpm test` | 1 | 22 failed / 4090 passed / 1 skipped in 408 files — identical failure set to base |
| `pnpm build` | 2 | Stops at `@faltu/buyer-mobile`; identical failure on base |
| `pnpm --filter <app> build` (12 other apps) | 0 | PASS |
| `pnpm --filter @faltu/buyer-mobile test:tsx` | 1 | 115 passed, 1 unhandled error; identical counts/error on base |
| `ALLOW_DEMO_SEED=yes pnpm test:integration` | 1 | 20 failed / 179 passed in 26 files; identical 20 failures on base, plus 8 new PR tests all passing |

`pnpm test:integration` requires the documented `ALLOW_DEMO_SEED=yes` opt-in for
the disposable test database, matching `.github/workflows/ci.yml`. It was run
against the guarded local `faltudb_test` database and dropped it on teardown.

## PR-introduced blockers fixed during verification

Two mechanical issues in the PR were fixed and re-verified; neither changes
production behavior.

1. **Stale generated test catalog** — the PR added
   `background-jobs.test.ts`, `redis-job-lease.test.ts` and
   `request-observability.test.ts` without regenerating
   `docs/TEST_CATALOG.md`. Regenerated with `node scripts/sync-test-catalog.mjs`.
   `pnpm check:monorepo` then passed (195 checks, 0 failures).
2. **Expiry-sweep test harness drift** — `expireSoftReservations` now returns
   the in-transaction `released` count, but the `$transaction` mock in
   `packages/modules/inventory/src/inventory.test.ts` returned `void`, and one
   pre-existing test still expected the old "scanned row" count. The mock now
   returns the callback result and the concurrent-drain test expects `0`.
   `inventory.test.ts` is 52/52 green; full-suite failures dropped from 25 to
   the 22 pre-existing failures below.

## Remaining failures are pre-existing on base

The same command on unmodified base `047ffb02` produces the same failures; the
PR introduces no new unit or integration failures.

| Area | Failing tests | Same on base |
|---|---|---|
| `packages/modules/order/src/order.test.ts` | 11 | yes |
| `packages/modules/cart/src/routes-checkout-replay.test.ts` | 5 | yes |
| `apps/supplier-web/src/session-recovery.test.ts` | 2 | yes |
| `apps/buyer-web/src/checkout-placed-recovery.test.ts` | 2 | yes |
| `apps/buyer-mobile/src/utils/checkout-auth-continuation.test.ts` | 1 | yes |
| `apps/buyer-mobile/src/domain/checkout-already-placed.test.ts` | 1 | yes |
| Integration: `journeys`, `lifecycle`, `server` | 20 | yes |

The 20 integration failures are dominated by stale test expectations against
the current mount (`/payments/webhook` requested while the monolith mounts
`/payments/youpi/webhook`, and a payment checkout unknown-order case returning
`409` instead of `404`). They are pre-existing master debt, not PR regressions.

## PR change evidence

- 39 files changed, +1269/−381 over 13 commits from `047ffb02`; no schema
  migration and no money movement.
- New integration coverage for keyed checkout stock/claim fencing and stale
  claim rotation (`order-create-idempotency.integration.test.ts`,
  `inventory.integration.test.ts`) passes in the guarded disposable database:
  PR integration total 179 passing vs 171 on base.
- Worker lease renewal, WebSocket shutdown cleanup, background-job drain and
  soft-hold expiry fencing have unit coverage that passes.
- `docs/ARCHITECTURE.md` and `docs/audit/lessons-ledger.md` updates are
  consistent with the source claims reviewed here.

## Not verified / residual risk

- `pnpm verify` was not run end to end; `pnpm test --coverage` and
  `check:app-coverage` were skipped because the 22 pre-existing failures keep
  the suite red.
- `buyer-mobile` typecheck/build and its `test:tsx` unhandled error fail
  identically on base. They block a full `pnpm build` and remain unowned debt.
- Cross-process stock/claim fencing, Redis lease loss, dispatch concurrent
  accept/decline and forced-shutdown recovery were reviewed only through unit
  and single-process integration tests, not a real multi-instance runtime.
- Automatic HARD-stock compensation remains unimplemented per the PR body and
  was not enabled or tested.
- Deployment/rollback ordering (no concurrent legacy and fenced writers) remains
  an operational gate.
- Device/browser UAT, Maestro flows and Android builds were not run.

## Recommendation

Keep the PR as a draft until the deployment gate, independent domain-owner
review and the pre-existing master test debt are resolved. The two fixes in this
verification are safe to keep; the remaining red checks are not attributable to
this PR's change set.
