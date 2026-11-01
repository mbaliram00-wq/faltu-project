# PR Import Verification Report — integration/import-all-github-prs

**Base:** `8394ca7d12b7d19ab0ce0170b06ba835c6804f3e` (origin/master) · **Head after imports:** `50bba4be` (integration branch)

## Imported PRs

| # | Merge commit | Method | Conflicts | Resolution |
|---|---|---|---|---|
| #46 test(order): cover database-backed order authorization | `e7537804` | `git merge --no-ff 488e069` (exact PR head SHA) | `docs/TEST_CATALOG.md` | Regenerated via `node scripts/sync-test-catalog.mjs` after merging the test file (intended behavior: catalog is derived from tests; matches repo audit finding that legacy branches fail the catalog sync gate, not compilation) |
| #69 fix(buyer-mobile): quoteCartCheckout API assertion + docs | `50bba4be` | `git merge --no-ff 7b14710` (exact PR head SHA) | none | — |

## Git integrity

| Check | Result | Evidence |
|---|---|---|
| Working tree clean (tracked) | ✅ PASS | `git status --short --branch` → only pre-existing untracked `.tmp-q.mjs` and generated `reports/` |
| Merge ancestry | ✅ PASS | `git log --oneline -3` → `50bba4be` → `e7537804` → `8394ca7d` (base) |
| Unresolved conflict markers | ✅ PASS | grep `<<<<<<<`/`>>>>>>>` over apps, packages, docs, scripts → none |
| Full diff vs base | ✅ PASS (4 files, all PR-intended) | `git diff --name-only origin/master..HEAD` → `apps/buyer-mobile/src/infrastructure/apiClient.integration.test.ts`, `docs/TEST_CATALOG.md`, `docs/apps/buyer-mobile-upgrade-plan.md`, `packages/modules/order/src/access.secure.test.ts` |
| Unrelated local files changed | ✅ PASS | diff contains only the 4 PR files |
| Duplicate imports | ✅ PASS | two merge commits, each once; patch-level cherry check found no already-integrated twin |

## Project integrity — commands executed on the integration branch

| Command | Result |
|---|---|
| `pnpm build:packages` (inside `pnpm verify`) | ✅ PASS |
| `pnpm typecheck` (root tsc --noEmit) | ✅ PASS |
| `pnpm test --coverage` (unit) | ✅ **Test Files 253 passed \| 1 skipped (254) · Tests 2803 passed \| 1 skipped (2804)** |
| `pnpm check:app-coverage` | ❌ **FAIL — delivery-app 89.6% < floor 90%** |
| `pnpm lint` | ✅ PASS |
| `pnpm build` | ✅ PASS |
| `pnpm check:workspace` + `check:api-contract` + `check:hook-order` + `check:docs` | ✅ PASS ("All critical checks passed") |
| `pnpm test:integration` | ❌ 7 failed / 98 passed (2 files) — **both reproduced at base** (see Evidence) |
| `pnpm audit --prod` | ⚠️ 133 pre-existing vulnerabilities (7 low, 43 moderate, 80 high, 3 critical): tar ≤7.5.18 (CWE-770, patch ≥7.5.19), proxy-addr <2.0.8 (CWE-290/348, patch ≥2.0.8), shell-quote <1.11.0 (CWE-78, patch ≥1.11.0). No lockfile changes by the import — these live in base already. |
| Prisma CLI `validate` | ⚠️ not applicable — installed CLI version does not register that subcommand; schema validated implicitly by `pnpm test:integration` pushing the schema into a disposable Postgres DB (suite ran and reached DB-dependent assertions) |

## Failure evidence — both failures pre-existing at base, not import-caused

### 1) `check:app-coverage` FAIL (delivery-app 89.6% < 90% floor)

- Imported changes touch only `packages/modules/order/**`, `apps/buyer-mobile/**` (no floor) and two docs — **zero files under `apps/delivery-app/`**; the gate sums line-coverage per app from `coverage/coverage-summary.json` (`docs/scripts/check-app-coverage.mjs`).
- CI run `41194989789` at **base commit `8394ca7d`** concluded **failure**; its `gate` job runs the same `pnpm verify`.
- Delivery-app unit tests in the import run: all green (e.g. `apps/delivery-app/src/ux.test.ts (7 tests) 8ms`, `geofence`, `location-cadence`, `chrome`, `error-copy` all ✅).
- **Root cause:** base-level coverage debt on `apps/delivery-app` (likely from revert commits `58e69b94`/`49b326ea` removing covered code and/or new rider code without tests). **Severity: medium (gate blocker on master today). **Affected files/PRs: none of the imported set. **Proposed fix (master follow-up, NOT part of this import): add delivery-app line coverage ≥ floor (raise floor-appropriate tests) or recalibrate floor per ratchet policy.

### 2) `pnpm test:integration` — 7 failures / 98 passed

| File (2 failing) | Failures | Also fails at base `8394ca7d`? |
|---|---|---|
| `apps/backend/monolith/src/refund-order-outbox-worker.integration.test.ts` | 4 (claim/backoff/lease-reclaim/superseded-lease) | ✅ reproduced in isolated base worktree — same 4 tests, `PrismaClientKnownRequestError: Foreign key constraint violated on OrderEvent_orderId_fkey` during test teardown (`prisma.order.deleteMany()` before existing `OrderEvent` rows are removed) |
| `scripts/db-deploy.integration.test.ts` | 3 (fresh-install parity, legacy ledger parity, invisible-drift parity) | ✅ reproduced — same 3 tests, `AssertionError: expected 1 to be +0` |

Evidence ids: integration run `/tmp/opencode/pr-inventory/integration.log` (4× `OrderEvent_orderId_fkey`, 3× identical AssertionError); base worktree runs `/tmp/opencode/pr-inventory/base-refund.log`, `base-dbdeploy.log` (exit 1, same tests).

- **Root cause 1:** refund-outbox worker test cleanup ordering violates FK — test-infrastructure bug at base (not a product regression).
- **Root cause 2:** db-deploy wrapper parity assertion fails against real Postgres drift handling at base — same pre-base condition (subset of CI's `integration` job at base was **skipped** because `gate` failed first: `.workflow_runs` shows docker/integration skipped).
- **Severity:** high for contributor workflow on master; **not a regression introduced by the import** (git diff contains no behavior-affecting production code).
- **Proposed fix (master follow-up):** delete dependent `OrderEvent` rows before `order.deleteMany()` in the worker test; re-baseline db-deploy parity steps.
- Environment: local Docker (`faltu-project-postgres-1` :5434, `faltu-project-redis-state-1` :6379), disposable DB `faltudb_test` created and dropped by the suite each run.

## Not executed (documented, not claimed)

- Expo/React Native platform builds (Android/iOS) — no Android/iOS toolchain in this environment; buyer-mobile was exercised via its vitest suite inside `pnpm test --coverage` (passed).
- `pnpm demo:e2e` — lifecycle smoke requires `RATE_LIMIT_MAX=100000` runtime config on the monolith; explicitly listed as **not verified** here rather than inflated.
- Low-end Android performance — no runtime changes to any app in this import; N/A.

## Faltu-specific review (task-mandated areas)

- **Order lifecycle / authorization:** imported #46 adds `access.secure.test.ts` — real-Postgres/DB-scoped order authorization tests; no production change. State machine untouched.
- **Buyer/checkout:** imported #69 asserts `quoteCartCheckout` availability in buyer-mobile API client + doc update — test/doc only. Server-authoritative checkout behavior previously merged via #67 is intact (unit suites include checkout flow tests, all green).
- **Payments/refunds, inventory, rider/delivery, staff/admin, auth:** no production code changed by this import; suites for payments/idempotency/rider etc. ran and passed apart from the documented pre-existing failures above (which are infrastructure/test-harness-level).
- **Firestore/database rules:** repo has no Firestore — covered by Postgres migration/push suites; pre-existing failures enumerated.
- **Offline/retry behavior:** untested; no offline code touched (documented as N/A from this import).

## Per-PR pass/fail/blocker status

| PR | Status |
|---|---|
| #46 | ✅ imported + verified (merge `e7537804`) |
| #69 | ✅ imported + verified (merge `50bba4be`) |
| all 37 merged (#1..#67 incl. #44/#47/#58/#48) | ✅ already integrated; verified via merge evidence |
| 10 superseded (#35,#37,#40,#42,#62,#63,#64,#65,#66,#84) | ⛔ blocked/excluded with justification (see ledger) |
| 26 drafts (incl. #73/#85/#86/#87 stacked) | ⛔ pending author confirmation |
