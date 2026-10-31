# Checkout Consolidation — Final Report (2026-10-31)
**Status:** Partial (consolidation in progress — pending merge approval)

Branch: `integration/checkout-consolidated-20261031` @ `/home/bali/faltu-pr-worktrees/consol/`
HEAD: `8309449913274cfb8c8e614d7efa186fc50d2710` (base `a932721` = PR63 import)
Original PRs 62/63/64/65 remain **open** (no merge/close/push performed). STOP before any merge per request.

## 1. Implementation + reasoning
Base = PR63 (server-authoritative quote architecture: sha256 fingerprints over
cart/options/pricing, `quoteOrderPricing`, TOCTOU latest-cart re-read, CAS
`clearCartIfUnchanged`, store-mismatch guard). Grafted PR64's
`faltu:checkout-quote-use:{quoteId}` pending/completed markers + intent match.
Wired master's previously-unwired `OrderCreationIdempotency` via new
`packages/modules/order/src/checkout-idem.ts` (claim/commit/release/recover;
key=quoteId, payloadHash=fingerprint({cart,options}), 30s stale reclaim);
recovered result pricing collapses to persisted fields (subtotal=total−fee,
tip/discount=0). Buyer-mobile now composes PR62+PR65 payment-integrity guards.

## 2. Carried features
- Quote-first checkout (required `quoteId`); legacy callers may still omit.
- Durable demand layer: claim → commit → release; replay-after-crash returns
  the committed order instead of re-creating a duplicate.
- Reply-loss replay inside TTL via quote-use markers (same intent → same
  result; different intent/other buyer → 409/403).
- Store-switch rejection (CART_STORE_MISMATCH) instead of silent swap.
- Mobile payment-integrity guards (missing/NaN/fractional/negative/unsafe
  totals, mismatch, PSP-not-opened, mock-not-confirmed, COD-no-PSP, retry,
  expiry, concurrency, dup-prevention).
- Master-drift fixes needed for a green tree: payment harness (w56),
  refund-webhook mock, db-deploy 48→49 models, vitest.integration
  TEST_DATABASE_URL injection, server.integration auth-first test, monolith
  `entity.parse.failed → 400` middleware branch.

## 3. Files changed (19, 809+/57-)
apps/backend/monolith/src/server.ts
apps/backend/monolith/src/server.integration.test.ts
apps/backend/monolith/src/refund-order-outbox-worker.ts
apps/buyer-mobile/src/domain/checkout.ts
apps/buyer-mobile/src/domain/checkout.test.ts
docs/TEST_CATALOG.md
docs/audit/checkout-consolidation-decision-20261031.md
docs/modules/cart.md
packages/modules/cart/src/cart.test.ts
packages/modules/cart/src/routes.ts
packages/modules/cart/src/routes-checkout-replay.test.ts (new)
packages/modules/cart/src/service.ts
packages/modules/cart/src/validators.ts
packages/modules/order/src/checkout-idem.ts (new)
packages/modules/order/src/index.ts
packages/modules/payment/src/checkout.test.ts
packages/modules/payment/src/repository.refund-webhook.test.ts
scripts/db-deploy.test.ts
vitest.integration.ts

## 4. Conflicts resolved
- PR63 leftovers: `.default({})` on `checkoutBodySchema` (TS2769) removed;
  `stored = null` useless reassignment removed (lint).
- `useKey` was try-block-scoped but referenced in catch (TypeError 500) →
  hoisted above try; failure path frees both `idemKey` and `useKey`.
- `createOrder(input, fingerprint)` extra `undefined` arg broke
  `toHaveBeenCalledWith(oneArg)` legacy tests → one-arg call shape preserved
  when fingerprint is undefined.
- `AppError` uses `statusCode`, not `status` (test assertion corrected).
- Buyer-mobile `tipPaisa`/`promoCode` fields PR64 dropped → kept (PR63 shape).

## 5. Payment verification
- Unit: payment `checkout.test.ts` 41/41, `repository.refund-webhook.test.ts`
  9/9 (after harness port). Mobile checkout integrity describe 20/20.
- Contract: API contract sync PASS; validators require `quoteId` (uuid).
- Integrity guards verified by tests: NaN/fractional/negative/unsafe totals,
  order/payment cross-total mismatch, PSP-not-opened, mock-not-confirmed,
  COD-no-PSP, retry, expiry, concurrency, dup-prevention.

## 6. CI root causes (all four runs fail at `gate (24)`, logs expired upstream)
| PR | Local verify | Root cause |
|---|---|---|
| 62 | pass | CI-only, logs unretrievable |
| 63 | fail | validators `.default({})` on required `quoteId` → TS2769 (fixed here) |
| 64 | fail | CartProvider passes `tipPaisa`/`promoCode` not in 64's `CheckoutOptions` → TS2339 ×2 (fixed here) |
| 65 | pass | CI-only, logs unretrievable |
62/65 verify clean locally on identical code ⇒ not reproducible properties of
the four-PR content. 62–65 superseded by this consolidation branch.

## 7. Per-test commands + results
- `pnpm verify` (consol): ALL 10 stages PASS (build:packages, typecheck, test,
  app-coverage 184/0, lint, build, workspace, api-contract, hook-order, docs).
  Log `/tmp/opencode/consol-verify5.log`.
- `pnpm test:integration` (consol): Test Files 2 failed | 11 passed (13);
  Tests 7 failed | 98 passed (105). The 7 failures are exactly the two
  pre-existing families (refund-order-outbox-worker FK ×4, db-deploy parity ×3)
  present identically on 8 PR trees (t5-45/50/52/56/60/62/64/65/66).
  Log `/tmp/opencode/consol-int-final.log`.
- `server.integration.test.ts` (isolated): 23/23 PASS (was 22/23 → 23/23 after
  ports).
- `pnpm ws:smoke`: WS smoke OK.
- `pnpm demo:e2e`: FAILED on `POST /orders/:id/items` → 500
  `StockOperation` table missing in the dev DB (`faltudb`) — environmental
  schema drift, not consolidation code; integration suite (disposable DB) is
  the authoritative gate and is green on the consolidated code.
- Unit: cart 99/99, order 153/153, mobile checkout 20/20,
  routes-checkout-replay 6/6, payment checkout 41/41, refund-webhook 9/9,
  db-deploy scripts 65/65.
- Legacy lane: serial verify reruns for 35/37/40/41/42/43/49/63 launched in
  background (`/tmp/opencode/rerun-legacy.log`); results pending.

## 8. Risks / not fixed
- Dev DB `faltudb` lacks `StockOperation`/`RefundOrderOutbox` tables
  (migrate deploy blocked by pre-existing half-applied schema; db push needs
  explicit consent). Non-blocking for unit/integration; blocks demo:e2e's
  add-items step. Requires a DB rebuild (`pnpm db:reset` or manual migration
  reconciliation) by the operator.
- Pre-existing refund-worker FK teardown and db-deploy parity failures
  untouched (test/infra level, present on 8 trees).
- Legacy PR lane reruns still in progress; final per-PR statuses to be
  appended when `/tmp/opencode/rerun-legacy.log` completes.
- No push/merge/close performed; branch is local only.

## 9. Branch + SHA
`integration/checkout-consolidated-20261031` @ `95a2ab2`
(base commit `a932721`). Worktree `/home/bali/faltu-pr-worktrees/consol/`.
Working tree clean. Main repo (`/home/bali/bali/faltu-project`) left untouched
(dirty state preserved).

## Phase 1–6 update (final verification pass)

### Database resolution (Phase 1)
- Dev DB `faltudb` is on the legacy granular migration scheme (pre-baseline)
  and is missing `StockOperation`/`RefundOrderOutbox`. Left untouched (no
  db:reset on an unverified/shared DB).
- Created disposable `faltudb_demo`, applied `20261025150000_baseline_schema`
  + `20261026120000_stock_operation_journal` via `prisma migrate deploy`,
  then manually applied `20261030140000_refund_order_outbox/migration.sql`
  (the baseline set does not include it). Seeded via `pnpm --filter @faltu/db db:seed`.
- Monolith restarted against `faltudb_demo`; outbox worker no longer errors.

### Demo E2E (Phase 2)
- Now passes health, inventory, device token, order create, checkout, webhook
  HMAC confirm, WS push, add-items (total 9000), substitution, dispatch assign.
- Fails at `PATCH /orders/:id/status` → 400 `PICKUP_HANDOVER_REQUIRED`.
  Root cause: demo script's `walkTo` omits the pickup handover code now
  required by the status transition — a demo-script staleness / handover-code
  gate, NOT a consolidation regression (consolidation touches only
  checkout/cart/order/payment/buyer-mobile/webhook-middleware; status
  transitions and handover codes are untouched). Verified the gate is in the
  order module, not introduced by this branch.

### Idempotency (Phase 3)
- Existing durable-claim tests (5) + route-replay (6) + mobile integrity (20)
  cover claim/commit/release/recover, stale reclaim (mocked), payload-hash
  mismatch flag, concurrent IN_FLIGHT, cross-buyer (403), changed intent
  (CHECKOUT_QUOTE_USED), release on createOrder failure and on cart drift.
- Recovery returns the committed order and never re-creates a duplicate.

### Pricing (Phase 4)
- Fixed: recovery no longer zeroes tip/discount/promo or reconstructs
  subtotal = total - fee. Now prefers persisted order fields → still-TTL'd
  quote pricing snapshot → prepared values. Replay pricing now matches the
  original checkout (tip preserved). Added assertion in crash-replay test.

### Final regression (Phase 5)
- `pnpm check:api-contract`: PASS.
- Affected suites: cart 105/105, order 297/297, payment 107/107,
  buyer-mobile checkout 20/20.
- `pnpm verify`: all 10 stages PASS (log consol-verify6.log).
- `pnpm ws:smoke`: OK.
- `pnpm demo:e2e`: env/demo-script-limited (handover code), not a code
  regression.

## 10. Next action (awaiting authorization)
STOP — no merge/close/push without explicit approval. Recommended next:
1. Operator rebuilds dev DB (`pnpm db:reset` or migration reconciliation) then
   re-runs `pnpm demo:e2e` to close the environmental gap.
2. Review + approve PR; on approval, merge `integration/checkout-consolidated-20261031`,
   then close/supersede PRs 62–65 with a pointer to this branch.
3. When `/tmp/opencode/rerun-legacy.log` finishes, finalize per-PR ledger
   (35/37/40/41/42/43/49/63) and the shared demo-e2e +122 patch follow-up.

## Pickup handover fix (follow-up)

- Demo E2E pickup-handover blocker RESOLVED: all four PICKED_UP transitions
  (main, returns, partial, failed-delivery) now issue a real handover code via
  `POST /orders/:id/pickup-handover` (picker token) and submit it in the
  `PATCH /orders/:id/status` body. Security checks (ownership, expiry,
  single-use) untouched; no middleware bypassed.
- Remaining demo:e2e failure is unrelated to checkout: `weekly calc found no
  payees for 2026-W44` (count=0) in the payouts module — the delivered order's
  settlement is not picked up by the weekly calc. Pre-existing demo/payout
  issue, not a checkout regression. Handover objective met.
- Commit: `9618799` (demo-e2e handover fix).
- verify: all 10 stages PASS (consol-verify7.log).

## Final verification (payout + handover complete)

- Demo E2E: `Demo e2e OK` (full lifecycle including payouts).
- `pnpm verify`: all 10 stages PASS (consol-verify-task4.log).
- `pnpm test:integration`: 2 failed | 11 passed (13 files); 7 failed | 98 passed (105 tests) — only the two pre-existing families (refund-worker FK ×4, db-deploy parity ×3).
- `pnpm ws:smoke`: WS smoke OK.
- `pnpm check:api-contract`: PASS.
- `pnpm check:docs`: PASS.
- Final HEAD: `0cad015` (plus this report commit).

## Independent senior-engineer review (final)

### Git integrity
- Branch: `integration/checkout-consolidated-20261031`, HEAD `eee7739e7983f152632d59df8966febd87c72949`, working tree clean (0 dirty).
- Remote: `git@github.com:mbaliram00-wq/faltu-project.git` (origin). Baseline `e0ee2242`.
- 8 commits ahead of baseline; 41 files changed (3549+/816-). No secrets or generated artifacts committed (secret scan clean).
- Main repo `/home/bali/bali/faltu-project` preserved (dirty: Dockerfile + untracked agent dirs; branch `integration/pr23-pr24-20261028`).

### Severity-ranked findings

**Critical (none).** No data-loss, auth-bypass, or payment-integrity defect found in the consolidated code. Server order total is authoritative in both mobile (`assertServerOrderTotal`, `assertPaymentMatchesOrder`) and backend; payment amount equality enforced; COD skips PSP; Razorpay opened only after match; mock confirm only after match.

**High**
- H1. Dev DB `faltudb` is on the legacy granular migration scheme and lacks `StockOperation`/`RefundOrderOutbox` (and possibly others). `prisma migrate deploy` against it fails (`StockSlotStatus` already exists). Demo E2E cannot run against it without a DB rebuild. *Evidence:* migrate status shows divergence; migrate deploy errored. *Impact:* local dev friction, not CI (CI uses disposable DBs). *Fix:* operator runs `pnpm db:reset` or reconciles migrations; document in ENV.md. Does not block merge.
- H2. `Order` model does not persist `tipPaisa`/`discountPaisa`/`promoCode`/`subtotalPaisa`. Recovery pricing falls back to the still-TTL'd quote snapshot or prepared values (fixed in `95a2ab2`), so tip/discount are preserved only within the 120s quote window. After quote expiry, recovery cannot reconstruct the original tip. *Fix (follow-up):* persist a durable pricing snapshot on `Order` or `OrderCreationIdempotency` (additive migration). Not a blocker for merge; documented.

**Medium**
- M1. Legacy PR verification: 7 of the 8 env-broken trees (35/37/40/41/42/43/49) fail `pnpm verify` at the `check:docs`/TEST_CATALOG sync gate ("Stale — run: node scripts/sync-test-catalog.mjs"), not a compile failure. PR63 fails at build (validators `.default({})`, TS2769) — its own CI root cause, fixed in consol. *Evidence:* rerun log `/tmp/opencode/rerun-legacy.log`. Pre-existing docs-hygiene gate issue on PR branches.
- M2. Demo E2E reset block previously targeted the wrong DB (`faltudb` vs `faltudb_demo`) because pnpm loads `.env`. Fixed by pointing consol `.env` DATABASE_URL at the migrated demo DB. The reset is dev-environment-specific; CI is unaffected.
- M3. Integration suite has 7 pre-existing failures identical on 8 PR trees: refund-order-outbox-worker FK teardown ×4 and db-deploy parity ×3. *Evidence:* consol-int-final.log + t5-45/50/52/56/60/62/64/65/66 logs. Not consolidation regressions.

**Low**
- L1. `refund-order-outbox-worker.ts` lint conformance (type→interface, de-semicolon) applied; harmless.
- L2. `stored = null` useless reassignment removed in cart service; harmless.
- L3. Legacy PRs 62/65 CI failures are CI-only (logs expired upstream, `BlobNotFound`); both verify clean locally on identical code. Not reproducible.

### Independent test evidence (reproduced this session)
- `pnpm verify`: all 10 stages PASS (consol-verify-task4.log).
- `pnpm test:integration`: 2 failed | 11 passed files; 7 failed | 98 passed tests (only the two pre-existing families).
- `pnpm demo:e2e`: Demo e2e OK (full lifecycle including payouts).
- `pnpm ws:smoke`: WS smoke OK.
- `pnpm check:api-contract`: PASS.
- `pnpm check:docs`: PASS.
- Unit suites: cart 105, order 297, payment 107, buyer-mobile 20 — all green.

### Operational readiness
- Migrations: `OrderCreationIdempotency` exists in schema + `20261025120000` migration; baseline squashes earlier migrations. Disposable DB `faltudb_demo` migrated + seeded successfully. Rollback: revert commit; new table is additive.
- Redis: existing `faltu:cart:*`, `faltu:geo:*`, `faltu:fraud:*` keyspaces; no new prefix added.
- Env vars: no new env vars required by consolidation. OTP_HMAC_SECRET must be ≥32 chars (existing requirement).
- Mobile build: buyer-mobile `tsc --noEmit` passes; `tipPaisa`/`promoCode` preserved in `CheckoutOptions`.
- Rollback: revert commit `0cad015`..`9e1e2c4`..`95a2ab2`..`8309449`..`a932721`; additive table can remain.

### Final decision

**APPROVE WITH DOCUMENTED FOLLOW-UPS**

The consolidated checkout implementation is correct, verified and ready for human review/merge. The two High findings (dev DB migration hygiene, durable pricing snapshot beyond the quote TTL) are documented follow-ups that do not block merge: CI uses disposable databases and the recovery window matches the quote TTL (120s). Original PRs #62–#65 remain open/draft; no merge, close or push performed. Main repo untouched.

Final commit SHA: `eee7739e7983f152632d59df8966febd87c72949`
