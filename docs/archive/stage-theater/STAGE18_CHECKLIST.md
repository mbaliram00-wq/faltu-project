# Stage 18 Lite Checklist

**Last Updated:** 2026-07-26  
**Status: Implemented** — Stage 18 **lite** done enough (store rating aggregates)

> Complements Stage 1–17. Live map: [IMPLEMENTATION_STATUS.md](./IMPLEMENTATION_STATUS.md)

---

## A. Aggregate on rate (done enough)

| # | Check | How |
| --- | --- | --- |
| A1 | Key | Redis `werone:store:rating:{storeId}` `{ sum, count }` |
| A2 | Write | `rateOrder` calls `applyStoreRating` after order rating save |
| A3 | Math | `average` = round(sum/count, 1 decimal) |
| A4 | Memory | In-process fallback when no KV (tests / Redis down) |

---

## B. Catalog embed (done enough)

| # | Check | How |
| --- | --- | --- |
| B1 | Hook | Catalog `getStoreRating` dep at composition root |
| B2 | API | `GET /stores` + `GET /stores/:id` → `rating: { average, count } \| null` |
| B3 | Client | Store type includes optional `rating` |
| B4 | Buyer | Store select shows `· 4.5★ (n)` when present |

---

## C. Quality gate

| # | Check | How |
| --- | --- | --- |
| C1 | `pnpm typecheck` | |
| C2 | `pnpm test` | |
| C3 | `pnpm check:api-contract` | |
| C4 | `pnpm demo:e2e` | after rate, store has aggregate |

---

## D. Deferred

- Prisma-backed ratings / rebuild-from-source job
- Weighted / time-decayed averages
- Separate store vs rider ratings
- Typesense store rating field
