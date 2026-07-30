# Stage 46 Lite Checklist

**Last Updated:** 2026-07-29  
**Status: Implemented** — Stage 46 **lite** done enough (checkout auto-trim stock)

> Complements Stage 1–45. Live map: [IMPLEMENTATION_STATUS.md](./IMPLEMENTATION_STATUS.md)

---

## A. Checkout trimStock (done enough)

| # | Check | How |
| --- | --- | --- |
| A1 | Body | `POST /cart/checkout` `{ trimStock?: true }` |
| A2 | Behavior | If stock short → `trimCartToStock` then re-check |
| A3 | Meta | `pricing.stockTrimmed` / `stockRemoved` when applied |
| A4 | Empty | All lines removed → `409 EMPTY_CART` |

---

## B. Client + UI (done enough)

| # | Check | How |
| --- | --- | --- |
| B1 | Client | `checkoutCart({ trimStock: true })` |
| B2 | Buyer | Stock-short cart → **Trim & checkout** sends `trimStock` |

---

## C. Quality gate

| # | Check | How |
| --- | --- | --- |
| C1 | `pnpm typecheck` | |
| C2 | `pnpm test` | |
| C3 | `pnpm check:api-contract` | |
| C4 | `pnpm demo:e2e` | checkout with `trimStock: true` |

---

## D. Deferred

- Soft-reserve on add-to-cart
- Always-on auto-trim without flag
