# Stage 35 Lite Checklist

**Last Updated:** 2026-07-29  
**Status: Implemented** — Stage 35 **lite** done enough (catalog `inStock` filter)

> Complements Stage 1–34. Live map: [IMPLEMENTATION_STATUS.md](./IMPLEMENTATION_STATUS.md)

---

## A. In-stock filter (done enough)

| # | Check | How |
| --- | --- | --- |
| A1 | Query | `GET /catalog/search?inStock=true` (+ store products list) |
| A2 | Rule | After stock attach, keep `available > 0` only |
| A3 | Unknown stock | `available === null` lines dropped when filter on |
| A4 | Synonyms | `true` / `1` / `yes` |

---

## B. Client + UI (done enough)

| # | Check | How |
| --- | --- | --- |
| B1 | Client | `searchCatalog` / `listStoreProducts` `{ inStock: true }` |
| B2 | Buyer | **All stock** / **In stock** toggle |

---

## C. Quality gate

| # | Check | How |
| --- | --- | --- |
| C1 | `pnpm typecheck` | |
| C2 | `pnpm test` | |
| C3 | `pnpm check:api-contract` | |
| C4 | `pnpm demo:e2e` | catalog `inStock=true` |

---

## D. Deferred

- Typesense stock field / CDC (filter at index)
- Soft-reserve on add-to-cart
