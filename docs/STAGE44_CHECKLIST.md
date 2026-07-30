# Stage 44 Lite Checklist

**Last Updated:** 2026-07-29  
**Status: Implemented** — Stage 44 **lite** done enough (stock cap on add-to-cart)

> Complements Stage 1–43. Live map: [IMPLEMENTATION_STATUS.md](./IMPLEMENTATION_STATUS.md)

---

## A. Add stock cap (done enough)

| # | Check | How |
| --- | --- | --- |
| A1 | Route | `POST /cart/items` resulting qty after merge |
| A2 | Gate | Same as Stage 41 (`getAvailableForCart` + `cart_stock_check`) |
| A3 | Fail | `409 CART_INSUFFICIENT_STOCK` |
| A4 | Scope | Soft check only — no inventory reserve (still deferred) |

---

## B. Quality gate

| # | Check | How |
| --- | --- | --- |
| B1 | `pnpm typecheck` | |
| B2 | `pnpm test` | |
| B3 | `pnpm check:api-contract` | |
| B4 | `pnpm demo:e2e` | add qty 99 → 409 |

---

## C. Deferred

- Soft-reserve on add-to-cart (HARD slot)
- Auto-trim on stock-check failure without button
