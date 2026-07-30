# Stage 51 Lite Checklist

**Last Updated:** 2026-07-29  
**Status: Implemented** — Stage 51 **lite** done enough (edit order rating)

> Complements Stage 1–50. Live map: [IMPLEMENTATION_STATUS.md](./IMPLEMENTATION_STATUS.md)

---

## A. Edit rating (done enough)

| # | Check | How |
| --- | --- | --- |
| A1 | Route | `PATCH /orders/:id/rating` `{ stars, comment? }` |
| A2 | Who | Buyer owner; rating must exist |
| A3 | Aggregate | Reverse old stars + apply new (count stable) |
| A4 | Meta | `updatedAt` on rating; timeline `canEditRating` |

---

## B. Client + UI (done enough)

| # | Check | How |
| --- | --- | --- |
| B1 | Client | `updateOrderRating(id, { stars, comment? })` |
| B2 | Buyer | Edit rate stars when `canEditRating` |

---

## C. Quality gate

| # | Check | How |
| --- | --- | --- |
| C1 | `pnpm typecheck` | |
| C2 | `pnpm test` | |
| C3 | `pnpm check:api-contract` | |
| C4 | `pnpm demo:e2e` | PATCH rating after re-rate |

---

## D. Deferred

- Prisma `Review` table
- Weighted / time-decayed averages
