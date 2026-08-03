# Stage 47 Lite Checklist

**Last Updated:** 2026-07-29  
**Status: Implemented** — Stage 47 **lite** done enough (favorites list store filter)

> Complements Stage 1–46. Live map: [IMPLEMENTATION_STATUS.md](./IMPLEMENTATION_STATUS.md)

---

## A. List filter (done enough)

| # | Check | How |
| --- | --- | --- |
| A1 | Query | `GET /favorites?storeId=` |
| A2 | Result | Only items with that `storeId` |
| A3 | Invalid | Non-UUID storeId → 400 |

---

## B. Client + UI (done enough)

| # | Check | How |
| --- | --- | --- |
| B1 | Client | `listFavorites({ storeId })` |
| B2 | Buyer | Loads favorites for selected store when set |

---

## C. Quality gate

| # | Check | How |
| --- | --- | --- |
| C1 | `pnpm typecheck` | |
| C2 | `pnpm test` | |
| C3 | `pnpm check:api-contract` | |
| C4 | `pnpm demo:e2e` | `?storeId=` assert |

---

## D. Deferred

- Quantity > 1 per favorite
- Soft-delete with restore
