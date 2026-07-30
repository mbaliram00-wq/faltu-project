# Stage 52 Lite Checklist

**Last Updated:** 2026-07-29  
**Status: Implemented** — Stage 52 **lite** done enough (orders list limit)

> Complements Stage 1–51. Live map: [IMPLEMENTATION_STATUS.md](./IMPLEMENTATION_STATUS.md)

---

## A. List limit (done enough)

| # | Check | How |
| --- | --- | --- |
| A1 | Query | `GET /orders?limit=1…200` (default 200) |
| A2 | Scope | Buyer / store / admin list paths |
| A3 | Client | `listOrders({ limit, status? })` |
| A4 | Buyer | Status filter chips + `limit: 20` |

---

## B. Quality gate

| # | Check | How |
| --- | --- | --- |
| B1 | `pnpm typecheck` | |
| B2 | `pnpm test` | |
| B3 | `pnpm check:api-contract` | |
| B4 | `pnpm demo:e2e` | `?limit=1` |

---

## C. Deferred

- Cursor / offset pagination
- Cursor-based infinite scroll
