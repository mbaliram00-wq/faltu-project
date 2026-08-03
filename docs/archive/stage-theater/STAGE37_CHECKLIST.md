# Stage 37 Lite Checklist

**Last Updated:** 2026-07-29  
**Status: Implemented** — Stage 37 **lite** done enough (delete order rating)

> Complements Stage 1–36. Live map: [IMPLEMENTATION_STATUS.md](./IMPLEMENTATION_STATUS.md)

---

## A. Delete rating (done enough)

| # | Check | How |
| --- | --- | --- |
| A1 | Route | `DELETE /orders/:id/rating` → `{ deleted: true, orderId }` |
| A2 | Who | Buyer owner only |
| A3 | Store | Clears Redis `werone:order:rating:{id}` (+ memory) |
| A4 | Aggregate | Best-effort reverse of store rating sum/count |
| A5 | Timeline | `actions.canDeleteRating`; after delete `canRate` true again |

---

## B. Client + UI (done enough)

| # | Check | How |
| --- | --- | --- |
| B1 | Client | `deleteOrderRating(id)` |
| B2 | Buyer | Track **Remove rating** when rated |

---

## C. Quality gate

| # | Check | How |
| --- | --- | --- |
| C1 | `pnpm typecheck` | |
| C2 | `pnpm test` | |
| C3 | `pnpm check:api-contract` | |
| C4 | `pnpm demo:e2e` | delete + re-rate |

---

## D. Deferred

- ~~Edit rating in place (stars/comment without delete)~~ → **Stage 51**
- Prisma `Review` table
- Weighted / time-decayed store averages
