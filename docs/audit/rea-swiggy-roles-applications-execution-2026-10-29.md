# REA execution: Swiggy roles and Faltu applications

**Status:** Partial — execution plan and verification checklist
**Date:** 2026-10-29
**Scope:** Faltu restaurant food delivery + grocery/quick commerce only.
**Evidence policy:** Swiggy public client behavior and static artifacts only. Private backend schemas, dispatch algorithms, and complete authorization policies are unknown unless independently documented.

## Repository inspection

- GitHub access verified; repository `mbaliram00-wq/faltu-project`, default branch `master`.
- Faltu architecture is a TypeScript/Express modular monolith with PostgreSQL (Prisma), Redis, and a WebSocket gateway.
- Current repository includes buyer, restaurant/partner, dark-store, rider, support, and admin web/mobile surfaces; several mobile surfaces are explicitly shells in `docs/IMPLEMENTATION_STATUS.md`.
- Existing role helpers and access policy exist: `packages/utils/src/auth.ts`, `packages/modules/order/src/access.ts`, `packages/modules/inventory/src/routes.ts`.
- Existing E2E test plan records buyer-to-order ownership probes, rider-assignment scoping, and grocery/food journeys in `docs/research/swiggy-ecosystem/E2E_TEST_PLAN.md`.
- This execution did not run local commands, a live backend, or a device build. GitHub source inspection is not a substitute for `pnpm verify`.

## Role-to-application map

| Actor | Application/workflow | Authorization boundary |
|---|---|---|
| Buyer | buyer-web / buyer-mobile | Own profile, cart, order, payment, return and support data |
| Restaurant owner/partner | restaurant-web / partner surface | Database-confirmed ownership of allowed outlets; no cross-partner access |
| Kitchen | restaurant operations | Assigned restaurant orders; food prep states only |
| Picker/packer | dark-store workflows | Assigned store and picking/packing actions only |
| Rider | delivery-app / rider surface | Assigned offers/orders only; no other rider location or delivery transitions |
| Store manager | store operations | Active staff membership + scoped store actions |
| Support | support-web | Scoped cases/orders; refunds require policy gate + linked case as applicable |
| Finance | settlement/reporting workflows | Read/write financial scope only, with audit trail |
| Admin/operations | admin-web | Privileged intervention, audited; delivery proof cannot be bypassed through generic status mutation |

## Findings and status

### Already present in inspected code (do not duplicate without new evidence)

- `canRequestTransition` contains actor-specific transition target sets in `packages/modules/order/src/access.ts`.
- Rider delivery transition ownership is modelled by `riderOwnsAssignment`.
- Partner order access uses `canAccessOrderSecure`, including database confirmation of Store.partnerId.
- Inventory operations use `canManageStore` in `packages/modules/inventory/src/routes.ts`, checking partner ownership from the database and staff mapping for manager/supplier.
- Repository E2E plan records rider queue scoping and non-assigned rider denial.

### Remaining verification / likely gaps

1. Verify every mounted route has auth + action-level authorization and relevant ownership/store constraints; do not assume unit-level access helpers are wired correctly into all routes.
2. Inspect `canAccessOrderSecure` legacy behavior: the current implementation allows a store-scoped role when no Staff rows exist for that user. Prove the fallback is restricted to known legacy identities/seeds or remove it safely with migration/fixture evidence. Do not make an untested blanket change.
3. Confirm generic status mutation calls `canRequestTransition`, secure order access, rider assignment check, delivery-proof enforcement, and order-version CAS in the correct sequence.
4. Confirm all inventory read and mutation endpoints call store authorization, including product-level stock, adjustment/report, reserve/promote/consume/release operations and any alternate mounts.
5. Add negative tests for cross-partner/cross-store, inactive staff, buyer-vs-buyer, rider-vs-rider, wrong lifecycle role, and support refund without eligible case.
6. Verify route inventory against OpenAPI/API contract and document routes absent from the contract by existing policy.
7. Run `pnpm verify`, `pnpm test:integration`, `pnpm demo:e2e` with the documented dedicated test database and required services. Run mobile build/on-device tests separately for each real app; never infer a device pass from source code.

## Acceptance criteria

- Every protected mounted endpoint has a named rule and deny-case test.
- Cross-tenant resource requests are denied without leaking resource existence where existing API policy expects 404.
- A rider cannot change another rider's order; generic status mutation cannot bypass delivery proof.
- Store staff require active store authorization, unless an explicitly documented and bounded legacy migration exception applies.
- Support refund gate, refund ledger and case lifecycle remain intact.
- `pnpm verify`, PG/Redis integration tests and food/grocery critical journeys pass; any failures are reported with exact command/output.
- Changes are reviewed via a pull request; don't merge just because docs or unit tests pass.

## Faltu implementation order

**P0:** Route-by-role audit; secure order transition wiring; inventory scope regression tests; refund/support access regression tests.

**P1:** Food and grocery workflow edge cases, offline/retry, dispatch reassignment, partial picking and refund integrity; mobile UI states after terminal order status.

**P2:** Only then consider partner KYC, push UX improvements or other Swiggy-inspired features after compliance, cost and unit economics review.

## Out of scope

Dineout/table booking, train food, travel, B2B distribution, separate value-tier apps, speculative Swiggy microservice architecture, private API probing, and proprietary code/branding.

## Execution update — 2026-10-29

The initial REA plan and audit issues have been created. During further code inspection, one concrete verification target was confirmed:

- `packages/modules/order/src/access.ts` → `canAccessOrderSecure`: when the authenticated role is in `STORE_SCOPED_ROLES`, the function reads Staff rows; when none exist, it returns `true` and relies on the JWT `storeId` match from `canAccessOrder`. This legacy fallback needs proof that it is bounded to specific legacy/test identities. Do not blanket-remove it without verifying OTP staff assignment, seed fixtures and existing integration behavior.
- Order route `PATCH /:id/status` already calls `canRequestTransition` and has a rider-assignment fail-closed check, and the code documents a separate delivery-proof endpoint. Next verification must prove the remaining sequence and tests rather than duplicate this behavior.
- Inventory `canManageStore` checks partner store ownership from DB and checks active Staff membership for manager/supplier; the inspected inventory routes invoke it for key operations. Audit all remaining routes/alternate mounts before concluding coverage.
- Current open PRs #23 and #24 are related but this review did not merge them or rerun their failing CI. Their CI runs at inspected commits had failure conclusions; fetch job logs and resolve them before relying on those changes.
- GitHub connector cannot execute local `pnpm verify`, Postgres/Redis integration, Android builds or physical-device flows. Those remain mandatory external verification.


## Execution update — CI catalog blocker addressed

- Prior CI run [40794623944](https://github.com/mbaliram00-wq/faltu-project/actions/runs/40794623944) failed only at the docs gate with `TEST_CATALOG.md is stale — run: node scripts/sync-test-catalog.mjs`; API contract and environment documentation checks in that log passed.
- Updated the generated catalog date to 2026-10-29 on this branch in commit `258f8751b5fd7b75f19aa5ad9e051e00ab62dd71`. **This date-only correction is not a substitute for running the generator** and does not establish that the generated tables match the test tree.
- Opened issue [#29](https://github.com/mbaliram00-wq/faltu-project/issues/29) to run the prescribed generator in a checkout and review the output.
- New CI run [40800414388](https://github.com/mbaliram00-wq/faltu-project/actions/runs/40800414388) was in progress at inspection time. Its result is not yet known.
- The GitHub connector can inspect and write source files but cannot execute `pnpm verify`, Postgres/Redis integration tests, Android builds or physical-device tests. No test pass is claimed.

## Further source-level correction needed

The older [AUTHORIZATION.md](../AUTHORIZATION.md) describes inventory reads as available to any JWT and generic order status as owner-or-admin; current code has changed. For example, `packages/modules/inventory/src/routes.ts` calls database-backed `canManageStore` for store inventory, and `packages/modules/order/src/access.ts` has actor-specific transition allow-lists and rider-assignment helpers. Do not bulk-rewrite the guide until all mounted routes and live integration tests have been checked. The route-by-role matrix should be generated from mounted handlers and accompanied by current deny-case evidence.


## Execution update — authorization fixes prepared, verification pending

- **P1 order disclosure fixed in source:** `PATCH /orders/:id/status` previously returned the existing order on a same-status idempotent replay before checking rider assignment. Rider requests intentionally bypass the normal store-based order check, so this ordering could disclose an order to an unassigned rider who knew its ID and status. The assignment check now runs before the replay return. A route-level regression was added in `packages/modules/order/src/routes.status-idempotent.test.ts`.
- **P1 delivery-proof bypass fixed in source:** `canRequestTransition` previously allowed a manager to transition an in-transit order directly to `DELIVERED` through `PATCH /orders/:id/status`. That generic path does not verify delivery proof; the dedicated proof route does. Managers can no longer use generic status mutation for `PICKED_UP`, `IN_TRANSIT`, or `DELIVERED`. Added unit and route-level regression coverage. Rider proof flow remains the intended path.
- **Store staff helper hardened:** `canAccessOrderSecure` now requires an active Staff row for the order's store; an empty mapping no longer inherits authorization from the JWT `storeId` claim. Regression coverage now includes missing and cross-store staff mappings in `packages/modules/order/src/access-secure.test.ts`. The global `accountStatusGuard` also checks active staff, but the helper is kept fail-closed as defense in depth.
- **CI documentation blocker fixed in source:** corrected the relative link to `docs/AUTHORIZATION.md` in this audit document. Run 40800446149 failed the docs gate on that broken link; the test-catalog freshness check passed in that same run.
- **Initial payout finding (superseded by the execution updates below):** the initial audit found `POST /payouts/payout` allowed admin and support and accepted a caller-supplied PSP destination. The current branch narrows the route to admin and rejects caller-supplied `razorpayFundAccountId`; verified beneficiary mapping remains a release blocker tracked in issue #31.
- **Role provisioning caveat:** dark-store recommendations accept `admin` and `ops`. `ops` is present in the monolith's `ALLOW_ROLES` and policy matrix, so it is not unknown to the backend; however, the standard OTP flow does not grant roles, and the audit did not find a supported self-service or admin role-provisioning workflow for `ops`. Document the trusted provisioning path and add tests before treating it as generally available.

**Verification status:** source changes are committed to the audit branch, but the new route tests and `pnpm verify` have not been executed from this connector. Do not treat the fixes as verified or merge until CI runs on the latest PR head and the focused tests pass.

## Execution update — payout and role taxonomy follow-up

- **Payout privilege narrowed:** `POST /payouts/payout` now requires `admin`; support can still view settlement/reconciliation information but cannot trigger a transfer.
- **Settlement recipient integrity hardened:** when `settlementId` is present, the service rejects conflicting caller-supplied `payeeId` or `payeeType` with 409 `PAYOUT_PAYEE_MISMATCH`, before creating a payout or calling the PSP. A regression test was added.
- **Verification remains pending:** the repository connector can commit source and test changes but cannot execute Vitest, `pnpm verify`, Postgres/Redis integration tests or PSP sandbox flows. Do not describe the added regression as passing until CI executes it.
- **Still release-blocking:** `accountSnapshot.razorpayFundAccountId` is caller-supplied and the current schema inspection did not establish a verified server-side beneficiary mapping. Real payout enablement must remain blocked until a trusted beneficiary/fund-account record is used and covered by tests.
- **Role taxonomy:** `ops` is accepted by the monolith allowlist and policy matrix and by dark-store recommendations. OTP role selection only constrains sign-in to the existing database role; it does not provision `ops`. The trusted provisioning/lifecycle path remains undocumented.

## Additional fail-closed mitigation — unverified payout destinations

- **Caller-supplied PSP destination blocked:** payout service now rejects any `accountSnapshot.razorpayFundAccountId` with 409 `PAYOUT_DESTINATION_UNVERIFIED` before payout-row creation. The previous tests that expected arbitrary caller-supplied fund accounts to trigger Razorpay were replaced with negative tests asserting no ledger row, settlement update, or PSP call occurs.
- **Production consequence:** live PSP payout initiation is intentionally unavailable until a verified server-side beneficiary registry and lifecycle are implemented. This is safer than trusting a raw provider fund-account ID in the request.
- **Verification pending:** CI/test commands are still not available through this GitHub connector; the new regression tests have not been executed here.


## Dispatch GPS authorization follow-up — 2026-10-29

- `GET /dispatch/loads` scopes partner/manager rider IDs and active-load counts to the caller's trusted store scope; missing store scope returns an empty list rather than the global demo pool.
- `GET /dispatch/locations` now derives partner/manager-visible riders from active dispatch assignments at their store. Admin/support remain the global operations roles; riders receive only their own location.
- `GET /dispatch/location/:riderId` now checks for an active assignment at the caller's store for partner/manager requests. Buyer access remains assignment-to-buyer's-order scoped; rider self-access remains unchanged.
- `GET /dispatch/assignments/:orderId` uses order ownership, rider assignment, persisted partner ownership, or active manager membership; denied access returns not-found to avoid confirming assignment existence.
- Delivery-proof source review: OTP challenge and proof submission require an `IN_TRANSIT` or `RE_ATTEMPT` order; OTP challenges expire and lock after repeated failures; proof type is policy-enforced for COD/high-value orders; photo evidence must be server-stored and associated with the same order. Generic manager status mutation is already blocked from manufacturing pickup/transit/delivery completion.
- **Verification:** CI run `40857268890` failed on the rider-load test fixture, not on a reported runtime authorization assertion. The fixture was corrected in commit `f02d4aee945905bfdfca61033da0c6360279acee`; CI run `40858578695` is in progress. Keep PR #36 unmerged until the latest full gate passes. This is a source-level review, not a claim that the tests have passed.


## Ops role and application-surface follow-up — 2026-10-29

### Source facts

- packages/modules/darkstore/src/routes.ts: GET /recommendations requires authentication and permits admin/ops only.
- packages/modules/map-match/src/routes.ts: the status, rider-track, track-detail and replay handlers permit admin/ops only. The current access is global, not store-scoped.
- packages/modules/dispatch/src/routes.ts: GET /queue permits admin, partner, manager, support, and rider; the general ops role is currently denied. This is documented as current behavior, not an endorsement that the product policy is correct. Resolve the role-to-dispatch scope decision before changing the allowlist.
- apps/backend/ws-gateway/src/gateway.ts: admin/ops/support are the only global ops:orders and ops:fleet readers. The scoped order allowlist (manager, picker, kitchen, partner, supplier) requires a server-issued storeId and only receives events whose payload storeId matches. The legacy `store` role is denied shared order events because it is not covered by the canonical DB-backed Staff assignment guard and current login does not issue it a validated store scope. The packer role was deliberately not added; unknown shared channels fail closed, and manager was removed from global fleet GPS access.
- apps/backend/monolith/src/order-reactions.ts and the order-substitution notifier now include the server-derived order.storeId in opsData. Gateway fan-out filters those events for store-scoped recipients. This mitigates the previously identified cross-store order metadata exposure on this branch; latest-head CI is still required before calling it verified.
- /auth/dev-login is only enabled when a non-production environment is explicitly opted in, and it rejects a requested role that differs from the database row. OTP acceptRoles also constrains login; neither mechanism provisions privileges. PATCH /me accepts only display name and email. A supported production role-provisioning workflow for ops/finance was not found in the inspected routes.

### Changes on this branch

- Added route-level deny/allow tests for dark-store recommendations and map-match operations.
- Added an explicit dispatch test documenting the current ops denial while leaving the product authorization decision open.
- Added an explicit WebSocket test for the stored ops role and updated the generated test catalog.
- Implemented store-scoped WebSocket order-event fan-out, attached server-derived storeId to status/substitution events, and narrowed global fleet GPS to admin/ops/support.
- Expanded gateway regression coverage for cross-store/missing-scope events, store-scoped manager behavior, and global ops access; updated the trusted-provisioning and scoped surface matrix in docs/AUTHORIZATION.md.

### Remaining work and verification

1. Verify the new store-scope filtering in CI and add cross-store tests for every producer of ops:orders; future producers must include a server-derived storeId or their events will be withheld from store-scoped clients.
2. Confirm all partner/store consoles preserve live refresh through existing subscribe names and their polling/reconciliation fallback. Decide separately whether manager/store roles need store-scoped rider GPS.
3. Decide whether ops should have global or scoped dispatch-queue access. Keep the current explicit denial until permission and data scope are agreed.
4. Implement a trusted, audited lifecycle for internal ops/finance role assignment before granting these roles to production users.
5. Finish the mounted-route × role × resource matrix and verify each sensitive route with cross-store and wrong-role deny cases. CI is the verification source; this connector cannot run local pnpm verify, Postgres/Redis integration tests or device tests.


### Legacy `store` WebSocket scope hardening — 2026-10-30

- The initial gateway change allowed legacy `store` sessions with any session `storeId` claim onto `ops:orders`. Source inspection confirmed `store` is in `ALLOW_ROLES`, but it is not in `STORE_SCOPED_ROLES`; `staffRowsFor` and `accountStatusGuard` therefore do not verify an active Staff assignment for that role. Current OTP/dev-login issuance also does not attach a database-verified `storeId` for role `store`.
- Narrowed the shared WebSocket order allowlist to roles whose scope can be validated by the current auth model. Added regression coverage using a `store` session carrying a `storeId` claim to prove it receives no shared order events.
- The `store` role can still use its own `user:{sub}` channel. Shared order events stay disabled until a canonical database-backed role/store assignment exists. This is a fail-closed compatibility decision; do not re-enable based on a client claim alone.
