# Stage 24 Lite Checklist

**Last Updated:** 2026-07-26  
**Status: Implemented** — Stage 24 **lite** done enough (catalog available stock)

> Complements Stage 1–23. Live map: [IMPLEMENTATION_STATUS.md](./IMPLEMENTATION_STATUS.md)

---

## A. Stock embed (done enough)

| # | Check | How |
| --- | --- | --- |
| A1 | Field | `StoreProduct.available: number \| null` |
| A2 | Hook | Catalog `getAvailableByProduct(storeId, productIds)` |
| A3 | Wire | Monolith → `listStoreLevels` → AVAILABLE qty |
| A4 | Null | Hook missing → `available: null` |
| A5 | Zero | No stock rows → `available: 0` |
| A6 | Surfaces | `GET /catalog/search` + `GET /stores/:id/products` |

---

## B. Client + UI (done enough)

| # | Check | How |
| --- | --- | --- |
| B1 | Client | `StoreProduct.available` |
| B2 | Buyer | Shows “N left” / “out of stock”; disables buy when 0 |

---

## C. Quality gate

| # | Check | How |
| --- | --- | --- |
| C1 | `pnpm typecheck` | |
| C2 | `pnpm test` | |
| C3 | `pnpm check:api-contract` | |
| C4 | `pnpm demo:e2e` | search product has numeric `available` |

---

## D. Deferred

- Typesense stock field / CDC
- ~~Filter `?inStock=true`~~ → **Stage 35**
- ~~Cart pre-checkout stock validation~~ → **Stage 25**
