# Application portfolio reduction — role-parity and release audit

**Last Updated:** 2026-11-21  
**Status:** Partial — GitHub source-only review; no local checkout, clean install, tests, CI command, database, Android build or device UAT executed.

## Scope and evidence

- Compared original `master` source at `daa5b9ac271e6fdf654f9df985ea00a987c93db2` against draft [PR #295](https://github.com/mbaliram00-wq/faltu-project/pull/295).
- Reviewed root `AGENTS.md`, workspace manifests/lockfile, app API callers, supplier routes/service/schema references, order-state ownership, existing tests, web-token tests, coverage policy, Makefile and Android workflows.
- Current proposed inventory: **7 web + 5 Expo mobile + 2 shared TypeScript app libraries**; six standalone clients removed. Monolith, WebSocket gateway and existing domain modules remain.
- Public Swiggy evidence in [../APP_PORTFOLIO.md](../APP_PORTFOLIO.md) is a product benchmark, **not** evidence of Swiggy private software topology.
- Existing automated tests and GitHub source diffs are **not** test execution. GitHub Actions runner allocation has returned zero runnable steps; see [issue #54](https://github.com/mbaliram00-wq/faltu-project/issues/54).

## P0 correction: supplier receiving must remain reachable

The original cleanup removed `apps/supplier-web`, but its `src/main.ts` calls `createReplenishment`, `listReplenishments` and `receiveReplenishment`. Review of the remaining admin/manager/dark-store/restaurant/support client entry points found **no equivalent create/receive calls**. Those APIs are mounted in `packages/modules/supplier/src/routes.ts`, and receiving is not equivalent to direct `restockInventory` or arbitrary stock adjustment.

**Correction:** restore the complete supplier-web workspace from pre-cleanup `master`, its pnpm lockfile importer, dev target (port 5181), test catalog entry, design-token coverage and app-policy floor. Keep it until a reviewed replacement provides receipt identity, retries, authorization and physical-stock reconciliation. The native `supplier-mobile` remains proposed for removal.

Existing supplier route guards distinguish **partner/admin** request creation from **admin/partner/manager/supplier** receiving. The original web UI displayed an unconditional create-request action, even for supplier-role sessions. The draft now disables it unless the authenticated role is partner/admin, and also removes the implicit demo-store fallback plus direct +10/+50 stock adjustment buttons. The server remains authoritative. Product/Auth must still validate the real session, authorization-denial and expired/removed-store behavior before release.

## Removal-to-retained-workflow matrix

| Proposed removal | Retained surface / code evidence | Important remaining acceptance work | Primary owner |
| --- | --- | --- | --- |
| `admin-mobile` | `admin-web` calls `cancelOrder`, `settleOrder`, `refundPayment`, `updateFlag`, `assignDispatch`, `resolveReturnRequest` | Verify privileged role scope, refund case authorization, confirmation, stale responses, no double payment/refund and audit event visibility | `frontend-web-engineer` + `payments-ledger-engineer`, Security review |
| `manager-mobile` | `manager-web` covers order/status, inventory restock, dispatch and local configuration | Verify store switching, tenant isolation, rejected roles, unconfirmed writes and safe error/retry states | `frontend-web-engineer` + `commerce-fulfillment-engineer` |
| `support-mobile` | `support-web` has case/return/refund actions including linked refund-case lookup | Reconcile case-first refund checks, cancellation, settlement, response retry, notification/welfare tabs and access revocation | `support-resolution-engineer` + Payments/Security |
| `supplier-mobile` | Retained `supplier-web` has supply-order, replenishment, receipt and statements screens | Confirm receiving authority, stable `receiptId`, duplicate/partial receipt recovery, offline failure and stock ledger reconciliation | `commerce-fulfillment-engineer` + Backend/Security |
| `picker-web` | `picker-mobile/src/hooks/usePicker.ts` calls `getOrderPicklist`, `setPickItemPickedQty`, `substituteOrderItem`, `suggestSubstituteCandidates`, `scanStoreBarcode` | Physical barcode scan, substitutions, partial picks, PACKED transition, offline/resume and fallback procedure for a broken device | `mobile-ux-engineer` + Fulfillment + Test Automation |
| `rider-web` | `delivery-mobile/src/useRiderData.ts` calls `acceptDispatchOffer`, `declineDispatchOffer`, `transitionOrderStatus`, `updateDispatchLocation` | Both grocery and food orders; offer expiry/races, GPS permissions and freshness, process death, COD replay, proof/handover and offline recovery | `mobile-ux-engineer` + Dispatch/Order/Payments + Test Automation |

Source method overlap is **not** behavioral parity; a retained frontend may use different authorization or state preconditions. In particular, do not replace supplier receiving with a direct stock increment, manufacture cash values, or bypass `packages/modules/order/src/state-machine.ts`.

## Integration defects corrected in the draft

- Broken/empty Make targets created by directory removal; restore `make verify` and clarify that `make clean` preserves databases and volumes.
- Android build matrices narrowed to five retained native apps; both native build workflows now explicitly provision the Android 37 toolchain and use JDK 21.
- Shared web-token test no longer reads deleted `picker-web` or `rider-web`; it includes retained `restaurant-web` and `supplier-web`.
- App-coverage test roster, policy floors and `docs/scripts/app-portfolio.test.mjs` now reflect the intended inventory.
- Agent profiles, package comments and active setup/stage references updated to point to retained clients.
- Supplier-web importer and generated test catalog entry restored; the retained supplier UI now fails closed for missing store scope, disables unauthorized request creation and removes direct restock shortcuts. No business schema, routes, money, order or inventory implementation was modified.

## Release gates — all must pass at exact final head

1. **Workspace integrity:** `pnpm install --frozen-lockfile`; `pnpm check:monorepo`; `pnpm check:docs`, including generated test catalog and agent-profile checks.
2. **Unit and builds:** `pnpm verify`, all seven retained web builds, five native app typechecks and tests, including new portfolio invariants.
3. **Integration:** guarded disposable PostgreSQL/Redis tests; supplier creation/receipt idempotency, duplicate receipts, rollback and inventory reconciliation; cross-role/cross-store refusal; money/order state unchanged.
4. **Native:** five installable debug APKs, SHA-256 artifacts, Expo/Gradle checks and physical-device scenarios for buyer, rider, picker, dark-store and restaurant partner.
5. **Browser:** retained admin, manager, support and supplier workflows with keyboard/accessibility, loading, empty, failed, expired-session, permission-denied, stale response, offline/retry and role-boundary cases.
6. **Independent security and QA:** review deletion diff for unique controls, auth policy and data exposure. Confirm startup, environment/ports, Docker and fallback runbooks. Keep PR draft until all evidence exists.

### Tools and staffing

The repository defines the specialist profiles above, plus `mobile-platform-engineer`, `test-automation-engineer` and `qa-reliability`. The profiles were **not executed as agents** in this GitHub-only session; these are ownership assignments for verification, not delegated results. The REA harness was not run (no local runtime/MCP authorization). Do not label the app portfolio as merged or released.

**Residual blockers:** Actions runner-allocation issue #54, frozen install/build/integration not executed, role-parity acceptance unverified, device/browser testing not run, and supplier web role-specific create-request affordance requiring Product/Auth review.

## Supplier console and developer workflow refinement — 2026-11-21

**GitHub source change only; no browser, Node, integration or native execution was possible here.**

- The retained supplier console previously displayed a “Supplier JWT” box even though `createApiClient({ getToken: () => null })` deliberately uses HttpOnly browser session cookies. It now invokes the existing shared OTP send/verify client for one of four server-checked staff roles (supplier, manager, partner, admin), keeps the WebSocket access token in memory, and uses cookie+CSRF logout. OTP phone and role must match the server database; the client never grants a role.
- Replenishment creation remains restricted to partner/admin; receiving remains server authorized. An extracted UI guard rejects different-store, closed, missing, invalid-quantity or unmatched pending retry receipts. A human confirmation precedes stock mutation. New receipts persist their retry ID before the HTTP request; storage-denied browsers fail closed.
- Reload, WebSocket and polling paths now request the replenishment queue; failed refresh disables subsequent UI writes rather than misreporting a stale queue as empty. Notification mark-read handlers are rebound after each render, fixing buttons that previously became inert after navigation.
- Added authored supplier OTP and receipt-gate regressions, wired the existing `scripts/eco.js` to the documented `pnpm eco` command, made `eco health` nonzero on either failed service and added a no-service fake-curl regression suite.
- Dated [Swiggy/Faltu workflow benchmark](SWIGGY_FALTU_ECOSYSTEM_REFINEMENT_2026-11-21.md) includes public sources and adopt/test/ignore priorities.

**Unverified risks:** OTP/cookie/CSRF browser topology, session revocation races, persisted receipt IDs under storage failures, supplier-role denial, refund and staff-client parity after deletion, native handoff, CI and API integration. Web/source changes cannot substitute for a verified receipt in Postgres and its exact inventory credit.

## Retained mobile workflows

Picker Alerts reads the latest 50 notifications and supports acknowledging one or all. Rider Earnings reads the authenticated rider’s welfare entries, quarterly totals and recent fees, with English and Hindi labels and an explicit retry. Browser and physical-device acceptance remain open. The retired rider web dispatch board also showed a read-only store queue. Mobile emphasizes the rider’s offers and assignments, while store operators retain their dispatch consoles.
