# Phase 2.1 — CI Migration Guard & Verification Closeout

**Date:** 2026-11-07 · **Branch:** `fix/buyer-web-web-payment-capability` · **HEAD:** `2a22357d47305b00fff8a298a981aa20bd272ea9` (upstream-synced `0/0`, unchanged). No commit/push/reset/stash/clean/rebase performed; no DB touched. Runbook order respected: all numbers below come from runs executed in this phase against the final working tree — none reused from earlier runs.

## 1. Final verification results

| Gate | Result | Log |
| --- | --- | --- |
| `pnpm verify` (full chain, final tree) | exit 0 — `PASS=186 FAIL=0 WARN=26`, "All critical checks passed" | `/tmp/opencode/p21-verify.log`, `/tmp/opencode/p21-verify-final.log` |
| `pnpm check:migration-chains` (standalone) | exit 0 — `checked=10 dirs problems=0` | console output in-session |
| Guard unit tests `scripts/check-migration-chains.test.ts` | 10/10 passed | console |
| Integration suite, full reporter | **134/134, 19/19 files, exit 0 — twice consecutively** after the second cleanup patch (`/tmp/opencode/p21-integration2.log`, `/tmp/opencode/p21-integration3.log`) | — |

Coverage of the `WARN=26`: identical in both verify runs; warned tiles are the pre-existing pipeline notices (fixture hygiene/deprecated patterns reported by the check scripts), no new warnings introduced by Phase 2/2.1. Skipped tests: none (integration unit-skip counters did not change; full reporter showed 0 skipped/0 todo).

Transparent failure ledger for this phase (all four runs, full reporter): run 1 → **133/134**: `apps/backend/monolith/src/refund-order-outbox-worker.integration.test.ts` teardown FK race (below). Runs 2–3 (post-second-patch) → 134/134 ×2. Confirms the §"second race" fix; the suite is now visibly resilient to the 2s worker tick rather than merely lucky.

**Second instance of the teardown race found & fixed here (`refund-order-outbox-worker.integration.test.ts:72):` `OrderEvent_orderId_fkey` `P2003` in cleanup — the file had already acquired a second `orderEvent.deleteMany` (Phase-1 partial mitigation) yet the late event still landed between it and `order.deleteMany`.** Applied the proven Phase-2 remedy: the *idempotent whole-pass cleanup* retry on `P2003` only, 5 × 700ms (~3.5s ≥ one 2s worker tick), rethrow otherwise. Test-infra only; app assertions run once, untouched.

## 2. Git state (before → after)

Before: 5 modified + 1 deleted + 8 untracked (audit docs/qa/kotlin cache; guard script/declaration/test; active-chain migration dir). After: adds `M .github/workflows/ci.yml` and `M apps/backend/monolith/src/refund-order-outbox-worker.integration.test.ts` (cleanup retry) and this file; everything else byte-identical between phases. HEAD and upstream divergence unchanged (`0/0`). Full listing preserved in-session; audit documents not modified.

## 3. CI workflow changes

`.github/workflows/ci.yml`, job `integration` (the only job running both init-database and `prisma migrate deploy`), step 6 inserted — harness untouched otherwise:

```yaml
      - name: Validate migration chains
        run: pnpm check:migration-chains
      - name: Apply pending active migrations
        run: pnpm --filter @faltu/db exec prisma migrate deploy
```

- Reuses the existing checkout → pnpm setup → freeze-lockfile install → build:packages sequence; no new job, no new secrets, no DB behavior change, no step reordered or removed; `needs`/required-check wiring depends only on job ids, none renamed (`gate`, `expo-sdk58-android`, `integration`, `docker`, `required`).
- Guard needs no env (pure fs, zero DB I/O) and resolves its own ROOT from the module path — repo-root working directory on the runner is fine.

## 4. Workflow validation & remote-CI status

- YAML parse: validated locally with the preinstalled `python3`+PyYAML (no dependency installed): 5 jobs, `integration` 17 steps, guard at index 6, `migrate deploy` after it.
- Working-directory assumptions: all `run:` steps default to workspace root — correct for `pnpm check:migration-chains` (workspace script).
- Node/tooling: `pnpm` and node 24 already provided by existing actions.
- **Remote CI remains unverified**: no GitHub runner access from this machine, and no remote dispatch/`gh run` invocation was attempted or used. The workflow change is syntactically validated only.

## 5. Remaining CI blockers

None identified for this change itself: the guard is dependency-free, install-order-safe, and runs inside an existing job with pnpm already on PATH. Residual risk is the unverified-remote execution (above) and the fact that CI-level enforcement now runs in the `integration` job only — the `gate` job (which never touches a database) does not enforce migration placement; acceptable since the DB-carrying job is the one that deploys.

## 6. Remaining technical debt

1. **Harness quiesce seam**: two fixtures now carry near-identical bounded-retry cleanup code (`refund-reconciliation`, `refund-order-outbox-worker`). The systemic fix — one shared "await order-events/refund-outbox drain before teardown" helper in `scripts/setup-integration.ts` — would remove both retries. Deliberately deferred (cross-fixture refactor, test-infra beyond stability scope).
2. Dispatch assignment↔transition atomicity wedge (documented in `phase2-head-verification.md` §6): unresolved by design (lifecycle semantics).
3. Migration baseline squash cadence + catalog scope root-scripts gap (§9 of `phase2-head-verification.md`): unchanged.

## 7. Recommended next phase

1. Push-adjacent verification of the CI change in a real runner (branch-prep branch or `workflow_dispatch` on a fork-style path) — the single remaining unexecuted step.
2. Consume the debt columns in order: quiesce seam → dispatch wedge decision (single-transaction assignment+transition, or widen the `reofferStuckOrders` predicate).
3. Consider promoting `check:migration-chains` into the `gate` job once a DB-less second enforcement point is desired.

STOP — Phase 2.1 complete. No commits or pushes; the working tree carries all Phase 1 + 2 + 2.1 state.
