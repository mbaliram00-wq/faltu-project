# Architecture audit execution — 2026-11-14

**Status:** Partial execution — source changes and tests authored on an isolated review branch; release gates and runtime verification remain blocked.
**Repository:** `mbaliram00-wq/faltu-project`
**Base:** `master` at `861535b4c54b4dfb031b0ce2dca1c9e5475f7291`
**Execution branch:** `fix/architecture-city-outlet-mapping-20261114`
**Scope:** Read-only architecture diagnosis followed by additive, reviewable code/documentation changes. No production database, stock or repository settings were changed.

## Executive result

The modular-monolith-first architecture remains the correct choice. The executed code phase targets a concrete multi-city correctness gap: non-default outlets lacked an authoritative city association for hours and SLA resolution. The change adds a nullable `Store.citySlug`, an additive migration and an admin-only update path. Legacy default-store mappings remain intact.

This does **not** complete Bihar launch readiness. No Patna, Gaya, Dhanbad or other city operating values have been invented. A Bihar city must be configured only after its fees, free-delivery threshold, hours, timezone, SLA, radius and real launch outlets/coordinates are confirmed.

## Phase status

| Phase | Result | Evidence / blocker |
|---|---|---|
| P0 — Protect `master` | **Blocked: owner action** | Branch API still reports `protected=false`. Private-repository rulesets endpoint returned GitHub's plan-related 403; the available connector has no branch-protection write action. Issue [#154](https://github.com/mbaliram00-wq/faltu-project/issues/154) tracks the work. Keep the repository private; do not make it public as a shortcut. |
| P0 — Restore CI | **Blocked: owner action** | Latest inspected master CI run [#1833](https://github.com/mbaliram00-wq/faltu-project/actions/runs/43453968879) has gate, integration, Docker and required aggregate jobs failing with `runner_id=0`, empty runner names and zero steps. No project command ran. Issue [#54](https://github.com/mbaliram00-wq/faltu-project/issues/54) tracks account/repository Actions policy, hosted-runner availability and billing/spending checks. |
| P1 — Bihar / multi-city outlet mapping | **Implemented on branch; unverified** | Adds `Store.citySlug`, additive migration, admin geo update input, outlet-specific city resolution, fail-closed behavior for outlets without resolvable city ownership, store SLA/fulfilment lookup and outlet-centered rider candidate lookup. Tests are authored; not executed. New city provisioning remains unimplemented because the registry is limited to code-defined cities; tracked in [#228](https://github.com/mbaliram00-wq/faltu-project/issues/228). |
| P1 — Inventory reconciliation | **Verified gaps; not implemented** | Issue [#172](https://github.com/mbaliram00-wq/faltu-project/issues/172) covers incomplete open-order reservation reconciliation, add-item/substitution effect coverage and journal validation. A separate source-backed add-items idempotency defect is tracked in [#229](https://github.com/mbaliram00-wq/faltu-project/issues/229). No stock repair or production reconciliation was attempted. |
| P1 — Capacity-aware ETA | **Not executed** | Current configured city SLA and optional route ETA are not a measured prep + queue + rider-capacity promise. Baseline data and a shadow evaluation plan are still required. |
| P2 — Composition-root extraction | **Deferred** | Keep the modular monolith. Extract internal composition modules only after CI is runnable and focused integration tests can protect the existing behavior. No microservices or new infrastructure were introduced. |
| P2 — Architecture documentation | **Partially updated** | API, API contract matrix, OpenAPI, serviceability, multi-city documentation and ADR are being aligned to the new contract. |

## Additional inventory integrity findings

The current source separates order mutations and stock effects across database transactions:

- Initial `createOrder` reserves stock before the order row is created and does not pass a durable `StockOperation` key to `reserveLines`; its compensating release is best-effort and also has no operation key.
- Add-items uses the fixed `${orderId}:ADD_ITEMS` key for every call. The inventory module stores request hashes and replays a committed operation when the hash matches, but rejects a changed payload on the same key. The route has no request-scoped idempotency contract, while the service continues to update payment amount and append order lines after a successful stock replay.
- Substitution reserves the replacement, updates the order item and releases the old stock in separate steps. The per-item keys are deterministic, but order-stock reconciliation does not replay incomplete substitution legs.
- Order status and `OrderEvent` are transactional; their inventory effects commit separately. `reconcileCommittedStockEffects` replays selected terminal transitions. `reconcileStore` does not yet compare open-order demand or fully validate effect kind/hash/quantity.

These are not safe to repair by blindly changing quantities. Keep [#172](https://github.com/mbaliram00-wq/faltu-project/issues/172) and [#229](https://github.com/mbaliram00-wq/faltu-project/issues/229) open until request-scoped durable mutations and read-only reconciliation have PostgreSQL fault-injection proof. Do not auto-correct stock; physical adjustments require a verified count and audited operator action.

## Source changes on the review branch

1. `packages/db/prisma/schema.prisma` — nullable `Store.citySlug` plus index; new Store rows default to Bihar state, without rewriting existing rows.
2. `packages/db/prisma/migrations-baseline/20261114120000_store_city_slug/migration.sql` — additive nullable column and index; no destructive changes or data backfill.
3. `packages/modules/config/src/service.ts` — validates an explicit city slug against configured cities; store-specific probes resolve city from the outlet; unknown city or incomplete explicit outlet location fails closed.
4. `packages/modules/config/src/routes.ts` — admin-only store geo update accepts optional city slug.
5. `apps/backend/monolith/src/server.ts` — store fulfilment metadata and SLA resolve explicit outlet city; fulfilment mapping uses a 30-second batch cache.
6. `packages/modules/dispatch/src/service.ts` — rider GPS candidate lookup is centered on the actual order outlet when present, with legacy anchor fallback.
7. Tests authored in `packages/modules/config/src/config.test.ts` and `packages/modules/dispatch/src/offers.test.ts`.
8. Proposed [ADR-047](../adr/047-explicit-store-city-association.md).

## Safety and rollout constraints

- The schema change is additive and nullable. Existing rows remain `citySlug = null`; no city is inferred from `state`, free-text address or rough coordinates.
- Admins must verify the outlet's city configuration and exact coordinates before setting `citySlug`.
- An outlet must resolve an explicit city or its legacy city-default association to be serviceable. An unknown city slug or a mapped outlet without coordinates is not allowed to fall back to a different default city.
- After any outlet coordinate/radius/city mapping update, the coverage index remains on the full-scan path until rebuilt.
- Do not run this migration against production or enable a city until the exact PR head has passed migration, integration and checkout verification.
- No auto-correction of inventory is permitted. Any physical stock adjustment requires a verified count and operator/reviewer audit.

## Required verification before merge

1. Resolve GitHub hosted-runner allocation and run the complete `pnpm verify` gate on the exact PR head.
2. Run guarded PostgreSQL/Redis integration, including Prisma generate/migration-chain checks.
3. Add or execute a PostgreSQL-backed serviceability integration scenario with two outlets in different cities, plus missing/unknown city mapping cases.
4. Verify `POST /cart/quote` and `POST /cart/checkout` revalidate the correct outlet city and buyer pin.
5. Rebuild the serviceability index in a disposable environment and verify dirty-marker fallback.
6. Validate admin authorization for `PATCH /config/stores/:storeId/geo`.
7. Keep #54, #154, #172, #173, #228 and #229 open until their explicit acceptance criteria pass.

## Owner actions outside this code change

- **GitHub owner:** inspect account/org Actions billing, spending caps, hosted runner availability and repository Actions policy; restore a real runner. Enable eligible private-repository branch protection after the plan/access issue is resolved. Add required status checks only after their exact successful contexts are observed.
- **Product / operations:** confirm which Bihar launch city and outlets are in scope, then provide actual city hours, fees, SLA, radius, timezone, store coordinates and service capacity. Issue [#228](https://github.com/mbaliram00-wq/faltu-project/issues/228) tracks durable city provisioning; issue [#173](https://github.com/mbaliram00-wq/faltu-project/issues/173) tracks city/vertical-calibrated serviceability and ETA measurement. The current surge timezone/citywide demand path still has Gurgaon assumptions.
- **Inventory owner:** complete issue #172 and fix request-scoped add-items idempotency in #229 with PostgreSQL fault-injection proof before building automatic reconciliation or repairs.

## Verification honesty

No local checkout, dependency install, Prisma generation, migration execution, test, build, staging request or device run was performed in this execution. GitHub Actions has not allocated a runner, so authored tests are **unexecuted**, not passing or failing. The changes remain on the feature branch and are not merged to `master`.
