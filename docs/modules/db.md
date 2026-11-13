# Database Package

**Last Updated:** 2026-07-25
**Status: Implemented**
**Package:** `@faltu/db` · **Path:** `packages/db`
**Mount:** none (Prisma client for monolith + modules)

---

## Fit in Stage 1

Owns **PostgreSQL access** for the modular monolith: one schema, one generated client, one `prisma` singleton. Domain modules must not open their own pools.

```typescript
import { prisma } from '@faltu/db';
```

Uses Prisma 7 + `@prisma/adapter-pg` + `pg.Pool` (`DATABASE_URL`).

## Code map

```text
packages/db/
  prisma/schema.prisma
  prisma/seed.ts
  prisma/seed-ids.ts      # fixed demo UUIDs (API/ONBOARDING)
  prisma.config.ts
  src/index.ts            # export prisma + Prisma types
  src/generated/prisma/   # generated client
```

## Public exports

```typescript
export const prisma: PrismaClient;
export type { Prisma } from './generated/prisma/client.js';
```

## Data (what Stage 1 actually uses)

| Model | Consumers |
| --- | --- |
| User, Store, Product | seed, order pricing |
| Order, OrderItem, OrderEvent | order module |
| Payment, ProcessedWebhook | payment module |
| StockSlot | inventory module |
| DispatchAssignment, Picklist*, Notification | **schema only** — no Stage 1 HTTP module |

## Scripts (from repo root)

| Command | Use |
| --- | --- |
| `pnpm --filter @faltu/db db:push` | Dev schema push (throwaway DBs only — never shared/production) |
| `pnpm --filter @faltu/db db:migrate` | Guarded migrate dev (same as `pnpm db:dev`; refuses legacy-ledger DBs, requires `--name`) |
| `pnpm db:seed` | Demo data |
| `pnpm --filter @faltu/db db:studio` | GUI |

Policy: [DATA_MIGRATION.md](../DATA_MIGRATION.md). Prefer migrate for shared envs; avoid `migrate reset` off laptop.

## Seed contract

Fixed UUID v4s in `seed-ids.ts` must stay aligned with API.md / ONBOARDING examples (buyer, admin, store, products, stock).

**Safety:** `pnpm db:seed` is a destructive demo-fixture refresh, not a production data migration. It upserts fixed synthetic users/catalog/stock, deletes payout and settlement demo aggregates, and may delete known legacy Redis keys. It therefore refuses to run unless all conditions are met:

- `NODE_ENV=development` or `NODE_ENV=test` (test mode additionally requires a database name marked with `_test`);
- `FALTU_ALLOW_DEMO_SEED=1` is explicitly set for that invocation;
- `DATABASE_URL` uses local PostgreSQL (`localhost`, loopback, or Compose service `postgres`) and an allowlisted `faltudb`, `faltudb_demo`, or test/dev database name;
- when `REDIS_URL` is configured, it points to local Redis (`localhost`, loopback, `redis`, or Compose service `redis-state`).

Do not set the opt-in in staging or production. The guard rejects remote database/cache hosts and unapproved database names before the pool is created. The payout/settlement cleanup itself runs in one PostgreSQL transaction.

## How to change

1. Edit `schema.prisma` → migrate/push → regenerate client.
2. Update module docs that touch models.
3. Never put secrets in seed.
4. Backups: [BACKUP_RESTORE.md](../BACKUP_RESTORE.md).

## Known limitations

- Future domain tables present without modules.
- Single primary; no replica routing in client.
- Connection pool is process-global via this package.

## Planned

Service extraction with per-service DB ownership (ADR-034) — not Stage 1.

## References

- [ADR-031](../adr/031-postgresql-primary-oltp.md) · [ADR-044](../adr/044-prisma-migrate-database-first.md)
- [DATA_MODEL.md](../DATA_MODEL.md) · [ENV.md](../ENV.md)

## Changelog

| Date | Notes |
| --- | --- |
| 2026-07-25 | Refined for Faltu Stage 1 usage map |
