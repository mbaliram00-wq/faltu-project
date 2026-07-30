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
| `pnpm --filter @faltu/db db:seed` / `pnpm db:seed` | Local/demo data |
| `pnpm --filter @faltu/db exec prisma generate` | After schema change (also postinstall) |
| `pnpm --filter @faltu/db exec prisma studio` | Local inspection |

Package scripts: `packages/db/package.json`. Config: `packages/db/prisma.config.ts`.

## 3. Creating a migration (local)

```bash
# 1. Edit packages/db/prisma/schema.prisma
# 2. Create migration
pnpm --filter @faltu/db exec prisma migrate dev --name describe_change
# 3. Rebuild dependents if needed
pnpm --filter @faltu/db build
# 4. Run tests
pnpm test && pnpm test:integration
```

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
2. migrate deploy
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
| Local dev | Yes — `pnpm eco` / `db:seed` |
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
