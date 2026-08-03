# Stage 11 Lite Checklist

**Last Updated:** 2026-07-25  
**Status: Implemented** — Stage 11 **lite** done enough (auto-settle after refund)

> Complements Stage 1–10. Live map: [IMPLEMENTATION_STATUS.md](./IMPLEMENTATION_STATUS.md)

---

## A. Settlement close (done enough)

| # | Check | How |
| --- | --- | --- |
| A1 | Edges | `RETURNED \| REFUNDED → SETTLEMENT_PENDING → SETTLED` |
| A2 | Auto | After return/cancel ledger refund when flag `auto_settle_on_refund` on |
| A3 | Manual | `POST /orders/:id/settle` admin/support/manager |
| A4 | Idempotent | Already `SETTLED` → 200 same status |
| A5 | Client | api-client `settleOrder` |
| A6 | Smoke | `pnpm demo:e2e` return/cancel end SETTLED (or REFUNDED if flag off) |

---

## B. Quality gate

| # | Check | How |
| --- | --- | --- |
| B1 | `pnpm typecheck` | |
| B2 | `pnpm test` | |
| B3 | `pnpm check:api-contract` | |

---

## C. Deferred

- Finance export / payout batches
- Multi-party settlement (rider + store)
- Partial settlement
