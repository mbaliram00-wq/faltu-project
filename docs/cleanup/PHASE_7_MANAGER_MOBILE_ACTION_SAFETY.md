# Phase 7 — manager mobile action safety and app test gaps

**Date:** 2026-11-06  
**Baseline:** `master` at `3af82e68bb66c5eb8717d4bfdb3307550ebe604b`  
**Status:** Focused client-side fix authored; package/build/CI verification pending  
**Scope:** manager-mobile cancellation and return actions; evidence-based test-gap notes. No app retirement or backend authorization change.

## Findings

### P1 — manager-mobile cancellation was not state-gated or confirmed

- `apps/manager-mobile/App.tsx` rendered a Cancel action for every order state and called `transitionOrderStatus(..., 'CANCELLED')` directly.
- The corresponding `apps/manager-web/src/main.ts` uses an explicit six-state allow-list: `CREATED`, `PENDING_PAYMENT`, `PAYMENT_CONFIRMED`, `STORE_ACCEPTED`, `PICKING`, and `PACKED`.
- Manager web also asks for explicit confirmation before cancellation and before marking a failed-delivery order `RETURNED`.
- The server remains authoritative and must continue rejecting invalid state transitions. The client gate is not an authorization boundary.

### P2 — app test inventory is uneven

The checked-in `docs/TEST_CATALOG.md` baseline reports the following test counts for mobile workspaces:

| App | Catalogued tests |
|---|---:|
| admin-mobile | 78 |
| buyer-mobile | 276 |
| dark-store-mobile | 12 |
| delivery-mobile | 45 |
| manager-mobile | 0 |
| picker-mobile | 107 |
| restaurant-mobile | 164 |
| supplier-mobile | 0 |
| support-mobile | 26 |

Thin web companions also have limited catalogue entries: dark-store-web, picker-web, rider-web and supplier-web each have one entry-point test. These are inventory counts, not coverage percentages or evidence that a workflow is safe/unsafe. A small test count does not establish that an app is unused.

### P1 follow-up — supplier-mobile scope and store resolution need a separate review

- `apps/supplier-mobile/README.md` describes a Stage 1 supplier restock shell; `App.tsx` contains additional dashboard, stock, orders, pricing, settlement, notifications and profile tabs.
- Its current store-scope hook falls back to a fixed demo store ID when the authenticated user has no `storeId` claim, and performs asynchronous state updates inside `useMemo`.
- This is a code-review risk to verify, not a confirmed authorization vulnerability. Before changing it, inspect the supplier API's server-side store ownership checks and add tests proving cross-store access is rejected. Replace render-time side effects with an effect in a separate supplier-specific change.

## Changes in this phase

- Added a pure manager-mobile action-safety helper mirroring the six cancellation states already used by manager-web.
- Hid cancellation outside those eligible states.
- Added native confirmation dialogs before cancellation and before marking a failed-delivery order returned.
- Disabled the two actions while a mutation is in progress to reduce duplicate taps.
- Added five focused tests for eligible/ineligible states, status normalization and action-impact copy.
- Refreshed the generated test-catalog entry for the new manager-mobile test file.

No dependencies, routes, role permissions, APIs, database schema, app workspaces or unrelated verticals were changed.

## App portfolio decision

No app deletion is approved. Install/adoption metrics, release ownership, deep-link consumers and operational fallback data are not available in this repository audit. Keep existing freeze/review dispositions until those facts are collected and the app-portfolio deletion gate in `APP_PORTFOLIO_PHASE_1.md` is satisfied.

## Verification required

Run from a real checkout:

```bash
pnpm --filter @faltu/manager-mobile test
pnpm --filter @faltu/manager-mobile build
pnpm --filter @faltu/manager-web test
pnpm --filter @faltu/manager-web build
pnpm check:docs
pnpm check:app-coverage
pnpm verify
```

These commands have not been executed in this GitHub connector session. The current repository verification baseline is already red: the `docs/audit/lessons-ledger.md` entry for 2026-11-06 records approximately 24 remaining unit-test failures across seven files after the local merge batch. GitHub Actions run `42133338794` for this master head also failed before runner allocation; required jobs reported `runner_id: 0` and zero steps. Neither fact is a test result for this branch. Keep this change in a draft PR until focused tests/builds execute, the existing baseline failures are separated from new failures, and final-head required checks run.

## Deferred work

- Verify supplier-mobile store ownership at the backend route/service boundary and add cross-store negative tests.
- Expand workflow-level tests for thin web fallbacks before any retirement decision.
- Collect app release/install/adoption and named-maintainer evidence.
- Reassess mobile test coverage policy after the explicit exemption/floor work in PR #141 is merged and its verification is executable.
