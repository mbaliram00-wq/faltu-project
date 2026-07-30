# Stage 61 Lite Checklist

**Last Updated:** 2026-07-29  
**Status: Implemented** — Stage 61 **lite** done enough (favorites list limit)

> Complements Stage 1–60. Live map: [IMPLEMENTATION_STATUS.md](./IMPLEMENTATION_STATUS.md)

---

## A. Limit (done enough)

| # | Check | How |
| --- | --- | --- |
| A1 | Query | `GET /favorites?limit=1…200` |
| A2 | Compose | Works with `?storeId=` |
| A3 | Client | `listFavorites({ limit })` |
| A4 | Unit + demo | limit 1 |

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

- Offset / cursor on favorites
