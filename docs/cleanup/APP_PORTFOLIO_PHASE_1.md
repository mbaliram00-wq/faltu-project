# Faltu App Portfolio Audit — Phase 1

**Date:** 2026-11-04  
**Status:** Evidence-based recommendation; no app deletion approved  
**Scope:** Application/workspace ownership, duplication risk, test protection and product fit  
**Product boundary:** Buyer grocery/quick commerce and restaurant delivery, plus the operational roles required to fulfil those orders. No dine-in, table booking or unrelated verticals.

## Executive decision

Do not merge the staff apps into one generic app and do not delete any workspace in this phase. The current repo has distinct mobile and web surfaces for buyer, restaurant, rider, picker, dark-store, manager, admin, support and supplier, plus the headless `buyer-app` and `delivery-app` packages. Several are thin, but thinness alone is not proof of zero users or safe removal.

The lowest-risk simplification is to **freeze low-evidence clients, keep one primary surface per operational role, and consolidate shared implementation below the UI**. Preserve backend authorization and role separation. No new app or microservice is recommended.

## Evidence inspected

- Root `package.json`: pnpm workspace; `pnpm verify` includes build, typecheck, unit tests with coverage, app-coverage, lint, app build, workspace, API-contract, hook-order and docs checks.
- 20 app package manifests were fetched: 9 mobile clients, 9 web clients and 2 headless domain packages.
- `docs/TEST_CATALOG.md` (updated 2026-11-03) lists tests across the active role clients. It shows meaningful buyer-mobile, picker-mobile, restaurant-mobile, admin-mobile and delivery-domain coverage; thinner test coverage for several web/support/supplier/manager/dark-store surfaces.
- `docs/scripts/check-app-coverage.mjs` currently enforces coverage floors for buyer-app, delivery-app, ws-gateway, monolith and eight web apps. It does not define per-app floors for the mobile apps.
- `.github/workflows/ci.yml` includes Expo SDK compatibility checks and an Android build matrix for all nine mobile apps.
- Existing PRs at audit time include active partner operations/permissions/settlement work (#109, #111, #112), partner push/type fixes (#108, #110), app-integrity CI (#107), SDK work (#91), delivery-proof security (#104), and rider reliability/onboarding/handover/localization work (#74, #76, #77, #78, #80). Avoid overlapping changes or treating these workflows as obsolete.

This is a source/manifests/docs audit. It does not establish install counts, release adoption, daily active staff, production usage, or operational ownership. Those facts are required before deletion.

## Portfolio decisions

| Surface | Decision | Reason / guardrail |
|---|---|---|
| buyer-mobile + buyer-web | **Keep** | Primary buyer channels for grocery and restaurant delivery. Keep checkout, payments, tracking, accessibility and offline/retry behavior protected. |
| restaurant-mobile + restaurant-web | **Keep** | Distinct restaurant order acceptance, preparation, menu and partner workflows. Active PRs are improving staff permissions, settlement and notifications. |
| delivery-mobile | **Keep / highest priority** | Rider field workflow needs native location, background tasks, camera/proof and offline recovery. Do not replace with a web app. |
| rider-web | **Keep as limited companion; freeze expansion** | Potential fallback/ops surface, but do not duplicate native rider dispatch and proof flows. Confirm actual users and release route before any retirement. |
| picker-mobile | **Keep** | Grocery picking/substitution/packing is a separately authorized floor role. Picker identity and assignment must remain server-enforced. |
| picker-web | **Keep only as controlled fallback; freeze new parity work** | Web client is thin and lightly tested. Retain until operational usage and device constraints are measured; do not move picker mutations into manager/partner clients. |
| dark-store-mobile + dark-store-web | **Keep; simplify shared workflows** | Store operations and inventory are core grocery fulfilment. Share API/state/UI primitives where truly identical, but keep role-specific screens and server permissions. |
| manager-web | **Keep as primary manager console** | Has a distinct facility-health surface and tests. Keep store-scoped manager permissions. |
| manager-mobile | **Freeze; candidate for retirement review** | Manifest and historical audit describe a thin shell with no app-specific test evidence in the current catalog. Do not delete until release, install, deep-link, auth-role and support dependencies are checked. |
| admin-web | **Keep as primary admin/ops console** | Existing ops, fleet, moderation, ads and policy surfaces. Avoid creating standalone apps for one-screen functions. |
| admin-mobile | **Keep as narrow companion; no feature-parity mandate** | Has tests and multiple screens, but should not become a second full admin console. Prefer web for dense operational workflows. |
| support-web | **Keep as primary support console** | Central support workflows are required for buyer/order/refund resolution. Keep sensitive actions permission-gated and auditable. |
| support-mobile | **Freeze; candidate for retirement review** | No clear evidence that mobile is required for support agents; verify usage and offline needs before removal. |
| supplier-web | **Keep only for live supplier receiving/replenishment** | Supplier backend routes and receipt/inventory flows are live. Supplier is an operational dependency, not a new consumer vertical. |
| supplier-mobile | **Freeze; candidate for retirement review** | Thin client and no app-specific test evidence in the current catalog. Retain backend and supplier-web; decide on mobile only after usage/release checks. |
| buyer-app + delivery-app | **Keep** | Headless domain packages with consumers in the buyer and delivery clients; not duplicate standalone products. |

## Simplification plan

### P1 — Freeze, do not delete

1. Stop adding new feature parity to manager-mobile, support-mobile and supplier-mobile until there is verified usage or a specific field requirement.
2. Do not add new standalone consoles for dispatch, finance, BI or catalog if the existing admin/partner surfaces can handle the workflow.
3. Keep rider-web and picker-web limited to proven fallback/desktop use cases; avoid duplicating native-critical capabilities.
4. Add explicit owner, target users, supported platforms and release channel to each app's documentation. Missing evidence is a discovery task, not permission to delete.

### P2 — Consolidate implementation, not authorization

1. Extract only demonstrably duplicated presentation or request/state logic into existing shared packages.
2. Keep separate role entry points, navigation and permission checks. Never infer authorization from hidden buttons or client-side role labels.
3. Keep one canonical API contract and shared types; do not introduce a new abstraction/factory unless at least two real consumers need the same behavior.
4. For grocery fulfilment, preserve the picker-only mutation boundary for picklists/substitutions and keep manager/partner views read-only for those operations.

### P3 — Strengthen quality gates

1. Establish a per-mobile-app coverage baseline from CI artifacts before setting ratcheting floors; then add floors for buyer-mobile, restaurant-mobile, delivery-mobile, picker-mobile and dark-store-mobile first.
2. Keep app build/Expo checks in CI for every shipped mobile app. A green monorepo typecheck is not a substitute for native Expo export/build checks.
3. Require at least one role-negative test for each sensitive app action (wrong store, wrong role, unassigned picker/rider, stale order, duplicate retry).
4. Keep real-device verification for camera, location/background execution, notifications, low-end Android performance and offline recovery.

## Deletion gate — all conditions required

A client may be removed only after all are true:

- No active installs/users or a documented migration plan with owner and sunset date.
- No production deep links, push targets, OAuth/app identifiers, store listing, EAS profile, release automation or support runbook depends on it.
- No unique workflow, permission, API consumer, event subscription, data export or operational fallback depends on it.
- All users have a tested replacement for the same role and device conditions.
- AuthZ tests prove the replacement preserves least privilege and store/outlet scoping.
- App package, CI matrix, docs, monitoring, secrets and deployment references are removed in one reviewed change.
- Rollback plan and post-release monitoring are documented.

Until these facts are collected, status remains **freeze / review**, not delete.

## Phase 1 exit criteria

- [ ] Product owner confirms primary client for each role.
- [ ] Release/install/adoption data collected for all nine mobile and nine web clients.
- [ ] Each app has a named maintainer and support owner.
- [ ] Open PRs affecting partner, rider, SDK and CI work are reconciled before touching those files.
- [ ] Mobile coverage baseline captured from CI and role-negative test gaps assigned.
- [ ] No app removed without passing the deletion gate above.

## Next execution slice

The next safe code task is a test/ownership gap pass for the mobile clients and thin web fallbacks, starting with the highest-risk order, inventory, location and money actions. Do not perform mass package deletion or introduce a new shared-app shell.
