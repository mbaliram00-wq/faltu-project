# Stage 29 Lite Checklist

**Last Updated:** 2026-07-26  
**Status: Implemented** — Stage 29 **lite** done enough (cancel reason)

> Complements Stage 1–28. Live map: [IMPLEMENTATION_STATUS.md](./IMPLEMENTATION_STATUS.md)

---

## A. Cancel reason (done enough)

| # | Check | How |
| --- | --- | --- |
| A1 | Body | `POST /orders/:id/cancel` optional `{ reason }` max 200 |
| A2 | Store | Redis `werone:order:cancel-reason:{orderId}` |
| A3 | Response | `cancelReason` on cancel result |
| A4 | Timeline | `cancelReason` on `GET /orders/:id/timeline` |

---

## B. Client + UI (done enough)

| # | Check | How |
| --- | --- | --- |
| B1 | Client | `cancelOrder(id, { reason? })` |
| B2 | Buyer | Prompt for reason on Cancel |

---

## C. Quality gate

| # | Check | How |
| --- | --- | --- |
| C1 | `pnpm typecheck` | |
| C2 | `pnpm test` | |
| C3 | `pnpm check:api-contract` | |
| C4 | `pnpm demo:e2e` | cancel with reason + timeline |

---

## D. Deferred

- ~~Structured cancel reason codes~~ → **Stage 31**
- Prisma column for audit
- Require reason for ops cancels only
