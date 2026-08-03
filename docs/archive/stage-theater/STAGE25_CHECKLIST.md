# Stage 25 Lite Checklist

**Last Updated:** 2026-07-26  
**Status: Implemented** — Stage 25 **lite** done enough (cart pre-checkout stock check)

> Complements Stage 1–24. Live map: [IMPLEMENTATION_STATUS.md](./IMPLEMENTATION_STATUS.md)

---

## A. Stock check (done enough)

| # | Check | How |
| --- | --- | --- |
| A1 | API | `GET /cart/stock-check` → `{ ok, storeId, lines[] }` |
| A2 | Checkout | Fail with `409 CART_INSUFFICIENT_STOCK` when short |
| A3 | Pure | `evaluateCartStock(items, availableMap)` |
| A4 | Hook | `getAvailableForCart` at composition root |
| A5 | Flag | `cart_stock_check` (default on; missing hook = skip) |

---

## B. Client + UI (done enough)

| # | Check | How |
| --- | --- | --- |
| B1 | Client | `checkCartStock()` |
| B2 | Buyer | Stock badge on cart; short lines annotated; checkout disabled when short |

---

## C. Quality gate

| # | Check | How |
| --- | --- | --- |
| C1 | `pnpm typecheck` | |
| C2 | `pnpm test` | |
| C3 | `pnpm check:api-contract` | |
| C4 | `pnpm demo:e2e` | stock-check ok on seed cart |

---

## D. Deferred

- Soft-reserve on add-to-cart
- ~~Auto-trim qty to available~~ → **Stage 26**
- Partial checkout of available lines only
