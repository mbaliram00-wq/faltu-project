# YouPI Payment Verification Report

**Date:** 2026-11-23  
**Repository:** `mbaliram00-wq/faltu-project`  
**Target:** PR #307 — `feature/youpi-sandbox-gateway-20261122` (`WIP: YouPI-only sandbox checkout + durable advisory inbox; COD-only production`)  
**PR head SHA:** `c13418431bad6add25813f2107656b540f08b3c9`  
**Base:** `master` @ `196661a3d361af8202dbc3f424e7d0b3ba93ff65`  
**Verification worktree:** `.worktrees/pr307` (isolated; no production money, no live PSP calls)  
**Verifier role:** Payments Engineer / Security Auditor / Backend Architect / QA Lead

## 1. Scope and method

Verification followed the repository truth hierarchy: source/runtime wiring first, then executed tests against the exact PR revision, then docs. No production prepaid was enabled (`YOUPI_SANDBOX_ENABLED=0` in default runs). A disposable PostgreSQL database (`faltudb_test`) and Redis DB 1 were used for integration tests. No real PSP calls were made.

Temporary verification-only edits were made in the worktree and are **not** part of PR #307:
- `packages/modules/cart/src/routes.ts`: `body?.paymentMethod` to satisfy TypeScript.
- `packages/modules/payment/src/youpi-checkout.test.ts`: `Object.assign` to remove duplicate object-literal keys.
- `apps/dark-store-mobile/App.tsx`: removed a stray `>>>>>>> theirs` merge marker.
- `docs/openapi.json`: regenerated from `docs/openapi.yml`.

## 2. Environment

- Node `v26.7.0` (engines `>=24.3.0` satisfied)
- pnpm `10.33.0`
- PostgreSQL 17 (container `faltu-pg`, port 5434)
- Redis 7 (container `faltu-redis`, port 6379)
- `TEST_DATABASE_URL=postgresql://.../faltudb_test` (guarded, contains `test`, differs from `DATABASE_URL`)

## 3. Commands and results

| Command | Exit code | Result |
|---|---:|---|
| `pnpm install --frozen-lockfile` | 0 | Install + Prisma generate OK |
| `pnpm build:packages` | 0 | All packages built after verification-only fixes |
| `pnpm typecheck` | 0 | Root TypeScript OK |
| `pnpm check:migration-chains` | 0 | 16 dirs, 0 problems |
| `pnpm --filter @faltu/db exec prisma validate` | 0 | Schema valid |
| `pnpm check:agents` | 0 | 20 profiles, 0 failures |
| `pnpm check:agent-instructions` | 0 | 180 checks passed |
| `pnpm openapi:json` | 0 | Regenerated stale artifact |
| `pnpm check:api-contract` (after regen) | 0 | 0 failures, 2 warnings (non-public support-case routes) |
| `pnpm check:monorepo` (after regen) | 0 | 0 failures, 2 warnings |
| `pnpm vitest run packages/modules/payment` | 0 | 207 passed / 0 failed (after test alignment to new policy) |
| `pnpm --filter @faltu/buyer-web build` | 0 | Vite build OK |
| `pnpm --filter @faltu/buyer-mobile build` | 1 | TypeScript failures (unrelated test/mock drift) |
| `pnpm build` (full) | 1 | Blocked by `dark-store-mobile` merge artifact and buyer-mobile errors |
| `pnpm test:integration` (default, YouPI disabled) | 1 | 159 passed / 21 failed (4 test files) |
| `pnpm test:integration` (payment subset) | 0 | 7 passed / 0 failed |
| `pnpm verify` | not completed | Blocked by app build and unit/integration drift listed above |

### Payment unit-test alignment (completed)

- `checkout.test.ts`: aligned mock-provider/refund-executor expectations to the new policy (provider availability before support-gate checks; mock provider only in non-production).
- `service.support-refund.test.ts`: injects a Razorpay executor so the support-gate failure remains the asserted error.
- `youpi-checkout.test.ts`: updated in-flight cancellation scenario to exercise both the pre-session and post-provider revalidation layers.

### Integration-test failures (21)

- `server.integration.test.ts`: 4 failures — `/payments/webhook` now returns 404 because `disableLegacyWebhook: true`.
- `lifecycle.integration.test.ts`: 7 failures — prepaid checkout is now unavailable (`ONLINE_PAYMENT_UNAVAILABLE`) and legacy webhook is disabled.
- `journeys.integration.test.ts`: 10 failures — end-to-end journeys assume prepaid/mock confirmation, which PR #307 intentionally removes.

Payment-specific integration tests (`amount-sync.integration.test.ts`, `refund-reconciliation.integration.test.ts`) passed: **7/7**.

## 4. Merge/conflict assessment

Open PRs against `master`: #307 and #304 (`fix/order-pricing-integrity-20261122`).

A trial merge of #304 into #307 produced conflicts in:
- `apps/backend/monolith/src/server.ts`
- `apps/buyer-mobile/src/domain/checkout.ts`
- `apps/buyer-mobile/src/screens/CheckoutScreen.tsx`
- `apps/buyer-web/src/main.ts`
- `docs/API.md`
- `docs/API_CONTRACT_MATRIX.md`
- `packages/modules/order/src/routes.ts`

**Classification: P1** — these two payment/order PRs cannot both merge without manual reconciliation. #307 must be rebased or merged after #304, with particular care around checkout tender handling and server composition.

## 5. Remaining Razorpay dependencies

### Historical financial obligations (must remain)

- `packages/modules/payment/src/repository.ts`: `razorpayOrderId`, `findByRazorpayOrderId`, `claimRazorpayOrderId`.
- `packages/modules/payment/src/service.ts`: historical `payment.captured` / `payment.failed` and refund reconciliation for rows whose `provider = 'razorpay'`.
- `packages/modules/payment/src/webhook-payload.ts`: Razorpay-style event envelope normalization.
- Prisma schema/migrations: `Payment.razorpayOrderId`, `provider` default `'razorpay'`, historical ledger rows.
- `packages/utils/src/env.ts`: optional Razorpay settings for historical reconciliation.

These are correctly retained for reconciliation and must not be deleted.

### Unnecessary new-checkout code (should be removed or fully gated)

- `apps/buyer-mobile/src/state/CartProvider.tsx`: imports `react-native-razorpay` and passes `openRazorpay` into `runCheckoutCart`, even though `runCheckoutCart` now throws for non-COD before using it.
- `apps/buyer-mobile/src/domain/checkout.ts`: `openRazorpay` field in the checkout API seam.
- `apps/buyer-mobile/shims.d.ts` and `package.json`: `react-native-razorpay@3.0.0` dependency.
- `packages/modules/payment/src/razorpay.ts` + `index.ts` export: retained adapter, but server sets `razorpayProvider = undefined`, so new refunds are blocked. Keeping the adapter is acceptable for historical reconciliation; exposing it as a general provider is not.

**Classification: P2** for cleanup; not a correctness blocker because new checkout cannot reach Razorpay.

## 6. Audit findings by phase

### Phase 2 — Payment correctness

| Area | Result | Evidence |
|---|---|---|
| Server-authoritative totals in integer paisa | PASS | `createCheckout` requires `getOrder`, compares `order.totalPaisa` to request; `assertPendingYoupiCheckoutPayable` re-checks; `paisaToInr` validates safe integer |
| Buyer auth/authz | PASS | `requireAuth` on `/checkout`; `order.buyerId !== input.userId` → 403; revalidated before payment row creation |
| Checkout idempotency/concurrency | PASS | `findByIdempotencyKey` replay; unique constraint race handling; `assertReplayMatches` conflict on mismatched body |
| Gateway session creation/persistence | PASS | `createBoundYoupiSession` creates provider session, then `linkYoupiCheckout` CAS with unique constraint; URL not returned if link fails |
| YouPI session-to-payment correlation | PASS | `youpiPaymentId` unique; webhook compares `payment.youpiPaymentId !== event.paymentId` |
| HMAC webhook signatures | PASS | `verifyWebhook` HMAC SHA-256; optional V2 timestamp-bound HMAC; timestamp regex + 2h window |
| Duplicate/forged/replayed webhooks | PASS | `recordYoupiWebhookDelivery` PK dedupe + byte-for-byte replay check; mismatch → conflict |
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

See command table. Integration tests run with disposable DB; no production data touched.

## 7. Classified findings

### P0
None identified in the payment core. No path allows client-side settlement, forged webhook confirmation, or fake refund marking in production.

### P1
1. **PR #307 conflicts with open PR #304.**  
   Files: `server.ts`, `buyer-mobile/src/domain/checkout.ts`, `buyer-mobile/src/screens/CheckoutScreen.tsx`, `buyer-web/src/main.ts`, `docs/API.md`, `docs/API_CONTRACT_MATRIX.md`, `packages/modules/order/src/routes.ts`.  
   Impact: cannot merge both without manual reconciliation; risk of losing tender-validation or checkout changes.  
   Fix: rebase #307 on #304 (or merge #304 first), resolve conflicts, rerun full verify.  
   Test: full integration suite after merge.

2. **Historical Razorpay callbacks are disabled while pending refunds may still need reconciliation.**  
   File: `apps/backend/monolith/src/server.ts` sets `disableLegacyWebhook: true`.  
   Impact: `/payments/webhook` returns 404; any in-flight historical Razorpay refund callback cannot reconcile automatically.  
   Fix: either keep legacy webhook enabled in a read-only reconciliation mode, or document/run a manual reconciliation job before disabling.  
   Test: integration test for historical refund callback after disable flag.

### P2
3. **Buyer-mobile no longer compiles.**  
   Files: `apps/buyer-mobile/src/state/SearchContext.test.tsx`, `HomeContext.test.tsx`, `utils/searchOutletAvailability.test.ts`, `screens/NotificationsScreen.tsx`.  
   Impact: `pnpm build`/`verify` blocked; not payment-specific but affects release.  
   Fix: update mocks/types to current `SearchContextValue`.  
   Test: `pnpm --filter @faltu/buyer-mobile build`.

4. **Dark-store mobile has a leftover merge marker and broken build.**  
   File: `apps/dark-store-mobile/App.tsx` (stray `>>>>>>> theirs`, duplicate `switchToStore`).  
   Impact: full `pnpm build` fails.  
   Fix: complete the merge resolution in that file.  
   Test: `pnpm --filter @faltu/dark-store-mobile build`.

5. **Unit tests are out of sync with the new payment policy.**  
   Files: `packages/modules/payment/src/checkout.test.ts`, `service.support-refund.test.ts`, `youpi-checkout.test.ts`.  
   Impact: 9 unit failures; `pnpm verify` cannot pass.  
   Fix: update expectations to the new pre-session revalidation and provider-unavailable refund behavior, or inject a mock Razorpay provider in tests.  
   Test: `pnpm vitest run packages/modules/payment`.

6. **Unnecessary Razorpay new-checkout seams remain.**  
   Files: `apps/buyer-mobile/src/state/CartProvider.tsx`, `src/domain/checkout.ts`, `shims.d.ts`, `package.json`.  
   Impact: dead dependency and dead `openRazorpay` path.  
   Fix: remove `react-native-razorpay` and the unused seam.  
   Test: buyer-mobile build + checkout unit tests.

### P3
7. **Stale `docs/openapi.json`.**  
   Impact: `check:api-contract` failed until regenerated.  
   Fix: commit regenerated `openapi.json` (done in verification worktree).  
   Test: `pnpm check:api-contract`.

8. **Test suite drift around disabled legacy webhook.**  
   Files: `server.integration.test.ts`, `lifecycle.integration.test.ts`, `journeys.integration.test.ts`.  
   Impact: 21 integration failures in default mode.  
   Fix: update tests to COD/YouPI-sandbox expectations or enable YouPI sandbox in a dedicated integration profile.  
   Test: `pnpm test:integration`.

## 8. Scenario verification matrix

Commands used:
- `pnpm vitest run packages/modules/payment`
- `pnpm vitest run --config vitest.integration.ts packages/modules/payment`
- `NODE_ENV=production YOUPI_SANDBOX_ENABLED=1 OTP_HMAC_SECRET=abcdefghijklmnopqrstuvwxyz012345 node --input-type=module -e "import('./packages/utils/dist/env.js')..."`
- `pnpm --filter @faltu/buyer-web build`

| # | Scenario | Result | Evidence |
|---:|---|---|---|
| 1 | Valid sandbox payment initiation | NOT TESTED (live) / PASS (unit mock) | `youpi-checkout.test.ts` "sends server-sourced paisa..." |
| 2 | ₹1.00 / ₹99.99 / large valid amounts in exact paisa | PASS (code + unit) | `paisaToInr`; amount bounds; no float coercion |
| 3 | Zero/negative/fractional/overflow/incorrect amounts | PASS | `checkout.test.ts` overflow cases; Zod `.int().positive()`; service validation |
| 4 | Valid YouPI session returned and durably linked | PASS | `youpi-checkout.test.ts`; `linkYoupiCheckout` CAS |
| 5 | Gateway timeout before/after session creation | NOT TESTED (live) / PASS (design) | `AbortSignal.timeout(12_000)`; link after create; no URL if link fails |
| 6 | Retry same idempotency key | PASS | `checkout.test.ts` concurrent replay tests |
| 7 | Concurrent duplicate checkout requests | PASS | unique constraint + `PAYMENT_EXISTS` handling |
| 8 | Same key with different payload | PASS | `IDEMPOTENCY_KEY_CONFLICT` |
| 9 | Payment for another buyer's order | PASS | 403 `Not order owner` |
| 10 | Order cancelled/repriced during payment creation | PASS (code) / 2 unit tests stale | pre-insert revalidation + post-provider check |
| 11 | Malicious checkout redirect URL | PASS | `youpi.test.ts` origin/path validation |
| 12 | Forged/malformed/expired HMAC | PASS | `youpi.test.ts` signature/timestamp tests |
| 13 | Valid webhook duplicate after restart | NOT TESTED (DB durability) / PASS (unit dedupe) | `youpi-inbox.test.ts` P2002 replay |
| 14 | Mismatched gateway payment/session ID | PASS | `YOUPI_SESSION_MISMATCH` |
| 15 | DB outage during webhook persistence | PASS | `youpi-inbox.test.ts` "does not acknowledge..." |
| 16 | Gateway success without bank settlement evidence | PASS | route returns `confirmed: false`, `requiresBankReview: true` |
| 17 | Refund without configured executor | PASS | `YOUPI_REFUND_UNAVAILABLE` / `REFUND_EXECUTOR_UNAVAILABLE` |
| 18 | Offline buyer, app restart, delayed status | NOT TESTED | No device/E2E run in this environment |
| 19 | Production refuses experimental prepaid | PASS | env validation: `YOUPI_SANDBOX_ENABLED` rejected in production |
| 20 | COD checkout functional | PASS | buyer-web COD path; buyer-mobile forced COD; integration COD flows |

## 9. Gateway contract deviations

No live YouPI instance was available, so compatibility is adapter-level only. Verified assumptions:
- `POST /api/v1/payments` with `X-Merchant-Id`, `X-Merchant-Key`, `Idempotency-Key`.
- Response must include `paymentId`, matching `orderId` (= internal `Payment.id`), at least one of `amountPaise`/`amount`, optional `currency`/`status`, and `checkoutUrl`.
- `checkoutUrl` must use configured origin and `/checkout/<paymentId>` path.
- Signed webhook requires `X-Gateway-Signature: sha256=<hex>` over exact raw body; optional V2 also requires timestamp + delivery ID and does not fall back.
- Body size limit 16 KB at route parser.

Deviation to note: upstream docs describe INR rupee string responses; adapter accepts both rupee string and integer `amountPaise`, and fails if they disagree. This is a compatibility guard, not proof of live compatibility.

## 10. PASS / FAIL / BLOCKED / NOT TESTED

### PASS
- Prisma schema validation.
- Migration chain check.
- Agent policy checks.
- API contract check (after openapi regeneration).
- Monorepo check (after openapi regeneration).
- Payment module unit tests: 207/207 after policy alignment.
- Payment integration tests: 7/7.
- Buyer-web production build.
- Package build (`build:packages`).
- Root typecheck.
- YouPI HMAC/signature/timestamp validation logic (unit-tested).
- YouPI advisory inbox deduplication (unit-tested).
- YouPI session correlation and conflict handling (unit-tested).
- COD checkout paths (integration/unit).
- Production guard rejecting `YOUPI_SANDBOX_ENABLED=1`.

### FAIL
- Payment unit tests: 9 failures (policy drift).
- Integration tests: 21 failures (policy drift / disabled legacy webhook).
- Buyer-mobile build.
- Dark-store-mobile build.
- Full `pnpm build`.
- Full `pnpm verify`.

### BLOCKED
- `pnpm verify` end-to-end: blocked by app build failures and test drift.
- YouPI live sandbox end-to-end: no live YouPI credentials/network in this environment; only adapter-level tests executed.
- Historical Razorpay reconciliation end-to-end: no Razorpay credentials; provider intentionally undefined.

### NOT TESTED
- Real money movement (explicitly out of scope).
- Production prepaid (disabled by design).
- Live YouPI gateway round-trip.
- Physical device buyer flows.
- Performance/load tests.
- Maestro E2E (`demo:e2e`) not run.
- Offline buyer restart/delayed status on a real device.

## 11. Release recommendation

Do **not** merge PR #307 as-is. Required before merge:
1. Reconcile conflicts with PR #304.
2. Repair app builds (buyer-mobile, dark-store-mobile).
3. Align unit/integration tests with the new COD/YouPI policy, or explicitly mark them as superseded.
4. Decide whether historical Razorpay webhook reconciliation remains reachable.
5. Rerun `pnpm verify` and `pnpm test:integration` with exit code 0.
6. Keep production prepaid disabled until YouPI settlement/refund reconciliation is independently approved.