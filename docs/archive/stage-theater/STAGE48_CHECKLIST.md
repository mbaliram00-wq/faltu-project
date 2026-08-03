# Stage 48 Lite Checklist

**Last Updated:** 2026-07-29  
**Status: Implemented** — Stage 48 **lite** done enough (favorites→cart quantity)

> Complements Stage 1–47. Live map: [IMPLEMENTATION_STATUS.md](./IMPLEMENTATION_STATUS.md)

---

## A. Quantity (done enough)

| # | Check | How |
| --- | --- | --- |
| A1 | Body | `POST /favorites/to-cart` `{ quantity?: 1–99 }` (default 1) |
| A2 | Merge | Uses `addItem` so stock cap (Stage 44) applies |
| A3 | Demo | to-cart with `quantity: 2` |

---

## B. Quality gate

| # | Check | How |
| --- | --- | --- |
| B1 | `pnpm typecheck` | |
| B2 | `pnpm test` | |
| B3 | `pnpm check:api-contract` | |
| B4 | `pnpm demo:e2e` | quantity: 2 |

---

## C. Deferred

- Per-favorite stored default qty
