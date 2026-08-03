# Stage 12 Lite Checklist

**Last Updated:** 2026-07-25  
**Status: Implemented** — Stage 12 **lite** done enough (order timeline + ops return/settle UI)

> Complements Stage 1–11. Live map: [IMPLEMENTATION_STATUS.md](./IMPLEMENTATION_STATUS.md)

---

## A. Timeline API (done enough)

| # | Check | How |
| --- | --- | --- |
| A1 | Endpoint | `GET /orders/:id/timeline` JWT + order ACL |
| A2 | Payload | status, events[], actions `{ canCancel, canReturn, canCompleteReturn, canSettle }` |
| A3 | Flags | Role-aware (buyer vs partner vs support) |
| A4 | Client | api-client `getOrderTimeline` |
| A5 | Smoke | `pnpm demo:e2e` asserts timeline after lifecycle |

---

## B. Ops UI (done enough)

| # | Check | How |
| --- | --- | --- |
| B1 | partner-web | **Complete return** on `RETURN_REQUESTED` |
| B2 | support-web | Complete return + **Settle** on lookup |
| B3 | admin-web | Complete return + Settle + timeline via Events |

---

## C. Quality gate

| # | Check | How |
| --- | --- | --- |
| C1 | `pnpm typecheck` | |
| C2 | `pnpm test` | |
| C3 | `pnpm check:api-contract` | |

---

## D. Deferred

- Buyer tracking map UI
- Push notifications on each timeline step
- ETA minutes from live rider GPS
