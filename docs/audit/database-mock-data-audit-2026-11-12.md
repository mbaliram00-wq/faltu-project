# Database and mock-data audit — 2026-11-12

**Status:** Execution branch prepared; merge blocked pending executable CI/local verification.
**Scope:** Prisma schema and migration chain, PostgreSQL/Redis seed, dark-store mobile mock data/client, development mock gate, E2E fixture endpoint safety, and database setup documentation.

## Changes executed

| ID | Severity | Finding | Change |
|---|---|---|---|
| DB1 | P0 | `packages/db/prisma/seed.ts` globally deleted payout clawbacks, payouts, payout settlements, and financial settlements on every seed run. | Removed all global financial-ledger deletes. Seed is for fixed-ID demo upserts only; financial cleanup belongs in isolated disposable fixtures. |
| DB2 | P0 | The demo seed had no in-code production/target guard. Documentation alone did not prevent an operator from running it against a shared database. | Added `assertDemoSeedAllowed`: explicit `ALLOW_DEMO_SEED=yes`, unconditional `NODE_ENV=production` refusal, PostgreSQL URL validation, local-host allowlist for PostgreSQL, Redis, and Typesense; remote PostgreSQL additionally requires a `demo`/`dev`/`test` database-name segment, and any remote target requires `ALLOW_REMOTE_DEMO_SEED=yes`. Guard executes before the pool is created. |
| DB3 | P1 | `make setup`, `make db-reset`, and `db:dev:new` need to continue seeding local demo data under the new guard. | Added explicit opt-in only to these local development bootstrap paths; documented manual opt-in in `docs/modules/db.md`, `docs/DATA_MIGRATION.md`, and `.env.example`. |
| DB4 | P1 | Mock generator used a global advancing PRNG/counter and import-time clock; repeated builds from the same seed could differ. | Added per-build seed reset and injectable `now`/seed options; scenario generation resets deterministically from its scenario key and inherits the base dataset clock. |
| DB5 | P1 | Dark-store mock selection depended only on an Expo public environment variable and the dev-tools panel could also be surfaced by that variable. | Required `__DEV__` for mock selection and demo-scenario controls. Production cannot activate the mock client by setting `EXPO_PUBLIC_USE_MOCK`. |
| DB6 | P1 | Mock client methods could apply store mutations to arbitrary store IDs, accept invalid picker/inventory quantities, or cancel orders outside the legal lifecycle. | Added seeded-store scoping, PICKING-only picker/substitution actions, same-category and 1.3× substitution cap checks, picker/inventory quantity validation, legal cancellation eligibility, and explicit rejection of unsupported dispatch/return operations. Added regression tests. |
| DB7 | P0 | E2E fixture scripts accepted arbitrary API, WebSocket and Redis URLs; a mistyped environment variable could direct cart clears or demo orders at shared/live infrastructure. | Added a shared target guard to buyer fixtures and demo E2E. Local endpoints are allowed by default, remote staging requires `ALLOW_REMOTE_E2E_TARGETS=yes`, and `NODE_ENV=production` is always rejected. API, WS and Redis targets are validated before Redis connections or fixture writes.

## Existing controls confirmed

- Prisma's active migration path is `prisma/migrations-baseline`; the archived migration history is intentionally separate.
- `docs/scripts/check-migration-chains.mjs` checks naming, active/archive placement, duplicate timestamps, SQL presence, and the active migration lock.
- The baseline contains foreign keys and unique indexes protecting order/payment/stock relationships and idempotency keys.
- The active money/inventory migration adds non-negative checks for order/payment/refund amounts and stock quantity, plus positive order-item quantity and non-negative item price.
- The integration DB guard requires a dedicated disposable `TEST_DATABASE_URL`, rejects production, and prevents using the working database.
- Existing dark-store tests already cover delivery-fee calculation and legal order transition timelines; new tests cover repeatable builds, injected clocks, deterministic scenarios, store-scoped mutations, picker lifecycle and substitution parity, inventory validation, and fail-closed demo seed policy.
- New E2E target-guard tests cover local API/WebSocket/Redis endpoints, remote-target opt-in, malformed URLs, and production refusal.

## Owner decisions not changed

1. **Bihar default city:** current seed and store anchor remain Gurgaon-centric. Moving to Patna/Bihar changes serviceability, city fees, ETA and compliance inputs; this needs a coordinated product/data migration.
2. **Compliance state:** the default Store state remains Karnataka. Do not change it to Bihar until state-specific welfare rules are implemented and reviewed.
3. **Catalog commercial truth:** prior audit items N3/N4 (demo substitute and butter price policy), and frontend gourmet endpoint drift, remain separate owner/product decisions.
4. **Broader mock parity:** this execution hardens the dark-store mock. Other app fixture factories and buyer/partner/rider/admin mock seams still need a cross-app inventory before claiming universal parity.

## Follow-up cross-app mock scan (2026-11-12)

- Targeted source scans inspected the buyer, delivery, restaurant, admin, and support mobile entrypoints for app-level mock clients, fixtures, demo fallbacks, and mock-mode environment selectors. No direct mock-client selector was found in the inspected delivery, admin, support, or restaurant entrypoints. This does not prove their complete import graphs are mock-free.
- The previous audit branch hardening changed dark-store mock selection to require `__DEV__` and also changed developer-tools visibility to `__DEV__` only. The master branch still has the older unguarded environment-based selection until this PR is merged.
- No shared app-level fixture package or cross-app mock-mode policy was established by this targeted search. Buyer, restaurant partner, rider, support, and admin fixtures still require import-graph and runtime coverage before universal parity can be claimed.

## Verification status

- Repository source and migration SQL were inspected through the GitHub connector.
- New regression tests were added for seed guard decisions (including remote Redis/Typesense and remote database naming), repeatable dataset generation, scenario determinism, picker/substitution rules, store scope, inventory validation, and unsupported mock operations.
- No database or remote API/Redis service was connected or mutated during this audit.
- GitHub Actions was triggered for the PR and rerun once. All jobs ended in 1–2 seconds with zero steps, `runner_id=0`, and no runner name; workflow job logs were unavailable. The same failure signature exists on the previous `master` head and the original pre-change base commit, so it predates this branch and is consistent with a repository Actions runner-allocation/service issue.
- Therefore CI is **red but non-diagnostic**: no project tests actually ran. Local `pnpm verify`, Prisma generation/migration deployment, PostgreSQL integration tests, Redis verification, and physical-device flows remain unverified. A working runner or local checkout with disposable services is required before merge.

## Safe local verification

```bash
pnpm test -- packages/db/prisma/seed-guard.test.ts apps/dark-store-mobile/src/mock/mockData.test.ts scripts/local-test-target-guard.test.ts
pnpm --filter @faltu/db build
pnpm check:migration-chains
pnpm verify
```

To seed the local development database intentionally:

```bash
ALLOW_DEMO_SEED=yes pnpm db:seed
```

For an isolated remote demo/dev/test database, additionally set `ALLOW_REMOTE_DEMO_SEED=yes`. Never set `NODE_ENV=production`; production seeding is rejected regardless of opt-ins.
