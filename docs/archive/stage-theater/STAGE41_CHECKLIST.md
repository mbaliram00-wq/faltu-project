# Stage 41 Lite Checklist

**Last Updated:** 2026-07-29  
**Status: Implemented** — Stage 41 **lite** done enough (stock cap on set quantity)

> Complements Stage 1–40. Live map: [IMPLEMENTATION_STATUS.md](./IMPLEMENTATION_STATUS.md)

---

## A. Stock cap (done enough)

| # | Check | How |
| --- | --- | --- |
| A1 | When | `PATCH /cart/items/:productId` with qty > 0 |
| A2 | Gate | `getAvailableForCart` wired + `cart_stock_check` on (missing flag = allow) |
| A3 | Fail | `409` `CART_INSUFFICIENT_STOCK` with `{ productId, quantity, available }` |
| A4 | Pass | qty ≤ available; qty `0` always removes |

---

## B. Quality gate

| # | Check | How |
| --- | --- | --- |
| B1 | `pnpm typecheck` | |
| B2 | `pnpm test` | |
| B3 | `pnpm check:api-contract` | |
| B4 | `pnpm demo:e2e` | qty 99 → 409; cart unchanged |

---

## C. Deferred

- Bulk patch multiple lines
- ~~Stock cap on add-to-cart~~ → **Stage 44**
- Soft-reserve on add-to-cart (HARD slot)
- Auto-clamp qty instead of reject
