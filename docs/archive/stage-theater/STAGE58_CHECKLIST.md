# Stage 58 Lite Checklist

**Last Updated:** 2026-07-29  
**Status: Implemented** — Stage 58 **lite** done enough (orders list offset)

> Complements Stage 1–57. Live map: [IMPLEMENTATION_STATUS.md](./IMPLEMENTATION_STATUS.md)

---

## A. Offset pagination (done enough)

| # | Check | How |
| --- | --- | --- |
| A1 | Query | `GET /orders?offset=0…10000` (default 0) |
| A2 | Compose | Works with `?limit=` + `?status=` |
| A3 | Paths | Buyer / store / admin list |
| A4 | Client | `listOrders({ offset })` |

---

## B. Quality gate

| # | Check | How |
| --- | --- | --- |
| B1 | `pnpm typecheck` | |
| B2 | `pnpm test` | |
| B3 | `pnpm check:api-contract` | |
| B4 | `pnpm demo:e2e` | `offset=0` with limit |

---

## C. Deferred

- Cursor-based pagination
- Total count header
