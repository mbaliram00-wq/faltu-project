# Architecture Audit Remediation — 2026-11-14

**Repository:** `mbaliram00-wq/faltu-project`  
**Base:** `master` at `861535b4c54b4dfb031b0ce2dca1c9e5475f7291`  
**Working branch:** `fix/architecture-audit-remediation-20261114`  
**Execution mode:** source changes on a branch; no direct writes to `master`.

## Implemented in this branch

### Outlet-to-city association

- Added nullable `Store.citySlug` and an index.
- Added an additive Prisma migration. Existing `Store.state` values are not rewritten; only the default for newly inserted rows changes from `KARNATAKA` to `BIHAR`.
- Added admin-only `PATCH /config/stores/:storeId/city` with validation against the configured city catalog.
- Explicit `citySlug` now takes precedence over the legacy `CityConfig.defaultStoreId` association for store-specific serviceability and geocoded outlet directory hits.
- Unknown explicit city slugs fail closed for serviceability and do not borrow a different city's hours.
- A city assignment marks the GeoHash index dirty. Operations must run `POST /config/serviceability/reload` after completing location changes.
- Catalog fulfillment and SLA lookups now use the explicit outlet city when present.
- New partner-created stores default to Bihar state; existing outlet state values are untouched.

### Dispatch geo candidate selection

- GeoHash rider discovery now uses the order's real outlet coordinates when available.
- Legacy no-coordinate orders continue to use the configured anchor fallback.
- The same pickup point is used for the zone-cell fallback in rider-factor collection.

### Contracts and tests authored

- Added unit tests for explicit outlet-city hours, admin city assignment/index invalidation, Bihar partner default, and outlet-local rider geo discovery.
- Updated API reference, API contract matrix, OpenAPI YAML/JSON and serviceability documentation.

## Required follow-up — not represented as complete

### Bihar city configuration

The city catalog is still code defaults plus Redis overlays. At this base commit it contains only Gurgaon and Bengaluru. The new admin assignment endpoint can assign an outlet only to an already-configured city. Track the durable city registry, admin CRUD and Bihar launch enablement in [issue #231](https://github.com/mbaliram00-wq/faltu-project/issues/231).

Before any Bihar outlet can be approved for production, implement a durable city registry/admin lifecycle (prefer Postgres as source of truth, with Redis only as a cache/overlay), then configure and verify each launch city using real operational inputs:
- city name/slug and timezone;
- anchor coordinates and/or approved outlet coordinates;
- radius or approved service-area geometry;
- opening hours, delivery fee/free-delivery threshold and SLA;
- launch status and operator approval.

Do not invent fee, SLA, radius, open-hours or store coordinates. Do not treat the Bihar state default as evidence that a Bihar city is serviceable.

### Inventory consistency

Issue [#172](https://github.com/mbaliram00-wq/faltu-project/issues/172) remains open. This branch does not add a complete order-to-inventory effect ledger or automated reconciliation worker. Continue to reconcile stock effects using deterministic operation identities and persisted order events; cover order creation, add-items, substitutions, cancellation, delivered consumption, RTO and partial returns. Reconcile open-order HARD/SOFT demand and verify journal kind/status/hash/quantity before closing the issue.

### ETA and capacity

No delivery promise has been changed. A configured city SLA is not proof of a 10-minute fulfillment capability. Build capacity-aware ETA from store queue/prep, picking, dispatch supply and road travel observations; measure p50/p90/p95 before exposing a tighter promise.

### GitHub governance and CI

- Issue [#54](https://github.com/mbaliram00-wq/faltu-project/issues/54) remains open. Latest inspected CI run [43453968879](https://github.com/mbaliram00-wq/faltu-project/actions/runs/43453968879) has gate, integration and Docker jobs with runner ID 0 and no executed steps. This is runner provisioning, not a code test result.
- Issue [#154](https://github.com/mbaliram00-wq/faltu-project/issues/154) remains open. The private repository's current plan/connection does not expose a usable branch-protection/ruleset mutation. Keep the repository private; upgrade to an eligible GitHub plan and configure PR-only protection, block force-push/deletion, and require review. Add required check contexts only after a successful runner-backed workflow establishes their exact names.
- Do not weaken CI or merge based on zero-step workflow failures.

## Rollout checklist

1. Restore GitHub-hosted runner allocation and obtain real current-head CI output.
2. Run `pnpm --filter @faltu/db exec prisma migrate deploy` in the disposable integration database and confirm Prisma client generation.
3. Run focused config/dispatch/partner tests, full `pnpm verify`, migration-chain checks and integration tests.
4. Configure the durable Bihar launch city and verify city/outlet details with operations.
5. Assign `Store.citySlug`, set actual outlet coordinates/radius, rebuild the GeoHash index, and probe the outlet at open/closed times and inside/outside boundaries.
6. Approve/open only outlets with verified city policy, operational capacity and tested checkout/dispatch.
7. Keep inventory reconciliation and capacity-aware ETA as separate release gates.

## Rollback

This branch's schema change is additive. If the city association is reverted before dependent application code is deployed:

```sql
DROP INDEX IF EXISTS "Store_citySlug_idx";
ALTER TABLE "Store" DROP COLUMN IF EXISTS "citySlug";
ALTER TABLE "Store" ALTER COLUMN "state" SET DEFAULT 'KARNATAKA';
```

Do not run rollback after city assignments have been populated without first exporting/reconciling those mappings.

## Verification status

Source and API metadata were inspected through GitHub. The code and test changes are committed to this branch, but no local runtime, TypeScript, Prisma migration, unit-test, integration-test, Docker, or Android-device execution occurred in this session. CI remains blocked before runner allocation. Treat all new test cases as authored, not passing, until a runner executes them.
