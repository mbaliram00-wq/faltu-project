# Stage 17 Lite Checklist

**Last Updated:** 2026-07-26  
**Status: Implemented** — Stage 17 **lite** done enough (buyer order ratings)

> Complements Stage 1–16. Live map: [IMPLEMENTATION_STATUS.md](./IMPLEMENTATION_STATUS.md)

---

## A. Rating API (done enough)

| # | Check | How |
| --- | --- | --- |
| A1 | Body | `POST /orders/:id/rating` `{ stars: 1–5, comment?: string }` |
| A2 | Auth | Buyer owner only; `201` on create |
| A3 | Gate | Status post-delivery (`DELIVERED` / return path / `SETTLED`) |
| A4 | Once | Second rate → `409 ALREADY_RATED` |
| A5 | Read | `GET /orders/:id/rating` → rating or `404` |
| A6 | Store | Redis `werone:order:rating:{orderId}` (+ memory fallback) |

---

## B. Timeline + UI (done enough)

| # | Check | How |
| --- | --- | --- |
| B1 | Timeline | `rating: OrderRating \| null`, `actions.canRate` |
| B2 | Client | `api-client` `rateOrder` / `getOrderRating` |
| B3 | Buyer | **Rate** button + 1–5★ chips on Track panel |

---

## C. Quality gate

| # | Check | How |
| --- | --- | --- |
| C1 | `pnpm typecheck` | |
| C2 | `pnpm test` | |
| C3 | `pnpm check:api-contract` | |
| C4 | `pnpm demo:e2e` | rates a delivered order |

---

## D. Deferred

- Prisma `Review` table / multi-entity (store/rider) ratings
- ~~Edit or delete rating~~ → **Stage 37** (delete; re-rate)
- ~~Aggregate store rating on catalog~~ → **Stage 18**
- Feature flag kill-switch
