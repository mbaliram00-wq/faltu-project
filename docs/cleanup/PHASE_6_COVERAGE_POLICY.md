# Phase 6 — explicit application coverage policy

**Date:** 2026-11-05  
**Status (2026-11-06):** Merged to master via PR #141; CI and local execution pending  
**Scope:** Make the per-app coverage gate account for every application workspace without inventing thresholds.

## Finding

The previous `docs/scripts/check-app-coverage.mjs` enforced floors for 12 scopes: two headless app packages, eight web apps, the monolith and WebSocket gateway. It silently omitted nine mobile app workspaces and `restaurant-web`.

The existing V8 coverage configuration includes `apps/**/*.ts`, not the full React Native TSX UI surface, and explicitly excludes `delivery-mobile`. Applying arbitrary mobile floors to that incomplete report would create misleading quality signals.

## Implemented

- Moved coverage floors and temporary exemptions into `docs/scripts/app-coverage-policy.mjs`.
- Kept the existing 12 numeric floors unchanged.
- Added explicit, reasoned no-floor exemptions for the nine mobile apps and `restaurant-web`.
- Updated `check-app-coverage.mjs` to discover every direct `apps/*` workspace from its package manifest.
- The gate now fails when an app workspace has neither a floor nor a documented exemption.
- The gate also fails when a policy entry remains after its app workspace is removed.
- Every exempt app emits a warning with its observed TypeScript coverage (when available) or an explicit no-instrumented-data message. Exemptions are visible, not treated as passing coverage.
- Added unit tests for complete workspace classification, new-app detection, stale-policy detection, POSIX/Windows path aggregation, declaration-file exclusion and missing coverage data.

## Policy inventory

**Enforced floors (12):** `buyer-app`, `delivery-app`, `ws-gateway`, `monolith`, `admin-web`, `buyer-web`, `manager-web`, `dark-store-web`, `picker-web`, `rider-web`, `supplier-web`, `support-web`.

**Explicit baseline exemptions (10):** `admin-mobile`, `buyer-mobile`, `dark-store-mobile`, `delivery-mobile`, `manager-mobile`, `picker-mobile`, `restaurant-mobile`, `supplier-mobile`, `support-mobile`, `restaurant-web`.

The exemptions do not imply that these apps have adequate test coverage. They state that the current line-coverage report does not provide a comparable app-wide basis for a numeric threshold. Existing behavioral tests and Expo/Android build checks remain required.

## Verification

Authored regression tests:

```bash
pnpm vitest run docs/scripts/app-coverage-policy.test.ts
pnpm check:app-coverage
pnpm check:docs
pnpm verify
```

These commands have **not** been executed in this remote GitHub session. The policy is already merged through PR #141, but merge status is not verification. The latest master Actions run failed before runner assignment (`runner_id: 0`, empty runner name, no steps); no focused test or required gate ran. Keep the issue open and do not mark this phase verified until the generator/coverage tests, `pnpm check:app-coverage`, `pnpm check:docs` and `pnpm verify` execute and pass on the current master head.

## Not changed

- No app, backend package, dependency, route, permission, database schema or infrastructure service was removed.
- No numeric coverage floor was lowered or invented.
- No role-specific UI or authorization boundary was consolidated.
- No claim of production usage reduction or CI cost savings is made.

## Next Phase 6 work

1. Obtain a successful full coverage artifact and review each exempt app's actual included TypeScript coverage.
2. Establish appropriate instrumentation for React Native TSX before assigning mobile UI line floors.
3. Ratchet floors only from stable evidence; keep role-negative tests and physical-device checks separate.
4. Continue the dependency and duplicate-adapter audit using package imports, runtime composition, tests and release evidence.
5. Collect app release/adoption data before retiring manager-mobile, supplier-mobile, support-mobile or any fallback web client.
