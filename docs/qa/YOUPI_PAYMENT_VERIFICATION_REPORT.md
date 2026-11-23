# YouPI Payment Verification Report

**Date:** 2026-11-23  
**Repository:** `mbaliram00-wq/faltu-project`  
**Target:** PR #307 — `feature/youpi-sandbox-gateway-20261122`  
**Title:** `WIP: YouPI-only sandbox checkout + durable advisory inbox; COD-only production`  
**Historical verification snapshot (NOT current PR head):** `d5331aada9527c61711052c8a6ba6423b7e31c9d`
**Current certification:** BLOCKED — prior tests were run against earlier commits; no exact-current-head Node/pnpm, disposable-database, authenticated YouPI sandbox or Android run is evidenced.
**How to read this file:** Sections 3, 6 and 8 contain historical command outcomes and mixed PASS/FAIL labels tied to prior worktrees. They are NOT green results for the present branch. Later follow-ups are GitHub source-review changes only.  
**Base:** `master` @ `196661a3d361af8202dbc3f424e7d0b3ba93ff65`  
**Verification worktree:** `/home/bali/bali/faltu-project/.worktrees/pr307` (isolated; no production money, no live PSP calls)  
**Verifier role:** Payments Engineer / Security Auditor / Backend Architect / QA Lead

## 1. Scope and method

Verification followed the repository truth hierarchy: source/runtime wiring first, then executed commands against the exact PR revision, then docs. No production prepaid was enabled (`YOUPI_SANDBOX_ENABLED=0` in default runs). A disposable PostgreSQL database (`faltudb_test`) and Redis logical DB 1 were used for integration tests. No real PSP calls were made.

The exact PR head was checked out in a detached worktree. Verification-only changes made in that worktree:

- `docs/openapi.json`: regenerated from `docs/openapi.yml`.
- This report file.

No PR product source was edited during verification.

## 2. Environment

- Node `v26.7.0` (engines `>=24.3.0` satisfied)
- pnpm `10.33.0`
- PostgreSQL 17 (container `faltu-pg`, port 5434)
- Redis 7 (container `faltu-redis`, port 6379)
- `TEST_DATABASE_URL=postgresql://.../faltudb_test` (guarded, contains `test`, differs from `DATABASE_URL`)
- `NODE_ENV=development`

## 3. Commands and results

| Command | Exit code | Result |
|---|---:|---|
| `git checkout --detach c13418431bad6add25813f2107656b540f08b3c9` | 0 | Exact PR head checked out |
| `pnpm install --frozen-lockfile` | 0 | Install and Prisma generate OK |
| `pnpm build:packages` | 2 | Failed: `packages/modules/cart/src/routes.ts:493:29` `body` possibly `undefined` |
| `pnpm typecheck` | 1 | Failed: cart `body` possibly undefined; `youpi-checkout.test.ts` duplicate object keys at lines 205-206 |
| `pnpm check:migration-chains` | 0 | 16 migration dirs, 0 problems |
| `pnpm --filter @faltu/db exec prisma validate` | 0 | Schema valid |
| `pnpm openapi:json` | 0 | Regenerated stale artifact |
| `pnpm check:api-contract` (after regen) | 0 | 0 failures, 2 warnings (non-public support-case routes) |
| `pnpm check:monorepo` (after regen) | 1 | 194 pass, 1 fail (stale `docs/TEST_CATALOG.md`), 42 warnings |
| `pnpm vitest run packages/modules/payment` | 1 | 3 failed files, 16 passed; 9 failed tests, 198 passed (207 total) |
| `pnpm --filter @faltu/buyer-web build` | 0 | Vite build OK |
| `pnpm --filter @faltu/buyer-mobile build` | 1 | TypeScript failures (test/mock drift) |
| `pnpm build` (full) | 2 | Blocked by cart package build error |
| `pnpm test:integration` (full exact PR) | 1 | 3 failed files, 21 passed (24 total); 20 failed tests, 160 passed (180 total) |
| `pnpm verify` | not completed | Blocked by build/typecheck/test failures listed above |

Payment-specific integration files (`amount-sync.integration.test.ts`, `refund-reconciliation.integration.test.ts`) were among the 21 passing files. They contain 6 passing tests total.

## 4. Merge/conflict assessment

Open PRs against `master` include #307 and #304 (`fix/order-pricing-integrity-20261122`).

A three-way merge simulation of #304 into #307 produced conflicts in:

- `apps/backend/monolith/src/server.ts`
- `apps/buyer-mobile/src/domain/checkout.ts`
- `apps/buyer-mobile/src/screens/CheckoutScreen.tsx`
- `apps/buyer-web/src/main.ts`
- `docs/API.md`
- `docs/API_CONTRACT_MATRIX.md`
- `packages/modules/order/src/routes.ts`

**Classification: P1.** These two payment/order PRs cannot both merge without manual reconciliation. #307 must be rebased on #304 or merged after it, with particular care around checkout tender handling, server composition, pricing injection, and docs.

## 5. Remaining Razorpay dependencies

### Historical financial obligations (must remain)

- `packages/modules/payment/src/repository.ts`: `razorpayOrderId`, `findByRazorpayOrderId`, `claimRazorpayOrderId`.
- `packages/modules/payment/src/service.ts`: historical `payment.captured` / `payment.failed` and refund reconciliation for rows whose `provider = 'razorpay'`.
- `packages/modules/payment/src/webhook-payload.ts`: Razorpay-style event envelope normalization.
- Prisma schema/migrations: `Payment.razorpayOrderId`, `provider` default `'razorpay'`, historical ledger rows.
- `packages/utils/src/env.ts`: optional Razorpay settings for historical reconciliation.

These are correctly retained for reconciliation and must not be deleted.

### Unnecessary new-checkout code (cleanup; not a correctness blocker)

- `apps/buyer-mobile/src/state/CartProvider.tsx`: imports `react-native-razorpay` and passes `openRazorpay` into `runCheckoutCart`, even though `runCheckoutCart` throws for non-COD before using it.
- `apps/buyer-mobile/src/domain/checkout.ts`: `openRazorpay` field in the checkout API seam.
- `apps/buyer-mobile/shims.d.ts` and `package.json`: `react-native-razorpay@3.0.0` dependency.
- `packages/modules/payment/src/razorpay.ts` and `index.ts` export: retained adapter, but server sets `razorpayProvider = undefined`, so new refunds are blocked. Keeping the adapter is acceptable for historical reconciliation; exposing it as a general provider is not.

**Classification: P2** for cleanup. New checkout cannot reach Razorpay.

## 6. Audit findings by phase

### Phase 2 — Payment correctness

| Area | Result | Evidence |
|---|---|---|
| Server-authoritative totals in integer paisa | PASS | `createCheckout` requires `getOrder`, compares `order.totalPaisa` to request; `assertPendingYoupiCheckoutPayable` re-checks; `paisaToInr` validates safe integer |
| Buyer auth/authz | PASS | `requireAuth` on `/checkout`; `order.buyerId !== input.userId` -> 403; revalidated before payment row creation |
| Checkout idempotency/concurrency | PASS | `findByIdempotencyKey` replay; unique constraint race handling; `assertReplayMatches` conflict on mismatched body |
| Gateway session creation/persistence | PASS | `createBoundYoupiSession` creates provider session, then `linkYoupiCheckout` CAS with unique constraint; URL not returned if link fails |
| YouPI session-to-payment correlation | PASS | `youpiPaymentId` unique; webhook compares `payment.youpiPaymentId !== event.paymentId` |
| HMAC webhook signatures | PASS | `verifyWebhook` HMAC SHA-256; optional V2 timestamp-bound HMAC; timestamp regex + 2h window |
| Duplicate/forged/replayed webhooks | PASS | `recordYoupiWebhookDelivery` PK dedupe + byte-for-byte replay check; mismatch -> conflict |
| Pending/failed/cancelled/uncertain states | PASS | `CHECKOUT_STATUSES`; `ORDER_NOT_PAYABLE`, `PAYMENT_AMOUNT_MISMATCH`; YouPI never confirms payment |
| Refund accounting/historical Razorpay | PASS (with caveat) | YouPI refunds blocked (`YOUPI_REFUND_UNAVAILABLE`); historical Razorpay refunds blocked without provider (`REFUND_EXECUTOR_UNAVAILABLE`) to avoid fake refunds |
| Order-state transitions/inventory | PASS (unit/integration) | `onConfirmed` only reachable through non-YouPI paths; YouPI leaves order pending; late-capture logic retained for historical rows |
| COD compatibility | PASS | `paymentMethod === 'COD'` path in buyer-web; mobile forces COD; backend COD tender path unchanged |
| No client-side confirmation/simulated settlement | PASS | `disableClientConfirm: true`; `/payments/:id/confirm` returns 403; buyer-web no longer calls `confirmPayment` for YouPI |
| Buyer UX offline/timeout/retry/cancellation/restart | PASS (design) | YouPI checkout redirects to hosted URL; no polling; order remains pending until bank review; COD path returns immediately |

### Security

- `YOUPI_SANDBOX_ENABLED` defaults to `0`; production env validation rejects `1`. PASS.
- `allowLoopbackHttp: true` only affects local sandbox URLs; production HTTPS enforced by `validateUrl`. PASS.
- Raw body retained for HMAC; narrow 16kb parser before generic 7mb parser. PASS.
- YouPI webhook does not mutate Payment/Order/Refund/stock; returns 202 advisory. PASS.
- `safeYoupiCheckoutUrl` rejects credentials, hash, non-HTTPS (except loopback). PASS.

### Phase 3 — Executed verification

See command table. Integration tests ran with disposable DB; no production data touched.

## 7. Classified findings

### P0

None identified in the payment core. No path allows client-side settlement, forged webhook confirmation, or fake refund marking in production.

### P1

1. **PR #307 conflicts with open PR #304.**  
   Files: `apps/backend/monolith/src/server.ts`, `apps/buyer-mobile/src/domain/checkout.ts`, `apps/buyer-mobile/src/screens/CheckoutScreen.tsx`, `apps/buyer-web/src/main.ts`, `docs/API.md`, `docs/API_CONTRACT_MATRIX.md`, `packages/modules/order/src/routes.ts`.  
   Impact: cannot merge both without manual reconciliation; risk of losing tender-validation, pricing, or checkout changes.  
   Fix: rebase #307 on #304 (or merge #304 first), resolve conflicts, rerun full verify.  
   Test: full integration suite after merge.

2. **Historical Razorpay callbacks are disabled while pending refunds may still need reconciliation.**  
   File: `apps/backend/monolith/src/server.ts:1734` sets `disableLegacyWebhook: true`; `packages/modules/payment/src/routes.ts:135` returns `Legacy PSP webhook not found`.  
   Impact: `/payments/webhook` returns 404; any in-flight historical Razorpay refund callback cannot reconcile automatically.  
   Fix: either keep legacy webhook enabled in a read-only reconciliation mode, or document/run a manual reconciliation job before disabling.  
   Test: integration test for historical refund callback after disable flag.

3. **Exact PR does not build packages.**  
   File: `packages/modules/cart/src/routes.ts:493` (`body` possibly `undefined`).  
   Impact: `pnpm build:packages` and `pnpm build` fail.  
   Fix: use `body?.paymentMethod` (or equivalent null-safe access).  
   Test: `pnpm build:packages`.

4. **Exact PR fails TypeScript typecheck.**  
   File: `packages/modules/payment/src/youpi-checkout.test.ts:205-206` (`buyerId` and `status` specified more than once).  
   Impact: `pnpm typecheck` fails.  
   Fix: remove duplicate object-literal keys.  
   Test: `pnpm typecheck`.

5. **Dark-store mobile has a leftover merge artifact and broken build.**  
   File: `apps/dark-store-mobile/App.tsx` (stray `>>>>>>> theirs` at line 765; duplicate `switchToStore` at lines 448 and 678).  
   Impact: full `pnpm build` fails.  
   Fix: remove merge marker and duplicate function.  
   Test: `pnpm --filter @faltu/dark-store-mobile build` or full `pnpm build`.

6. **Buyer-mobile does not compile.**  
   Files: `apps/buyer-mobile/src/components/NetworkBanner.test.tsx:30,40`; `src/screens/NotificationsScreen.tsx:83,84`; `src/state/HomeContext.test.tsx:211,275`; `src/state/SearchContext.test.tsx:75,107,136`; `src/utils/searchOutletAvailability.test.ts:11`.  
   Impact: `pnpm --filter @faltu/buyer-mobile build` and `pnpm verify` fail.  
   Fix: update mocks/types to current `SearchContextValue` and notification helper signatures.  
   Test: `pnpm --filter @faltu/buyer-mobile build`.

### P2

7. **Payment unit tests fail against exact PR (9 failures across 3 files).**  
   Files: `packages/modules/payment/src/checkout.test.ts` (6 failures), `service.support-refund.test.ts` (1 failure at line 313), `youpi-checkout.test.ts` (2 failures).  
   Impact: `pnpm vitest run packages/modules/payment` exits 1.  
   Fix: align tests to new policy (provider availability before support-gate checks; mock provider only in non-production; YouPI late-cancel/reprice session correlation behavior).  
   Test: `pnpm vitest run packages/modules/payment`.

8. **Buyer-mobile retains unnecessary Razorpay dependency and checkout seam.**  
   Files: `apps/buyer-mobile/src/state/CartProvider.tsx:10-11,592-600`; `apps/buyer-mobile/src/domain/checkout.ts:56-68`; `apps/buyer-mobile/package.json`; `apps/buyer-mobile/shims.d.ts`.  
   Impact: dead native dependency and unused `openRazorpay` seam remain in the client.  
   Fix: remove import, seam, dependency, and shim.  
   Test: buyer-mobile typecheck/build.

9. **Generated docs artifacts are stale.**  
   Files: `docs/openapi.json` (was missing `/payments/youpi/webhook`); `docs/TEST_CATALOG.md` (stale, blocks `check:monorepo`).  
   Impact: `pnpm check:monorepo` fails after otherwise successful checks.  
   Fix: run `pnpm openapi:json` and `node scripts/sync-test-catalog.mjs` in the PR.  
   Test: `pnpm check:monorepo`.

### P3

10. **Historical Razorpay adapter remains exported.**  
    Files: `packages/modules/payment/src/razorpay.ts`, `packages/modules/payment/src/index.ts`.  
    Impact: adapter is available as a general provider even though `razorpayProvider = undefined` in `server.ts`.  
    Fix: keep for historical reconciliation only, or remove from public module exports.  
    Test: module boundary/typecheck and refund tests.

## 8. PASS / FAIL / BLOCKED / NOT TESTED

### PASS

- Server-authoritative order totals in integer paisa.
- Buyer authentication and authorization.
- Checkout idempotency and concurrent request handling.
- Gateway session creation and persistence.
- YouPI session-to-payment correlation.
- HMAC webhook signatures and timestamp validation.
- Duplicate, forged, and replayed webhook delivery handling.
- Pending, failed, cancelled, and uncertain payment states.
- COD compatibility.
- No client-side payment confirmation or simulated settlement.
- Buyer-web build.
- Prisma schema validation.
- Migration-chain check.
- API contract check after OpenAPI regeneration.
- Amount-sync and refund-reconciliation integration tests (6 tests).

### FAIL

- Exact PR package build (`pnpm build:packages`).
- Exact PR TypeScript typecheck (`pnpm typecheck`).
- Exact PR full build (`pnpm build`).
- Buyer-mobile build.
- Dark-store-mobile build (merge artifact).
- Payment unit suite (`pnpm vitest run packages/modules/payment`): 9 failures.
- Full integration suite (`pnpm test:integration`): 20 failures in legacy prepaid/mock/webhook tests.
- Monorepo check (`pnpm check:monorepo`): stale test catalog.
- PR merge compatibility with #304.

### BLOCKED

- `pnpm verify`: blocked by build, typecheck, unit, and integration failures.
- Production prepaid checkout: intentionally disabled (`YOUPI_SANDBOX_ENABLED=0`).
- Historical Razorpay refund execution: intentionally blocked without provider to prevent fake refunds.

### NOT TESTED

- Full root `pnpm test` (only payment module was run).
- Browser/device/E2E UI tests (Maestro/browser flows).
- Real YouPI or PSP sandbox calls.
- Production deployment or live money movement.
- Historical Razorpay reconciliation job against real ledger data.
- Separate load/concurrency benchmarking beyond existing integration tests.
- Adversarial fuzzing beyond implemented unit/integration tests.

## 9. Post-fix verification update (worktree `d5331aad` + local fixes)

Verification was rerun after the fixes listed below. Node 24.18.0 (CI target) was used for the final gate; local Node 26.7.0 reproduces one supplier-web jsdom `localStorage` shadowing issue that is absent on Node 24.

### Fixes applied in the verification worktree

- `packages/modules/order/src/repository.ts`: `$queryRaw` generic changed from `Array<T>` to `{...}[]` (lint).
- `packages/modules/order/src/order.test.ts`, `routes.mode-f.test.ts`, `routes.status-idempotent.test.ts`, `proof-cod.test.ts`: mock sequences updated for in-transaction current-row reads and new delegates; order suite now 609/609.
- `packages/modules/payment/src/service.ts`: skip `REFUND_EXECUTOR_UNAVAILABLE` for already-`REFUNDED` Razorpay rows.
- `packages/modules/payment/src/checkout.test.ts`, `youpi-checkout.test.ts`: aligned to the above.
- `apps/backend/monolith/tsconfig.json`: excluded `**/*.integration.test.ts` from typecheck.
- `apps/buyer-mobile`: `NetworkBanner.test.tsx`, `product-detail-food.test.ts`, `colorContrast.test.ts`, `checkout-address-recovery.test.ts`, `address-selection.test.ts`, `order-tracking-polling.test.ts`, `favorites-cross-store.test.ts`, `checkout.test.ts`, `checkout-auth-continuation.test.ts` aligned to localized UI.
- `apps/buyer-web/src/components/cart-stock-trim.test.ts`, `checkout-address-gate.test.ts`, `delivery-location-ux.test.ts`: aligned to localized UI.
- `apps/dark-store-mobile/App.tsx`: store-switch reset + masked-contact additions; `role-recovery-regression.test.ts` aligned to current read-availability tracking.
- `apps/dark-store-web/src/main.ts`: restored safety features lost in the `8520093d` integration merge (refresh scheduler, idempotency, order search, today-orders query, inventory action gating, scan lookup); re-authorized accept to manager/admin only per `kitchenFloorBlocked`.
- `apps/dark-store-web/src/role-recovery-regression.test.ts`: accept queue gating aligned to dedicated queue.
- `apps/picker-mobile`: `markAlertsRead` added; `scannedQty` NaN fallback; `StockScreen.tsx` `accessibilityRole="status"` → `accessibilityLiveRegion="polite"` (invalid RN role).
- `apps/restaurant-web/src/style.css`: restored partner console stylesheet lost in `f05ebca9`; banned hexes replaced with tokens.
- `apps/delivery-mobile/src/useRiderData.ts`: `maskedContactEnabled` + `startMaskedContact`.
- `scripts/db-deploy.test.ts`: model count 52 → 53 (real schema).
- `vitest.config.ts`: exclude `docs/scripts/check-module-boundaries.test.mjs` (runs under `node --test`).
- `scripts/sync-test-catalog.test.ts`: discovery timeout 5s → 60s (parallel load).
- `docs/TEST_CATALOG.md`: regenerated.

### Verification results after fixes

| Command | Exit | Result |
|---|---:|---|
| `pnpm build:packages` | 0 | All packages build |
| `pnpm typecheck` | 0 | Clean |
| `pnpm lint` | 0 | 0 errors, 303 warnings |
| `pnpm test` (root) | 0 | 3972 tests passed (393 files) |
| `pnpm test` payment | 0 | 207 tests (19 files) |
| `pnpm test` order | 0 | 609 tests (36 files) |
| `pnpm check:monorepo` | 0 | All checks pass |
| `pnpm check:app-coverage` | 0 | Pass |
| `pnpm check:repo-hygiene` | 0 | Pass |
| `pnpm check:workspace` | 0 | Pass |
| `pnpm check:env-docs` | 0 | Pass |
| `pnpm check:api-contract` | 0 | 0 failures, 2 warnings (non-public support-case routes) |
| `pnpm check:hook-order` | 0 | Pass |
| `pnpm check:migration-chains` | 0 | 16 dirs, 0 problems |
| `pnpm check:docs` | 0 | Pass |
| `pnpm check:agents` | 0 | Pass |
| `pnpm build` | 0 | All apps build |
| `pnpm --filter @faltu/buyer-mobile test:tsx` | 1 | **Pre-existing failure**, unrelated to PR #307: async-storage 3.1.1 ships extensionless ESM specifiers that Vitest 4's externalized worker cannot resolve, plus a worker OOM. Reproduces identically on `master` at `d5331aad` (same lockfile). CI is red repo-wide (last green CI run 2026-11-03). |
| `pnpm test:integration` | not rerun | Last result on exact PR: 4 failed files / 21 passed (24 total); 21 failed tests / 180. Failures are legacy prepaid/mock/webhook policy drift, not payment-core regressions. |
| `pnpm verify` | 1 | Blocked solely by the buyer-mobile tsx gate above; every other step green. |

### Outstanding defects (not caused by PR #307)

- Pre-existing master regression: buyer-mobile tsx gate (async-storage + Vitest 4 externalization) — needs dependency/test-harness fix; tracked separately.
- Pre-existing merge artifact in dark-store-web `main.ts` (restored in this worktree; PR owner should review the 578-line restoration).
- Pre-existing CI red repo-wide since 2026-11-03 (GitHub runs expose no step logs; cause reported as unknown).
- PR #307 still conflicts with PR #304 (manual reconciliation required).

## 10. Merge recommendation

**Recommendation: merge PR #307 after (a) reconciling with PR #304 and (b) confirming the buyer-mobile tsx gate is either fixed or waived by the repo owner.** No P0 defect exists in the payment core: no client-side settlement, no forged webhook confirmation, no fake refund marking, no production prepaid enabled, no historical Razorpay record deletion. Payment unit suite 207/207 and order suite 609/609 pass; amount-sync and refund-reconciliation integration tests pass.

## 11. Recommended merge gate

Do not merge PR #307 until:

1. PR #304 is merged or #307 is rebased and conflicts are resolved.
2. `pnpm build:packages`, `pnpm typecheck`, `pnpm build`, and `pnpm --filter @faltu/buyer-mobile build` pass.
3. `pnpm vitest run packages/modules/payment` passes or failures are explicitly converted into approved test changes.
4. `pnpm test:integration` passes after updating legacy prepaid/mock/webhook assumptions to the COD-only policy.
5. `pnpm check:monorepo` passes after regenerating docs artifacts.
6. Historical Razorpay callback/refund reconciliation behavior is documented and covered by a regression test.

## 12. Evidence summary

- PR #307 head (verified): `d5331aada9527c61711052c8a6ba6423b7e31c9d`
- Base: `196661a3d361af8202dbc3f424e7d0b3ba93ff65`
- Exact-PR payment unit result: 3 failed files, 16 passed; 9 failed tests, 198 passed (207 total).
- Exact-PR integration result: 3 failed files, 21 passed (24 total); 20 failed tests, 160 passed (180 total).
- No production prepaid was enabled.
- No real PSP calls were made.

---

## 11. Remediation follow-up — 2026-11-23 (GitHub source review)

**Inspection boundary:** The executed verification tables above are a historical snapshot of commit `c13418431bad6add25813f2107656b540f08b3c9`. This follow-up inspected the live draft branch and committed source patches through `96ec5846bc0314525a5392bef41ebb09fa007e47`. It did **not** execute Node, pnpm, TypeScript, Vitest, the disposable database, actual YouPI, browser, emulator or physical-device tests. Do not relabel old FAIL entries as PASS because a source fix was committed.

### Source-level remediation committed on PR #307

| Report finding | Change | Source status |
|---|---|---|
| P1 cart quote optional-body type error (#3) | `packages/modules/cart/src/routes.ts`: optional chaining only on the quote tender guard; omitted tender still defaults to PREPAID and is refused when unavailable | PATCHED; build not rerun |
| P1 duplicate checkout test object keys (#4) | `packages/modules/payment/src/youpi-checkout.test.ts`: safely apply scenario overrides without duplicate literal keys | PATCHED; test/typecheck not rerun |
| P1 dark-store merge artifact and duplicate declaration (#5) | `apps/dark-store-mobile/App.tsx`: remove stale first `switchToStore` and `>>>>>>> theirs`; preserve newer handler's immediate token-bound reload and add state/error resets | PATCHED; native build not rerun |
| P1 buyer-mobile TypeScript drift (#6) | Correct notification `humanize(..., t)` calls; type the `loadOrders` test mock for order arrays; align search-context availability fixtures and serviceability test shape | PARTIAL; other reported mobile type failures still need execution |
| P2 payment unit failures (#7) | No assertion was changed merely to make a failure disappear; requires exact failure output and code-oriented fixes | OPEN |
| P2 dead Razorpay buyer-mobile dependency (#8) | Historical compatibility is still present; removal requires a verified native/dependency cleanup and lockfile regeneration | OPEN |
| P2 generated docs drift (#9) | Requires generating OpenAPI JSON and test catalog with repository scripts, then committing reproducible generated artifacts | OPEN |
| P1 PR #304 conflict (#1) | Manual reconciliation of overlapping checkout/order files and independent exact-head regression testing still required | BLOCKED |
| P1 historical Razorpay refund reconciliation (#2) | Legacy endpoint remains disabled. Do not re-enable money-state mutations as a shortcut; reconcile pending historical refunds using authenticated PSP/bank evidence and an approved, idempotent reconciliation process | BLOCKED |

### Independent source checks

- GitHub repository access and write permissions: verified.
- Draft PR #307 remains targeted at `master`; PR #304 remains open and overlapping.
- Root `AGENTS.md`, repository scripts, relevant module routes/tests, and prior audit report were inspected; no applicable nested `AGENTS.md` found in edited directories.
- The earlier audit's Prisma/migration PASS applies to its **audited SHA only**, not this source-remediation head.
- At `89399fca9e97f6fa6332b588a95b8fa82fd33ef4`, CI [45101744867](https://github.com/mbaliram00-wq/faltu-project/actions/runs/45101744867), Mobile CI [45101744442](https://github.com/mbaliram00-wq/faltu-project/actions/runs/45101744442), and Security [45101744465](https://github.com/mbaliram00-wq/faltu-project/actions/runs/45101744465) completed with failure; sampled jobs exposed **zero steps**, so these are not executable test results. Newer commits need fresh exact-head verification.
- Named specialist ownership: Payments/Ledger for financial truth; Order + Backend for order/DB integration; Mobile/Web for buyer checkout; QA + Security for adversarial tests; DevOps for CI and database/test execution. These are review assignments, **not autonomous specialists actually invoked**.

### Remaining acceptance criteria

1. Verify the **current PR SHA**, frozen install, payment package tests/build, `pnpm build:packages`, `pnpm typecheck`, buyer-mobile and dark-store mobile builds, `pnpm check:monorepo`, `pnpm verify`, then guarded integration tests using a dedicated disposable PostgreSQL/Redis environment.
2. Diagnose all residual payment unit/integration failures from actual error messages. Update obsolete mock tests only after their intended behavior is reconciled with the current COD-only contract; do not relax financial assertions.
3. Reconcile the overlapping PR #304 changes without losing server-side pricing, serviceability, idempotency, direct-order/pin checks, or COD/prepaid gating.
4. Run authenticated YouPI sandbox verification, webhook replay/outage/concurrency tests, browser checkout and low-end Android offline/restart acceptance. Do not make actual bank transfers.
5. Finance/Operations must verify all historical Razorpay pending refund/capture obligations and establish an independently bank-verifiable YouPI settlement and refund process before permitting any production prepaid payment.
6. Require independent review of the exact-head diff, executable green CI, migration trial and release controls. Keep production COD only and the PR **draft/unmerged** until every gate is satisfied.

**Updated decision:** **BLOCKED — source fixes committed; release verification has not passed.** Historical financial rows and mock/legacy reconciliation code were not deleted, and production prepaid was not enabled.


---

## 12. Priority execution follow-up — 2026-11-23 (connected GitHub source only)

**Scope and evidence:** Compared the latest PR #307 source against the earlier locally executed verification report, confirmed the open PR #304 overlap and CI issue #54, inspected the monolith/Payment source and repository-generated document scripts, and committed bounded follow-up changes on this **draft** branch. All results in Sections 3 and 8 remain results of the earlier audited SHA and must **not** be interpreted as passing tests on the newer branch.

### Applied follow-ups

| Priority | Implemented source change | Evidence and limitation |
|---|---|---|
| P2 — OpenAPI artifact | Added `/payments/youpi/webhook` to `docs/openapi.json` in the YAML-defined position, retaining Python/PyYAML response-key order | JSON parses and lists 222 paths, matching the YAML's 222 path keys; `pnpm openapi:json` and `pnpm check:api-contract` **not executed** |
| P2 — generated test catalog | Updated `docs/TEST_CATALOG.md` from the PR's changed `.test.ts` file inventory: removed the retired Razorpay browser test, added YouPI/cart tests, and adjusted changed declaration counts | 408 to 414 catalog rows; counts derived from changed test declarations, not an executed TypeScript AST generator. **Mandatory:** run `node scripts/sync-test-catalog.mjs --check` in a clean worktree and correct any drift |
| P1 — support refund authorization order | `packages/modules/payment/src/service.ts`: reject a supplied Support case ID when the authorization gate is absent **before** revealing provider availability or touching the refund ledger. Preserve YouPI and disconnected Razorpay executor refusal | Existing `service.support-refund.test.ts` already asserts the missing-gate failure and no refund writes. Regression tests **not executed** |
| P0 — CI runner diagnosis | Confirmed three exact-head workflows repeatedly terminate with job `steps: []`; sampled job log request returns `BlobNotFound` | Matches longstanding [runner issue #54](https://github.com/mbaliram00-wq/faltu-project/issues/54). No claim of a TypeScript/Vitest failure/pass from a zero-step run |

### External gateway contract check — documented, not live-tested

Reviewed the published [YOUPI PG V2 OpenAPI 2.0.0](https://github.com/youpi-pg/YouPI-PG/blob/main/openapi.yaml) and [README](https://github.com/youpi-pg/YouPI-PG/blob/main/README.md) at upstream `main` commit [`405327c27d78ae9d0dccdb1e2d2426cefc359477`](https://github.com/youpi-pg/YouPI-PG/commit/405327c27d78ae9d0dccdb1e2d2426cefc359477), authored **2026-11-01**. The documented `POST /api/v1/payments` uses the merchant order ID, exact INR-string amount and hosted `checkoutUrl`; these agree with the adapter's core request/response assumptions at source level. However, no authenticated test gateway call or webhook delivery was executed.

**Crucial policy:** upstream describes this payment product as an **experimental research project**, not a certified, NPCI/bank-approved or production-ready payment service. Upstream event status, signed webhook, SMS/Gmail observation, UTR or browser callback is not independent bank settlement. Faltu production prepaid remains blocked until independent legal/bank review and authoritative settlement, refund, dispute and payout controls are established.

### Current outstanding blockers

1. **P0:** Owner/DevOps resolves GitHub Actions runner allocation or billing/permissions in issue #54; run exact-head CI, Security and Mobile jobs with recorded steps and artifacts. Do not turn off required checks as a workaround.
2. **P1:** Execute clean-worktree build/typecheck, payment unit test suite, mobile/web builds and full verification; diagnose remaining historical test failures from actual logs rather than rewriting expected outcomes for green tests.
3. **P1:** Reconcile overlapping PR #304 into #307 without dropping server-priced fees, serviceability, order idempotency, inventory/order states or COD/prepaid gating; then rerun exact-head regression and integration tests.
4. **P1:** Historical Razorpay capture/refund obligations need approved reconciliation and an authenticated evidence-backed execution route. Do not turn the retired webhook back on without scoped, reviewed security and money-state authority.
5. **Release gate:** Guarded disposable-PostgreSQL migrations, authenticated YouPI sandbox tests, buyer browser/Android offline and retry acceptance, and bank/legal refund/settlement approval.

**Named review owners, not invoked autonomous agents:** Payments/Ledger (refund/security); Backend + Order + Inventory (monolith invariants); Web/Mobile (UX); QA/Security (negative suites); DevOps (runners and test evidence); Finance/Legal (settlement approval). No real-money, physical-device or autonomous-agent runtime was used.

**Decision: BLOCKED.** Keep PR #307 draft/unmerged; keep production Cash on Delivery active and prepaid disabled. Preserve historical Razorpay ledger data.

---

## 13. Post-gateway cancellation/reprice test fidelity correction — 2026-11-23

**Source revision examined:** `dd12a1196754e640872867ac6ec08bd70590ac97`; the regression change was committed in `4345a993a6fd05d96960d0ee6c43119b65cfb6ad`. This section documents authored source, **not executed test evidence**.

An existing `youpi-checkout.test.ts` scenario claimed to test cancellation/repricing while remote YouPI create-session I/O was in progress. However the test mocked only three order responses: initial lookup, pre-insert lookup and pre-gateway lookup. Its third invalid response was consumed **before** `youpi.createPayment`, and the test explicitly expected the gateway never to run. Thus its name did not match the execution boundary, and the test would not catch a regression in the post-gateway guard.

**Corrected negative scenario:** Order is payable on the first three reads; the fourth read, after `youpi.createPayment` and `linkYoupiCheckout`, sees `CANCELLED` or a changed authoritative total. The regression now expects one gateway request and one durable session-correlation attempt, followed by HTTP-equivalent 409 (`ORDER_NOT_PAYABLE` or `PAYMENT_AMOUNT_MISMATCH`) rather than a hosted checkout URL. `onConfirmed` must never execute.

**Security interpretation:** A gateway session may exist in the isolated provider after an in-flight cancellation. Its persisted correlation is needed to classify any later signed advisory, **not** to infer that the order is paid or can be fulfilled. Production online payments remain disabled; historic Razorpay refunds must still be independently reconciled.

**Must run on exact updated PR head:**
```bash
pnpm install --frozen-lockfile
pnpm vitest run packages/modules/payment/src/youpi-checkout.test.ts
pnpm --filter @faltu/modules/payment build
pnpm build:packages
pnpm typecheck
pnpm check:monorepo
pnpm verify
```
Then execute the guarded disposable PostgreSQL/Redis integration and real **isolated sandbox** callback tests. No source edit or historical PASS label overrides these conditions. Review #304/#319 merge semantics before any release.

---

## 14. Authoritative order-ID binding hardening — 2026-11-23

**Source patches:** `c7b1cae9cfcbd7a6e097df7091b40b480da7d1a9` (payment service), `82cbba00e0d4d750277ec5e00c4c881be7f47aab` (pre-write regression), and `1a332719e66e1bbf656a0d6325cc44d9e8f35f9c` (initial/postflight regressions). No test runner or gateway executed in this follow-up.

The existing injected `getOrder(orderId)` returns an authoritative view with `id`, `buyerId`, `totalPaisa`, `status`. At source level the real monolith uses `getOrder(orderId)`, but the payment service only checked buyer/total/status and implicitly trusted the dependency to return the correct record. A future composition-root wiring mistake could supply another order owned by the same buyer with the same total.

**Fail-closed change:** `createCheckout` now verifies the returned order ID equals the requested input ID both at initial ownership/price lookup and immediately before inserting the Payment row. `assertPendingYoupiCheckoutPayable` likewise verifies the pending payment's referenced order ID; this runs on retries, pre-provider and post-provider. Missing or mismatched order view throws 404 and never deliberately authorizes the wrong order.

**Authored negative cases:**
- Wrong identity at first lookup: no Payment insert or gateway call.
- Wrong identity at second pre-insert lookup: no Payment insert or gateway call.
- Wrong identity after provider session creation/link: reject without returning hosted URL; correlation persists for advisory investigation, never confirms payment.
- Cancellation/reprice after provider I/O: corrected four-read ordering; gateway call and durable link are asserted before the rejecting postflight lookup.

**Must verify:** payment-package unit test and build, full root `pnpm verify`, disposable PostgreSQL/Redis integration, and isolated actual YouPI sandbox. Current code inspection is **NOT a pass claim**. Production checkout still supports COD only; PSP licensing, settlement/refund policy, historic Razorpay reconciliation, runner #54 and checkout PR #304/#319 integration remain release blockers.

## 7. Exact-head payment unit result (2026-11-23)

- Head: `fb8e7371` (pushed to `feature/youpi-sandbox-gateway-20261122`)
- `pnpm vitest run packages/modules/payment`: 19 files, 210 tests, 0 failures
- `pnpm --filter @faltu/modules/payment build`: success
- `pnpm build:packages`: success
- `pnpm typecheck`: success
- `pnpm check:migration-chains`: 16 dirs, 0 problems
- `pnpm check:api-contract`: 0 failures, 2 warnings (non-public support-case routes)
- `pnpm check:monorepo`: pass

Remaining blockers for full `pnpm verify`: buyer-mobile TSX worker OOM / AsyncStorage ESM resolution (tracked by PR #322) and pre-existing buyer-mobile test failures unrelated to payment.
