# Stage 45 Lite Checklist

**Last Updated:** 2026-07-29  
**Status: Implemented** — Stage 45 **lite** done enough (favorites→cart store picker)

> Complements Stage 1–44. Live map: [IMPLEMENTATION_STATUS.md](./IMPLEMENTATION_STATUS.md)

---

## A. Store picker (done enough)

| # | Check | How |
| --- | --- | --- |
| A1 | Body | `POST /favorites/to-cart` `{ storeId? }` |
| A2 | Default | Omit → first favorite's store (Stage 23) |
| A3 | Select | Only that store's favorites added; others `skipped` |
| A4 | Empty | No favorites for store → `409 FAVORITES_STORE_EMPTY` |

---

## B. Client + UI (done enough)

| # | Check | How |
| --- | --- | --- |
| B1 | Client | `favoritesToCart({ storeId })` |
| B2 | Buyer | Uses selected store when adding saved → cart |

---

## C. Quality gate

| # | Check | How |
| --- | --- | --- |
| C1 | `pnpm typecheck` | |
| C2 | `pnpm test` | |
| C3 | `pnpm check:api-contract` | |
| C4 | `pnpm demo:e2e` | to-cart with storeId |

---

## D. Deferred

- Quantity > 1 per favorite
- Multi-store cart (still single store)
