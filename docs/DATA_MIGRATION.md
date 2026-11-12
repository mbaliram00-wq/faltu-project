# Data Migration Guide

**Last Updated:** 2026-07-25
**Status: Implemented (process for Stage 1)** — Prisma 7 + PostgreSQL; multi-service dual-write patterns Planned.

> **Code:** `packages/db` (`@faltu/db`) · schema `packages/db/prisma/schema.prisma` · ADR [044](./adr/044-prisma-migrate-database-first.md)
> **Related:** [DATA_MODEL.md](./DATA_MODEL.md) · [SETUP.md](./SETUP.md) · [BACKUP_RESTORE.md](./BACKUP_RESTORE.md) · [RELEASE_PROCESS.md](./RELEASE_PROCESS.md)

---

## 1. Principles

1. **Database-first** via Prisma Migrate (ADR-044).
2. **Expand/contract** for zero-downtime: add columns → deploy code → backfill → remove old.
3. **Never** `prisma migrate reset` against shared or production data.
4. Seeds use fixed UUIDs for local demos (`seed-ids.ts`) — not for production.

## 2. Tooling

| Command | When |
| --- | --- |
| `pnpm --filter @faltu/db exec prisma migrate dev` | Local: create + apply migration |
| `pnpm --filter @faltu/db exec prisma migrate deploy` | CI/prod: apply existing migrations |
| `pnpm --filter @faltu/db db:push` | Prototype only — avoid for shared envs |
| `ALLOW_DEMO_SEED=yes pnpm --filter @faltu/db db:seed` / `ALLOW_DEMO_SEED=yes pnpm db:seed` (remote endpoints require `ALLOW_REMOTE_DEMO_SEED=yes`) | Local/demo data; remote PostgreSQL must be named with a demo/dev/test marker and remote Redis/Typesense also require `ALLOW_REMOTE_DEMO_SEED=yes` |
| `pnpm --filter @faltu/db exec prisma generate` | After schema change (also postinstall) |
| `pnpm --filter @faltu/db exec prisma studio` | Local inspection |

Package scripts: `packages/db/package.json`. Config: `packages/db/prisma.config.ts`.

## 3. Creating a migration (local)

```bash
# 0. One-time: create a clean baseline-managed dev database (see §16)
DATABASE_URL="postgresql://.../faltudb_dev" pnpm db:dev:new

# 1. Edit packages/db/prisma/schema.prisma
# 2. Create migration (guarded — refuses legacy-ledger databases, requires --name)
pnpm db:dev --name describe_change
# 3. Rebuild dependents if needed
pnpm --filter @faltu/db build
# 4. Run tests
pnpm test && pnpm test:integration
```

Never run raw `prisma migrate dev` against a database that predates the
baseline (§15): it offers a destructive reset there. `pnpm db:dev` refuses.

## 4. Review checklist

- [ ] Additive first? (new nullable column / new table preferred)
- [ ] Indexes: consider `CREATE INDEX CONCURRENTLY` for large tables (may need custom SQL migration)
- [ ] No destructive drop without contract phase
- [ ] Enum/status string changes coordinated with [ORDER_STATE_MACHINE.md](./ORDER_STATE_MACHINE.md)
- [ ] Money still integer paisa (`Int`)
- [ ] Migration is committed under `packages/db/prisma/migrations/` (when using migrate)

## 5. Deploy order

```text
1. Backup (see BACKUP_RESTORE.md)
2. pnpm db:deploy (classified status check → migrate deploy → classified status check)
3. Deploy application images that understand the new schema
4. Smoke /health + critical paths
```

If the app **requires** a new column that does not exist yet, **migrate before** rolling the app. If the app is backward compatible, either order works; prefer migrate first.

## 6. Rollback strategies

| Scenario | Strategy |
| --- | --- |
| Additive migration, app rolled back | Leave new columns; old app ignores them |
| Bad data backfill | Restore from backup or run compensating SQL |
| Destructive migration already applied | Restore from backup (see BACKUP_RESTORE); forward-fix preferred over down migrations |

Prisma does not emphasize automatic down migrations in production — plan **forward fixes**.

## 7. Seed policy

| Environment | Seed? |
| --- | --- |
| Local dev | Yes — `pnpm eco`; run demo seed explicitly with `ALLOW_DEMO_SEED=yes pnpm db:seed` |
| CI integration | Yes — fixed IDs |
| Staging | Optional anonymized fixtures |
| Production | **No** demo seed |

Canonical IDs: `packages/db/prisma/seed-ids.ts` (buyer, admin, store, products).

## 8. Dangerous operations

| Operation | Risk | Mitigation |
| --- | --- | --- |
| Drop column | Breaks old app | Contract only after deploy |
| Change column type | Locks / data loss | New column + backfill |
| `migrate reset` | Wipes data | Local only |
| Manual prod SQL | Undocumented drift | Prefer Prisma migrations |

## 9. Verification

```bash
pnpm --filter @faltu/db exec prisma migrate status
# App:
curl -sS "$API_URL/health"
```

Confirm new tables/columns with Prisma Studio or SQL `\d` in psql.

## 10. Troubleshooting

| Symptom | Fix |
| --- | --- |
| P1001 connection | Check `DATABASE_URL`, Postgres up ([TROUBLESHOOTING.md](./TROUBLESHOOTING.md)) |
| Migration failed mid-way | Inspect `_prisma_migrations`; restore if unclean |
| Client out of date | `prisma generate` + rebuild `@faltu/db` |
| CI migrate fails | Ensure service Postgres healthy; URL matches workflow |

## 11. Stage 1 schema surface

Models include Store, Product, User, Order, OrderEvent, OrderItem, Payment, StockSlot, and related tables — see schema.prisma and [DATA_MODEL.md](./DATA_MODEL.md). Not all relations are exposed via HTTP yet.

## 12. References

- [ADR-031](./adr/031-postgresql-primary-oltp.md) · [ADR-044](./adr/044-prisma-migrate-database-first.md)
- [ENV.md](./ENV.md)

## 13. Reproducible initialization (Phase 1.5)

Fresh or existing PostgreSQL databases can be initialized with:

```bash
DB_INIT_CONFIRM=yes DATABASE_URL="postgresql://..." pnpm db:init
```

For production, also set `ALLOW_PRODUCTION_DB_INIT=yes` after review.

Behavior:
- Empty database: applies `packages/db/prisma/migrations-baseline/20261025150000_baseline_schema/migration.sql`, then records the baseline migration in `_prisma_migrations`.
- Existing database: reconciles the baseline migration record and runs `prisma migrate deploy`.
- Re-running is safe and reports `Database schema is up to date!` when complete.

Do not use `db push` for production initialization. Use `pnpm db:init` or the documented migration workflow.

## 14. Legacy migration ledger compatibility

Existing Faltu databases may retain the original Prisma migration records in
`_prisma_migrations`. The baseline-first workflow does not delete or rewrite
those records.

For an existing database:
1. Back up the database.
2. Run `pnpm db:init`, or manually run `prisma migrate resolve --applied 20261025150000_baseline_schema`.
3. Run `prisma migrate deploy`.
4. Verify with `prisma migrate status`.

The legacy records remain for audit purposes. `migrate status` validates the
active baseline migration path.

## 15. Status display and legacy-ledger guardrails (verified 2026-10-25)

Two verified Prisma 7.9.0 behaviors on databases that still carry the legacy
`_prisma_migrations` rows:

1. **Display label.** `migrate status` / `migrate deploy` always print
   `N migrations found in prisma/migrations`. The path text is hardcoded in the
   Prisma CLI; the count is read from the configured
   `prisma/migrations-baseline` directory. The label is cosmetic only.
2. **Pending-migration status.** While nothing is pending, `migrate status`
   reports `Database schema is up to date!` (exit 0) and does not compare
   histories. As soon as a pending migration exists in the active directory,
   status lists every legacy ledger row under "migrations from the database
   are not found locally" and exits 1. `migrate deploy` still applies the
   pending migration correctly and idempotently.

**Guardrail — never run `prisma migrate dev` against a database that retains
the legacy ledger rows** (this includes the shared dev database). Dev's drift
detection flags the legacy rows as "applied to the database but missing from
the local migrations directory" and offers to **reset the schema, destroying
all business data**. On fresh databases created through the baseline workflow,
`migrate dev` works normally.

Operational rules:
- Fresh installs and CI: `pnpm db:init` or `prisma migrate deploy`.
- Existing (reconciled) databases: `prisma migrate deploy` only. Treat a
  `migrate status` exit 1 whose "not found locally" list matches the known
  legacy rows as expected noise; investigate any other mismatch.
- Migration generation (`migrate dev`): only on disposable/fresh databases.

**Proposed remediation (not implemented — requires review and approval):** a
one-time ledger consolidation that retires the legacy `prisma/migrations`
directory and its `_prisma_migrations` rows in the same reviewed transition,
after backing up affected databases. Until then the status exit-1 noise and
the dev-on-legacy reset hazard remain.

## 16. Finalized workflows (Phase 1.5.6)

One canonical path per scenario. The active migration directory is
`packages/db/prisma/migrations-baseline` (baseline only); the 29 historical
files live in `packages/db/prisma/migrations` as an archive.

| Scenario | Command(s) |
| --- | --- |
| Fresh installation (dev or CI) | `DB_INIT_CONFIRM=yes DATABASE_URL=... pnpm db:init` (Makefile `setup` / `db-reset` and CI do this) |
| Clean dev database + seed data | `DATABASE_URL=postgresql://.../faltudb_dev pnpm db:dev:new` (creates → initializes from baseline → seeds; non-destructive) |
| Migration generation | `pnpm db:dev --name <migration>` only, against a baseline-managed database |
| Legacy-ledger upgrade (existing DB) | backup → `pnpm db:init` (reconciles baseline) → `pnpm db:deploy` |
| Deployment (staging/production) | `pnpm db:deploy` — refuses on failed migrations or unknown drift; treats only the documented archived rows as noise, explicitly |
| CI migration verification | `node scripts/init-database.mjs` on the service Postgres (ci.yml), then the integration suite on its own disposable `TEST_DATABASE_URL` database |

Wrappers (`scripts/`):

- `db-deploy.mjs` — fail-closed deploy (Phase 1.5.10): a structured read-only
  probe (`prisma db execute` DO-block raising `DBSTATE:*` exceptions) runs
  BEFORE any deploy and verifies, in order:
  1. **Ledger hygiene** — `_prisma_migrations` exists (`no-ledger`), no
     unfinished rows (`incomplete:N`), no rows matching no active/archived
     file (`orphan:N`).
  2. **Object invariants** — every table, column, CHECK constraint and index
     created by a LEDGER-RECORDED migration must exist (`missing-table`,
     `missing-column`, `missing-check`, `missing-index`); plus no public
     tables outside the Prisma schema (`extra-table`). Ownership is derived
     from THIS repo's own files (schema.prisma + migration SQL, parsed by
     `db-deploy-lib.mjs` — never a hand-written allowlist): each object is
     attributed to its first-creating migration file (active directory takes
     precedence over the archive, each name-sorted), and an object is
     required iff its owning migration is recorded in the ledger. Pending
     migrations therefore never cause false rejections, while a schema-less
     database with a converged ledger (baseline row present) is rejected
     before deploy — the Phase 1.5.9 gap this closes.
  `migrate status` output is display/diagnostics only and must match a
  supported Prisma 7.9.0 shape exactly (clean marker, pending heading,
  archived-rows heading); unknown output, empty output, connection or
  configuration failures abort before deploy. The known archived legacy rows
  are recognized narrowly (every reported name ∈ active ∪ archived sets) and
  reported explicitly as preserved-but-not-revalidated noise, never as clean.
  Classification is fail-closed by construction (pure lib
  `db-deploy-lib.mjs`, unit-tested against captured 7.9.0 fixtures and the
  real repo evidence files; integration-tested against disposable PostgreSQL
  with real SQLSTATE evidence).
  **Post-deploy parity is enforced**: the probe re-runs (all objects of newly
  recorded migrations are now required), status must converge, and
  `prisma migrate diff --from-config-datasource --to-schema=prisma/schema.prisma`
  must report `No difference detected.` (Prisma-visible parity; verified live
  that `migrate diff` exits 0 even with drift, so the marker text is the
  signal). CHECK constraints and indexes are additionally verified against
  the PostgreSQL catalogs (`pg_constraint` / `pg_indexes`) inside the probe,
  because Prisma cannot represent them. Any failure exits nonzero and never
  claims parity. Preserved legacy ledger rows are reported as preserved;
  their historical SQL is NOT revalidated by the active directory. All
  printed output is credential-redacted.
- `db-guard-dev.mjs` — refuses `migrate dev` when the target ledger contains
  rows outside the active directory (the state where Prisma offers a
  destructive reset), refuses `NODE_ENV=production`, and requires `--name`.
- `db-dev-new.mjs` — creates a baseline-managed, seeded dev database without
  touching any existing data.

Prisma's own baselining guidance (v6/v7, "Baselining a database") recommends
moving or archiving the previous migrations folder and marking the baseline
as applied; legacy ledger rows are not deleted, and the deployed workflow
skips them. Consequence kept intentionally: those rows are preserved for
audit but are **not validated** by the active migration path (§15).
