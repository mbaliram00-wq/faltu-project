# OpenCode local verification evidence — 2026-11-23

**Status:** Partial — reported commands, unreconciled failing-test breakdown

## Scope

Verification record for the current local merge/cleanup working tree on branch
`chore/local-cleanup-sync-20261123`.

- **Revision targeted by reported commands:** `c17ee298d74b0c2d36d19cde04f7d48204400e5c`
- **Verification host:** local checkout, pnpm 10.33.0, Node v26.7.0
- **Commands run:** `pnpm check:monorepo`, `pnpm typecheck`, `pnpm build:packages`, `pnpm test`

## Gate results

| Command | Exit | Result |
|---|---:|---|
| `pnpm check:monorepo` | 0 | PASS (docs/API/env/workspace/agent checks green) |
| `pnpm typecheck` (root) | 0 | clean |
| `pnpm build:packages` | 0 | clean |
| `pnpm test` (root vitest) | 1 | 387 files / 3906 tests: 61 failed, 3844 passed, 1 skipped |

## Test failures

**Unreconciled file inventory as transcribed from the original local report (not independently validated):**

- `apps/buyer-mobile`: `address-selection`, `checkout-address-recovery`, `favorites-cross-store`, `order-tracking-polling`, `product-detail-food`, `colorContrast`, `checkout-auth-continuation`
- `apps/buyer-web`: `cart-stock-trim`, `checkout-address-gate`, `delivery-location-ux`
- `apps/dark-store-mobile`: `role-recovery-regression`
- `apps/dark-store-web`: `main` (13 claimed failures, pending raw-log reconciliation)
- `apps/picker-mobile`: `a11y-roles`, `picking`
- `apps/restaurant-web`: `partner-design-system`
- `apps/supplier-web`: `session-recovery`
- `docs/scripts`: `rea-harness-policy.test.mjs`
- `packages/modules/order`: `order.test.ts` (42 claimed failures, pending raw-log reconciliation)
- `packages/utils`: `idempotency.test.ts`

The original author described most failures as source-contract assertions or mock-count drift around add-items fencing/pending-mutation paths. This is a **hypothesis**, not established without raw failing-test logs. Passing package build/typecheck does not rule out behavioral regressions.


## Evidence integrity and arithmetic audit

- **Original report commit:** `5e86d3b89b1d68e17f4db8474ace098ba555ae63` (2026-11-23). That commit **adds this report**, but it is not the revision the tests were reportedly executed against.
- **Reported tested revision:** `c17ee298d74b0c2d36d19cde04f7d48204400e5c`. The original report does not attach the raw Vitest JSON, console logs, exit-code transcript, environment inventory or reproducible command outputs. Its PASS/FAIL table is a **user/local report**, not independently reproduced evidence.
- **Top-level arithmetic:** 3,844 passed + 61 failed + 1 skipped = 3,906, which is internally consistent.
- **File inventory contradiction:** the transcribed list names 19 failing files. Its specific claims of 42 failures in `packages/modules/order/order.test.ts` and 13 in `apps/dark-store-web/main`, together with at least one failure in each of the other 17 listed files, imply **at least 72 failures**, exceeding the 61 total by at least 11. At least one file inclusion, per-file count, or top-level count belongs to a different run or is inaccurate; the source data cannot establish which.
- **Authoritative per-file breakdown:** **UNKNOWN.** Do not substitute 72 for 61, remove listed tests, call the run green, or claim 61 distinct failing assertions until the exact-run output is reconciled.
- **Scope:** No current GitHub Actions result, full app build, real-device outcome, or integration database test is established by this report.

## Required exact-revision reconciliation

From an isolated clean local checkout (never production DB; do not mutate the default branch), capture:

```bash
git rev-parse HEAD
git status --short
node --version
pnpm --version
pnpm install --frozen-lockfile
pnpm exec vitest run --reporter=json --outputFile=/tmp/faltu-unit-results.json
```

Record **each command's exit code**, count the test cases by file and status from that exact JSON, and attach a **redacted** evidence artifact (test IDs, file paths, statuses, durations and failure stacks; no secrets or PII). If this command cannot execute, preserve the UNKNOWN classification. Compare any updated revision with `c17ee298` as separate snapshots, never silently combine results. Re-run `pnpm check:monorepo`, `pnpm typecheck`, `pnpm build:packages` and `pnpm lint` under the same pinned toolchain; capture lint peak memory and first failure.

**Release consequence:** Unit tests failed in the reported run; lint, full verification, database integration, browser and device acceptance remain unverified. No PR merge is justified by this report alone.

## Not verified

- `pnpm lint` (aborted with V8 heap out of memory)
- `pnpm verify` / full app builds
- Integration tests (`pnpm test:integration`)
- Device/browser UAT

## Recommendation

Do not treat this working tree as fully verified. Resolve the 61 failing unit tests
and the lint OOM before merge. Package build, root typecheck and monorepo checks
are green on this revision.
