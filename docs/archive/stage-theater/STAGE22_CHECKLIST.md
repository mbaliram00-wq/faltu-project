# Stage 22 Lite Checklist

**Last Updated:** 2026-07-26  
**Status: Implemented** — Stage 22 **lite** done enough (set cart line quantity)

> Complements Stage 1–21. Live map: [IMPLEMENTATION_STATUS.md](./IMPLEMENTATION_STATUS.md)

---

## A. Set quantity API (done enough)

| # | Check | How |
| --- | --- | --- |
| A1 | Route | `PATCH /cart/items/:productId` `{ quantity: 0–99 }` |
| A2 | Absolute | Sets exact qty (does not merge) |
| A3 | Zero | `quantity: 0` removes line |
| A4 | Missing | Product not in cart → `404` |

---

## B. Client + UI (done enough)

| # | Check | How |
| --- | --- | --- |
| B1 | Client | `setCartItemQuantity(productId, quantity)` |
| B2 | Buyer | Cart **+** / **−** qty controls |

---

## C. Quality gate

| # | Check | How |
| --- | --- | --- |
| C1 | `pnpm typecheck` | |
| C2 | `pnpm test` | |
| C3 | `pnpm check:api-contract` | |
| C4 | `pnpm demo:e2e` | set qty 2 → 1 |

---

## D. Deferred

- ~~Stock cap check on set quantity~~ → **Stage 41**
- ~~Bulk patch multiple lines~~ → **Stage 50**
