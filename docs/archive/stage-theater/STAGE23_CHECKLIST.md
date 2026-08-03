# Stage 23 Lite Checklist

**Last Updated:** 2026-07-26  
**Status: Implemented** — Stage 23 **lite** done enough (favorites → cart)

> Complements Stage 1–22. Live map: [IMPLEMENTATION_STATUS.md](./IMPLEMENTATION_STATUS.md)

---

## A. Favorites to cart (done enough)

| # | Check | How |
| --- | --- | --- |
| A1 | Route | `POST /favorites/to-cart` optional `{ productId }` |
| A2 | All | Omit productId → all favorites for first store |
| A3 | One | `productId` → that favorite only |
| A4 | Merge | Uses cart `addItem` (+1 qty) |
| A5 | Empty | No favorites → `409 EMPTY_FAVORITES` |
| A6 | Missing | Unknown productId → `404` |

---

## B. Client + UI (done enough)

| # | Check | How |
| --- | --- | --- |
| B1 | Client | `favoritesToCart(productId?)` |
| B2 | Buyer | **Add saved → cart** under product list |

---

## C. Quality gate

| # | Check | How |
| --- | --- | --- |
| C1 | `pnpm typecheck` | |
| C2 | `pnpm test` | |
| C3 | `pnpm check:api-contract` | |
| C4 | `pnpm demo:e2e` | favorites to-cart |

---

## D. Deferred

- ~~Choose store when favorites span multiple stores~~ → **Stage 45**
- ~~Quantity > 1 per favorite~~ → **Stage 48** (to-cart `quantity`)
- ~~Clear favorites after add~~ → **Stage 42**
