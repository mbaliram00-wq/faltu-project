# Faltu architecture priority execution — 2026-11-23

**Status:** Partial — GitHub source edits on an unmerged draft branch; no passing exact-head runtime evidence.

**Base:** `master` at `3356a310f8e7bfc46bbd8db6160c1d8516deafba`.
**Branch:** `fix/p0-direct-order-gates-atomic-20261123`.
**Scope:** Grocery/quick commerce and restaurant delivery only. Existing Express modular monolith retained.
**Evidence classification:** Source-observed changes are not executed test results. No production money, order, stock or configuration data touched.

## Phase 0: Checkout/order integrity (source change on this branch)

1. **Live direct-order safety:** `packages/modules/order/src/routes.ts` now rejects non-buyer/non-admin creation, incomplete delivery pins, missing production `Idempotency-Key`, and absent production city/pricing policy wiring before calling inventory/order code. The legacy `POST /orders` route remains; production online payment remains disabled.
2. **City fee/serviceability:** The monolith injects the existing `resolveDirectOrderPricing` resolver, using the persisted store-city association, configured city fee/threshold, surge, and the cart's actual `assertCheckoutAllowed` policy. The original request cannot override any of these values. The resolver separately refuses a missing production delivery pin.
3. **Order/idempotency atomicity:** After a claim is acquired, `service.createOrder` now receives `{key,payloadHash}`. Its existing repository path atomically inserts `Order` and links the claim within one PostgreSQL transaction. The independent route-level post-insert `commitOrderCreationIdempotency` call is no longer used. After stock/order creation starts, errors preserve the keyed claim rather than assuming a lost acknowledgment proves rollback.
4. **Tests authored:** Added production partial-pin/missing-resolver refusals in `routes.create-policy.test.ts`, and the missing-production-pin quote test in `direct-order-pricing.test.ts`. Existing repository PostgreSQL atomic-claim tests remain relevant.

**Residual P0 verification:** Confirm real HTTP request through composition root, happy-path COD for both fulfilment types, replay after lost response, same-key concurrent requests, stale-claim reclaim and actual inventory journal behavior. A keyed stock reservation can still remain orphaned after definitive transaction rollback; do not implement a blanket catch/release. Use journal-scoped reconciliation and fault-injection against a disposable PostgreSQL database. This item is NOT closed.

## Phase 1: CI and merge governance (BLOCKED: owner/runner)

- The exact base head's CI, Security, Mobile CI and Android APK workflows failed before runner allocation (`runner_id: 0`, no executed steps); this is neither a code-test failure nor a passing run.
- [Issue #54](https://github.com/mbaliram00-wq/faltu-project/issues/54): Owner/DevOps must restore job allocation.
- [Issue #154](https://github.com/mbaliram00-wq/faltu-project/issues/154): Owner must protect `master`; GitHub reports `protected=false`.
- No ruleset changes, required-check bypass or direct master push performed.

## Phase 2: Bihar fulfilment and device acceptance (OPEN)

- Current `server.ts` still provides demo rider pool, a Gurgaon dispatch anchor and a Gurgaon surge-timezone seed. These must be replaced by approved, store-scoped, verified rider and city configuration. Do not invent Bihar operating coordinates.
- Verify restaurant/food (no grocery stock reserve) and grocery/picker (real stock) independently. Test zero riders, stale GPS, offline, no serviceability, outlet pause/closure, reservation exhaustion, reassignment and proof of delivery.
- Run all five retained Android builds plus actual device and TalkBack/offline acceptance. These were NOT executed through GitHub source access.

## Phase 3: Payments and financial reconciliation (SAFE HOLD)

- Production remains COD-only. YouPI is an explicit non-production sandbox; signed callback storage has no automatic bank/settlement authority.
- Real prepaid, refunds or payouts must not be enabled until approved bank reconciliation, immutable financial ledger, double-webhook recovery and independent payment/security/finance sign-off.

## Phase 4: Maintainability (DEFER until P0/CI is green)

- `apps/backend/monolith/src/server.ts` is oversized; split only internal composition for readability after correctness gates, not into new microservices.
- Reconcile old, stale contract prose and retire redundant app/tool workspaces only after runtime role-parity acceptance. No speculative broad deletion performed.

## Verification required on the exact final PR head

Use supported Node and pnpm from `package.json`; a dedicated disposable `TEST_DATABASE_URL` (guarded by `scripts/test-db-guard.ts`), never real/staging/working DB:

```bash
pnpm install --frozen-lockfile
pnpm check:monorepo
pnpm verify
pnpm test:integration
pnpm --filter @faltu/monolith build
pnpm --filter @faltu/modules/order build
```

Focused tests: `packages/modules/order/src/routes.create-policy.test.ts`, `apps/backend/monolith/src/direct-order-pricing.test.ts`, `packages/modules/order/src/order-create-idempotency.integration.test.ts`, `apps/backend/monolith/src/cart-quote-atomic.integration.test.ts`; add and run a real composed direct-order HTTP integration case with SQL/stock journal assertions. Re-run CI and Android workflows, then browser/device acceptance.

**Not executed during this session:** install, TypeScript/typecheck, Vitest, disposable DB, Redis, containers, native Android, staging, live PSP, branch-protection mutation. No verification success implied by adding tests or opening a PR.

## Review ownership and acceptance

| Role | Required independent review |
| --- | --- |
| Order Lifecycle | Canonical transition safety, atomic buyer/key claim and retry recovery |
| Backend & Data + Serviceability | Monolith composition wiring, store-city policy and server-owned money |
| Inventory/Commerce | HARD/SOFT journal, orphan-hold detection and compensation exactly once |
| Payments + Security | COD/prepaid boundary, webhook financial authority and tenant/role refusal |
| QA/Test Automation | Reproducible exact-head integration, crash-injection, app acceptance |
| DevOps/Repository Owner | Restore CI runner, apply branch protection and require checks |
| Product Architect | Preserve modular monolith, contribution margin and Bihar-only launch scope |

**Merge criterion:** Do not merge until exact-head unit/type/build/integration checks and independent P0 reviewer acceptance pass; CI and permission problems are not resolved by this source patch.
