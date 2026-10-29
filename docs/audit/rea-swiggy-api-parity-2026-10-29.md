# REA Swiggy API Parity — Faltu Implementation Plan

**Date:** 2026-10-29  
**Scope:** Faltu Food Delivery + Grocery / Quick Commerce only.  
**Evidence standard:** Faltu facts below are grounded in repository paths and current docs. Swiggy API URLs, payloads, private services, and internal backend contracts are not known; this is workflow/capability parity, not private endpoint cloning.

## 1. Executive summary

Faltu already implements a meaningful API spine: a modular Express monolith, domain routers under `packages/modules/*`, OTP/session authentication, catalog/cart/order/payment/inventory, dispatch, notifications, returns, support, partner/store operations, payouts/settlement, images, analytics, and a separate WebSocket gateway. Existing E2E journeys cover food, grocery, and cancellation/refund.

The highest-value REA work is therefore **contract completeness, parity gaps, and cross-role authorization**, not adding every Swiggy-shaped endpoint. In particular, align the stale API overview with the live route matrix, OpenAPI contract, implementation status, and route tests. Keep Dineout, train food, travel, B2B distribution, and unrelated Swiggy verticals out of Faltu scope.

## 2. Evidence boundary

- Primary route composition: `apps/backend/monolith/src/server.ts`.
- Module route handlers: `packages/modules/*/src/routes.ts`.
- Machine contract: `docs/openapi.yml` and `docs/openapi.json`.
- Route inventory: `docs/API_CONTRACT_MATRIX.md`.
- Contract gate: `pnpm check:api-contract`.
- Existing parity research and tests: `docs/research/swiggy-ecosystem/README.md`, `FALTU_GAP_MATRIX.md`, `E2E_TEST_PLAN.md`.
- Research explicitly states private Swiggy backend APIs were not intercepted. No private endpoints or vendor payloads are asserted here.

## 3. API capability map

| Capability (Swiggy-style user workflow) | Faltu domain / evidence | Action |
|---|---|---|
| OTP login, refresh, logout, identity | `apps/backend/monolith/src/server.ts`, API contract matrix | Test role selection, single-use refresh, revocation, cookie CSRF, deleted-account rejection |
| Buyer profile | `GET/PATCH /me`, `/auth/me` | Check contract consistency and account-deletion semantics |
| Browse restaurants/stores, menus/products, search | Catalog routes and stores handlers in monolith | Verify serviceability, open/intake state, pagination, stable filters and unavailable-item behavior |
| Cart and checkout | Cart module + payment checkout | Verify store/vertical switching never silently drops items or changes payable amount |
| Price/fees/promotions | Cart/order/payment/config modules | Return transparent item subtotal, delivery/handling/surge/tax/discount totals and cancellation policy before payment |
| Place, observe, cancel, repeat orders | Order module and order events | Enforce ownership, state transition, idempotency, stable event pagination, order history/reorder eligibility |
| Payment, webhook, refund | Payment module, refund ledger, Razorpay integration seam | Verify signed webhook replay safety, captured amount equals authoritative order total, refund retries do not double-credit |
| Store acceptance, prep, menu availability, outlet reports | Store/partner routes in monolith | Verify tenant scoping for partner, manager and staff across every route |
| Grocery picking, stock, substitutions | Inventory/order/dark-store modules | Test concurrent last-unit checkout, short-pick, substitution window, expiry/damage and partial refund ledger |
| Rider offers, active route, proof-of-delivery, COD | Dispatch, delivery proof and COD endpoints | Require assigned rider, enforce proof/PIN, idempotent COD collection, offline reconciliation |
| Notifications and live tracking | Notification module + `apps/backend/ws-gateway` | Check channel preference, device token ownership, own-channel subscription, reconnect/resume and event dedupe |
| Returns and support | Returns/support modules | Verify buyer/order binding, state transitions, dispute evidence, support-gated refunds and PII isolation |
| Partner/rider settlement | Payout-settlement module | Test beneficiary binding, role-gated operations, immutable ledger and reconciliation mismatch states |
| Operational health and audit | `/health`, `/healthz`, `/readyz`, `/metrics`, ops routes | Ensure metrics/admin feeds have deployment-level and role-level protection appropriate to exposure |

## 4. Prioritized gap plan

### P0 — contract truth and access safety
1. Reconcile stale `docs/API.md` stage/scope text with the actual current route matrix and server mounts. Treat handlers + validators as live truth; do not delete legitimate live endpoints to match stale prose.
2. For each exposed route family, test the access matrix: anonymous, buyer owner, unrelated buyer, restaurant owner, unrelated partner, assigned/unassigned rider, support, admin, inactive/unassigned staff. Assert response **and no DB mutation on denial**.
3. Ensure OpenAPI defines method/path, auth, request/response schema, and realistic error responses for all contract routes; regenerate JSON from YAML and pass `pnpm check:api-contract`.
4. Verify checkout and refund money invariants in integer paisa; duplicate webhook and idempotency retries must result in one financial state change.
5. Check order/checkout state under retries, payment failure, late webhook, cart store switch, and inventory race.

### P1 — buyer and partner parity
1. Cart switch preview: report which items are removed and the resulting subtotal before confirming the switch; never silently alter cart value.
2. Checkout quote breakdown: item subtotal, discount, taxes, delivery/handling/surge fees, final payable amount, quote freshness/expiry and cancellation policy. Price must be recomputed server-side at checkout.
3. Search and listing contracts: stable bounded pagination; query/filter/sort validation; only show available/serviceable stores and products; make sold-out/closed states explicit.
4. Partner multi-outlet API consistency: scope every outlet operation to persisted ownership/staff assignment, not client-provided `storeId` or unverified token claims.
5. Order event/timeline contract: deterministic pagination, actor attribution, timestamps, and no cross-customer data leak.

### P2 — operational robustness
1. Rider live location: rate limits, monotonic timestamp checks, stale-location status, own-assignment access, reconnect and dedupe.
2. Notification contracts: device-token ownership and removal, preference enforcement, retries, event idempotency.
3. Grocery exception contracts: short quantity, unavailable SKU, substitution refusal, damaged/expired goods, partial-line return/refund.
4. Reconciliation endpoints and reports: role-scoped, immutable audit events, deterministic date/cursor filters, explicit mismatch states.
5. Add contract/integration probes to CI; keep demo E2E and real provider tests separate from mock-mode tests.

## 5. Acceptance criteria

- Every public OpenAPI operation resolves to a mounted implementation; every implementation declared public is documented in the route matrix.
- `pnpm check:api-contract` passes, including generated JSON/YAML path sync.
- Critical E2E journeys pass for food checkout, grocery pick/deliver, cancellation/refund, and payment webhook retry.
- Cross-tenant and cross-role probes fail closed and prove no write occurred.
- Payment/refund totals are integer paisa and ledger-idempotent.
- No fabricated Swiggy-private URLs, undocumented schemas, or production endpoint assumptions are introduced.
- This work does not broaden Faltu into dining reservations, train food, travel, or B2B distribution.

## 6. Verification commands

Run in the local checkout with required Postgres/Redis and env configured:

```bash
pnpm check:api-contract
pnpm test
pnpm test:integration
pnpm demo:e2e
pnpm verify
```

Record exact command, commit SHA, environment prerequisites and exit code. A GitHub file/branch write is not test execution. Do not describe tests as passing until logs or run status prove it.

## 7. Important distinction

“REA Swiggy APIs” means reverse-engineer observable **product workflows** and compare Faltu's implemented API contract. It does **not** mean reusing Swiggy credentials, probing authenticated production APIs, bypassing controls, or inventing private endpoints. Faltu should implement its own stable contracts for equivalent customer and operations workflows.
