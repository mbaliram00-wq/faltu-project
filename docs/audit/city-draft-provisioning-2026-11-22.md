# Bihar-first city launch: durable draft intake — 2026-11-22

**Status:** Partial — draft storage and admin HTTP routes authored; no database migration, tests, staging, production or mobile verification executed.

**Base:** `master` at `daa5b9ac271e6fdf654f9df985ea00a987c93db2`.  
**Scope:** only grocery/quick-commerce and restaurant delivery.

## New, deliberately inactive capability

- Additive Prisma model/table `CityLaunchDraft`, unique `slug`, `state='DRAFT'`, `proposedConfig` JSON and server-verified `createdBy`/timestamps.
- Migration is in the **configured active** `packages/db/prisma/migrations-baseline/20261122120000_city_launch_drafts/` directory. `packages/db/prisma/migrations/` is an historical archive and must not contain forward migrations; `pnpm check:migration-chains` enforces this separation.
- Database CHECK constraint prevents storing a published or approved state. The only write path is `POST /config/city-launch-drafts`, requiring the existing admin session and rejecting caller-supplied approval/state/actor fields.
- `GET /config/city-launch-drafts/:slug` reads an individual draft, also admin only.
- Accepts partial but **explicit** launch input. Validates city slug/name, paired coordinates and hours, valid IANA timezone, finite radius/SLA and integer-paisa fees. Existing code-defined Gurgaon/Bengaluru slugs cannot be submitted as proposals.
- `getCity`, `listCities`, catalog, cart, checkout, GeoHash coverage, dispatch and buyer apps **never read this table**. A submitted city is invisible to buyers and cannot accept orders.

**No city, outlet coordinates, capacity, hours, fees or SLA were populated in this branch.** The sample names in unit tests are synthetic; test amounts are not launch recommendations.

## Why draft-only

Issue #228 calls for PostgreSQL-backed review/publish/disable, safe city-specific outlet association, checkout/dispatch consistency and active-order deactivation policy. Publishing now would be unsafe: existing runtime city lookups are based on static `DEFAULT_CITIES` and optional Redis overlays. There is no approved reviewer workflow or verified Bihar store/rider capacity. The DB constraint keeps this migration fail-closed until those requirements are designed and tested.

## Acceptance checks before merging this limited phase

1. `pnpm --filter @faltu/db exec prisma generate` and `pnpm check:migration-chains`; inspect the generated migration diff. No destructive reset or seed, no production DB changes.
2. Apply the additive migration to a **disposable** PostgreSQL database and confirm insert/read, duplicate slug conflict, `CHECK(state = 'DRAFT')`, and no effect on active `GET /config/cities` or serviceability.
3. `pnpm --filter @faltu/modules/config test`, `pnpm --filter @faltu/modules/config build`, `pnpm check:api-contract`, `pnpm check:docs`, `pnpm verify`.
4. Exercise route auth: unauthenticated and buyer/partner/rider roles denied; admin allowed; request with `state=PUBLISHED` rejected before persistence. Verify request bodies are never logged with private credentials.
5. Run complete migration, unit, integration, security and Android checks against the exact head when runner issue #54 is resolved. Until then keep draft and unmerged.

## Isolated DB integration coverage

`apps/backend/monolith/src/city-launch.integration.test.ts` contains three disposable-PostgreSQL integration cases: persistence and invisibility to the active city registry; authenticated admin HTTP create/read versus unauthenticated/buyer denials and forbidden `state=PUBLISHED`; and duplicate-slug refusal with persisted creator provenance.

The repository integration harness uses Prisma `db push`, **not** the hand-written migration SQL. These tests therefore **do not prove** the migration CHECK constraint. A separate disposable database must receive `prisma migrate deploy`, followed by a negative SQL update (`state='PUBLISHED'`) to confirm the CHECK is enforced. Never run that test on production.

## Remaining #228 phases (not implemented here)

- Authorized submit/review/approve/publish/disable lifecycle with separation of duties and immutable audit history; real outlet, rider, support, financial and privacy readiness gates.
- Durable city config read-through for **all** catalog/serviceability/checkout/dispatch paths; cash fee/ETA sources must be consistent and an unapproved/disabled city must fail closed.
- Explicit Store.citySlug migration/backfill and safe legacy default-store compatibility without guessing city from free-text addresses.
- Safe disabling that rejects new intake but preserves in-flight orders, tested with PostgreSQL concurrency, Redis-cache invalidation, time zones and Android offline/retry.
- Real Bihar launch inputs signed off by Operations/Product, evidence for p95 ETA and service capacity, and a staged release rollback.

**Ownership:** `serviceability-marketplace-engineer` for launch and serviceability; `backend-data-engineer` for Prisma/composition; `order-lifecycle-engineer` and `dispatch-routing-engineer` for later activation; `security-reviewer`, `data-migration-reviewer` and `qa-reliability` for independent validation. These are ownership designations, not independently executed agents.

**Release gate:** No production activation, speculative microservices, third-party APIs, or changes to existing money/order/inventory state.
