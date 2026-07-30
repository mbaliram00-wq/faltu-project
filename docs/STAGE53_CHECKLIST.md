# Stage 53 Lite Checklist

**Last Updated:** 2026-07-29  
**Status: Implemented** — Stage 53 **lite** done enough (notification type filter)

> Complements Stage 1–52. Live map: [IMPLEMENTATION_STATUS.md](./IMPLEMENTATION_STATUS.md)

---

## A. Type filter (done enough)

| # | Check | How |
| --- | --- | --- |
| A1 | Query | `GET /notifications?type=ORDER_STATUS` exact match |
| A2 | Compose | Works with `?unreadOnly=` + `?limit=` |
| A3 | Client | `listNotifications({ type })` |
| A4 | Buyer | Type toggle (ORDER_STATUS / any) |
| A5 | Unit | `notification.test` Stage 53 type filter |

---

## B. Quality gate

| # | Check | How |
| --- | --- | --- |
| B1 | `pnpm typecheck` | |
| B2 | `pnpm test` | |
| B3 | `pnpm check:api-contract` | |
| B4 | `pnpm demo:e2e` | `?type=ORDER_STATUS` |

---

## C. Deferred

- Multi-type / prefix match
- Faceted type counts in list response
