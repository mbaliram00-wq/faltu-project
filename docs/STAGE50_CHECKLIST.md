# Stage 50 Lite Checklist

**Last Updated:** 2026-07-29  
**Status: Implemented** — Stage 50 **lite** done enough (bulk cart quantities)

> Complements Stage 1–49. Live map: [IMPLEMENTATION_STATUS.md](./IMPLEMENTATION_STATUS.md)

---

## A. Bulk set qty (done enough)

| # | Check | How |
| --- | --- | --- |
| A1 | Route | `PATCH /cart/items` `{ items: [{ productId, quantity }] }` (max 50) |
| A2 | Missing | Lines not in cart skipped (not 404) |
| A3 | Remove | `quantity: 0` removes line |
| A4 | Stock | Per-line Stage 41 cap when stock check on |

---

## B. Client + UI (done enough)

| # | Check | How |
| --- | --- | --- |
| B1 | Client | `setCartItemQuantities(items)` |
| B2 | Demo | bulk PATCH then restore qty 1 |

---

## C. Quality gate

| # | Check | How |
| --- | --- | --- |
| C1 | `pnpm typecheck` | |
| C2 | `pnpm test` | |
| C3 | `pnpm check:api-contract` | |
| C4 | `pnpm demo:e2e` | bulk set |

---

## D. Deferred

- Buyer bulk UI editor
