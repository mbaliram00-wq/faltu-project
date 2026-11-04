# Phase 2 — backend package and dependency audit

**Audit baseline:** `master` at `2d91edca5577db9f40a3914d9ff44b25ba86872e`  
**Scope:** backend monolith composition, module package manifests, direct workspace dependencies, test discovery and lockfile consistency.  
**Execution:** one unused workspace dependency removed; three package-level test commands made explicit. No domain package, route, database model, migration, event contract or runtime workflow was deleted.

## Findings

### 1. No backend domain package is demonstrably dead

The audit enumerated 22 `packages/modules/*/package.json` manifests. All 22 are direct dependencies of `@faltu/monolith` and have a corresponding import in `apps/backend/monolith/src/server.ts`.

This includes route modules (order, payment, inventory, dispatch, catalog, cart, supplier, darkstore, ads, compliance, returns, support, moderation, notification, payout-settlement, config, webhooks and map-match) and capability libraries (eta, event-bus, images and risk-engine). A library capability does not need its own HTTP mount to be a live dependency.

**Disposition:** keep all 22. Do not remove modules based only on whether they call `app.use`. Verify route composition, worker startup, event consumers, database access, client consumers and tests before any future retirement.

### 2. Remove an unused monolith dependency

`@faltu/monolith` declared `@faltu/buyer-app`, but the monolith server and backend code do not import it. Repository search found actual consumers in buyer-mobile and buyer-web; the dependency belongs to those client workspaces, not the backend API.

**Change made:** removed `@faltu/buyer-app` from `apps/backend/monolith/package.json` and the matching `apps/backend/monolith` importer entry in `pnpm-lock.yaml`. The buyer-app workspace and its frontend consumers remain unchanged.

### 3. Make package-level tests discoverable

The inventory, order and payment packages contain colocated `*.test.ts` files but did not declare a package `test` script or a direct Vitest dev dependency. The root Vitest configuration discovers these tests during root `pnpm test`, but recursive package-level test execution would omit packages without a script.

**Change made:** added `"test": "vitest run"` and `vitest@^4.1.10` as a dev dependency to each of those three packages, and synchronized their lockfile importer entries. No test files or test assertions were changed.

## Explicitly not changed

- No dependency was added to production runtime dependencies.
- No module package was deleted or merged.
- No service was split into microservices.
- No Kafka/Redpanda, Redis, PostgreSQL, H3, image-processing or AI capability was removed.
- No order, payment, refund, inventory, dispatch, supplier receiving, payout, compliance or support behavior was changed.
- No database schema, migration, permission, API route or event topic was changed.

## Verification status and limitations

- Repository tree and module manifests inspected on the stated baseline.
- Monolith imports and package dependencies cross-checked against source.
- Buyer-app consumers checked separately from backend imports.
- Package test-file presence and root Vitest include/exclude rules inspected.
- Lockfile importer edits were made to match the manifest changes.
- **Not verified locally:** `pnpm install --frozen-lockfile`, `pnpm -r test`, `pnpm verify`, integration tests and runtime builds. This execution had GitHub repository access but no local checkout.
- CI must pass before merge. Earlier cleanup PRs have shown a GitHub Actions `gate (24)` failure with no recorded steps/logs; if this recurs, diagnose runner/provisioning separately from code failures.

## Next safe step

After this PR's lockfile, package tests and full gate pass, continue with a focused audit of the monolith's internal composition and duplicated adapters. Do not rename the `@faltu/modules/*` package namespace as part of this cleanup: repository history records a Docker/Node resolution failure for that namespace, and any naming migration needs its own reproducible build plan and consumer-wide change.
