# YouPI Payment Verification Report

**Date:** 2026-11-23  
**Repository:** `mbaliram00-wq/faltu-project`  
**Target:** PR #307 — `feature/youpi-sandbox-gateway-20261122`  
**Title:** `WIP: YouPI-only sandbox checkout + durable advisory inbox; COD-only production`  
**PR head SHA:** `c13418431bad6add25813f2107656b540f08b3c9`  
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

## 9. Recommended merge gate

Do not merge PR #307 until:

1. PR #304 is merged or #307 is rebased and conflicts are resolved.
2. `pnpm build:packages`, `pnpm typecheck`, `pnpm build`, and `pnpm --filter @faltu/buyer-mobile build` pass.
3. `pnpm vitest run packages/modules/payment` passes or failures are explicitly converted into approved test changes.
4. `pnpm test:integration` passes after updating legacy prepaid/mock/webhook assumptions to the COD-only policy.
5. `pnpm check:monorepo` passes after regenerating docs artifacts.
6. Historical Razorpay callback/refund reconciliation behavior is documented and covered by a regression test.

## 10. Evidence summary

- PR #307 head: `c13418431bad6add25813f2107656b540f08b3c9`
- Base: `196661a3d361af8202dbc3f424e7d0b3ba93ff65`
- Exact-PR payment unit result: 3 failed files, 16 passed; 9 failed tests, 198 passed (207 total).
- Exact-PR integration result: 3 failed files, 21 passed (24 total); 20 failed tests, 160 passed (180 total).
- No production prepaid was enabled.
- No real PSP calls were made.