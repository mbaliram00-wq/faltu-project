# Stage 9 Lite Checklist

**Last Updated:** 2026-07-25  
**Status: Implemented** — Stage 9 **lite** done enough (auto ledger refund on return complete)

> Complements Stage 1–8. Live map: [IMPLEMENTATION_STATUS.md](./IMPLEMENTATION_STATUS.md)  
> Builds on [STAGE6_CHECKLIST.md](./STAGE6_CHECKLIST.md) / [REVERSE_LOGISTICS.md](./REVERSE_LOGISTICS.md)

---

## A. Auto-refund on return complete (done enough)

| # | Check | How |
| --- | --- | --- |
| A1 | Hook | `onReturnCompleted` after `RETURN_REQUESTED` → `RETURNED` |
| A2 | Payment | CONFIRMED payment → ledger `REFUNDED` via `markRefunded` (no PSP) |
| A3 | Order status | Order stays `RETURNED` (cannot cancel post-delivery) |
| A4 | Response | `POST /orders/:id/return/complete` includes `refund: { paymentId, paymentStatus, amountPaisa }` |
| A5 | Flag | `auto_refund_on_return` kill switch skips refund |
| A6 | Best-effort | Missing payment / refund error does not roll back return/stock |
| A7 | Smoke | `pnpm demo:e2e` return complete → payment REFUNDED |

---

## B. Quality gate

| # | Check | How |
| --- | --- | --- |
| B1 | `pnpm typecheck` | |
| B2 | `pnpm test` | |
| B3 | `pnpm check:api-contract` | |

---

## C. Deferred

- Real PSP refund capture
- Partial-line refunds
- Order status `REFUNDED` edge from `RETURNED`
- Coupon credit on quality claim
