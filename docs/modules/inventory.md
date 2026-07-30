# Inventory Module

**Last Updated:** 2026-07-25
**Status: Partial** — GET level live; `reserve`/`reserveLines` exported; wired into order create via monolith
**Package:** `@faltu/modules/inventory` · **Path:** `packages/modules/inventory`
**Mount:** `/inventory` on `@faltu/monolith`
**HTTP SSOT:** [../API.md](../API.md) · **Future design:** [../INVENTORY_SYSTEM.md](../INVENTORY_SYSTEM.md) (mostly Planned)

---

## Fit in Stage 1

Answers **how much stock is available vs reserved** for a store+product pair using `StockSlot` rows. Dark-store FEFO / Redis DECR paths in INVENTORY_SYSTEM are **not** this package’s Stage 1 implementation. Mount:

```ts
app.use('/inventory', inventoryRoutes);
```

## Responsibilities

| Does | Does not |
| --- | --- |
| GET aggregated available/reserved | HTTP reserve/release |
| Pure aggregation helpers (testable) | Soft-TTL workers |
| `reserve` / `reserveLines` / `release` / `releaseLines` | Soft-TTL workers; CONSUMED status path |

## Code map

```text
packages/modules/inventory/src/
  routes.ts       GET /:storeId/:productId
  service.ts      getLevel, reserve
  aggregate.ts    sumAvailable, sumReserved, toInventoryLevel (pure)
  validators.ts   UUID path params
  types.ts        InventoryLevel, StockSlot
  index.ts        routes + aggregate exports
```

## Public exports

```typescript
export { inventoryRoutes } from './routes.js';
export type { InventoryLevel, StockSlot } from './types.js';
export { getLevelParamsSchema } from './validators.js';
export { sumAvailable, sumReserved, toInventoryLevel } from './aggregate.js';
export type { StockGroupRow } from './aggregate.js';
export { getLevel, reserve, reserveLines, release, releaseLines, consume, consumeLines } from './service.js';
```

## HTTP surface

| Method | Path | Auth | Response |
| --- | --- | --- | --- |
| `GET` | `/inventory/:storeId` | Any JWT | `InventoryLevel[]` |
| `GET` | `/inventory/:storeId/:productId` | Any JWT | `{ productId, storeId, available, reserved, consumed }` |
| `POST` | `/inventory/:storeId/:productId/restock` | admin / partner(store) | Body `{ quantity }`; returns level |

Empty slots → **zeros**, not 404. No store-scoped partner ACL.

## Domain rules

1. **available** = sum of quantities with status `AVAILABLE`.
2. **reserved** = sum of `SOFT` + `HARD`.
3. **reserve / reserveLines** (exported):
   - `reserveLines(storeId, lines)` merges productIds, single transaction all-or-nothing
   - reject non-positive qty → `false`
   - per product: AVAILABLE decrement + HARD upsert (`unique storeId+productId+status`)
   - `reserve(productId, storeId, qty)` → thin wrapper
4. **releaseLines:** HARD → AVAILABLE; wired on order CANCELLED and RETURNED.
5. **consumeLines:** HARD → CONSUMED; wired on order DELIVERED.
6. Optimistic `version` column exists on StockSlot but is **not** used in reserve/release/consume updates.

## Data (Prisma)

`StockSlot`: unique `(storeId, productId, status)`; statuses include AVAILABLE, SOFT, HARD, etc.
Demo seed: store + product + quantities in `packages/db/prisma/seed-ids.ts` / seed (available 42, reserved 3 pattern in API docs).

## Cross-module behavior

| Module | Link |
| --- | --- |
| Order | Monolith: reserve create; release cancel; consume DELIVERED; payment advances status. |
| Payment | None. |

Stage 1 composition: monolith injects `reserveLines` into order create. Order package has **no** dependency on inventory (workspace rule).

## AuthN / AuthZ

- `requireAuth` on GET.
- **Any** authenticated principal can read any store/product pair (Stage 1 trusted-internal assumption).

## Errors

| HTTP | When |
| --- | --- |
| 401 | No JWT |
| 400 | Non-UUID path params |

Reserve failures return `false` only (no route).

## Tests

`inventory.test.ts` — aggregate math, validators, reserve behavior.

## How to change this module

1. Keep aggregation pure in `aggregate.ts` for unit tests without DB.
2. Export `reserve` from `index.ts` only when other packages should call it deliberately.
3. HTTP mutations → OpenAPI + API.md + authZ design (partner store scope).

## Known limitations

- Read-only HTTP.
- No order integration.
- No partner/store authorization.
- Race: reserve does not check `version`.
- INVENTORY_SYSTEM Redis path not implemented here.

## Planned (not live)

Soft reservation TTL, FEFO picking, Redis hot path, HTTP reserve with idempotency — document in INVENTORY_SYSTEM until coded.

## References

- [API.md](../API.md) · [INVENTORY_SYSTEM.md](../INVENTORY_SYSTEM.md) · [db.md](./db.md) · seed IDs in ONBOARDING/API

## Changelog

| Date | Notes |
| --- | --- |
| 2026-07-25 | Module doc; refined for WerOne Stage 1 GET-only reality |
