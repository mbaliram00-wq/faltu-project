# Stage 10 Lite Checklist

**Last Updated:** 2026-07-25  
**Status: Implemented** — Stage 10 **lite** done enough (auto ledger refund on pre-delivery cancel)

> Complements Stage 1–9. Live map: [IMPLEMENTATION_STATUS.md](./IMPLEMENTATION_STATUS.md)

---

## A. Cancel + auto-refund (done enough)

| # | Check | How |
| --- | --- | --- |
| A1 | API | `POST /orders/:id/cancel` when `CANCELLED` transition is legal |
| A2 | Stock | Releases HARD → AVAILABLE |
| A3 | Payment | CONFIRMED → ledger `REFUNDED` when flag `auto_refund_on_cancel` on |
| A4 | Order status | Often ends `REFUNDED` (`CANCELLED` → `REFUNDED` via advance) |
| A5 | Response | `{ …order, refund: { paymentId, paymentStatus, amountPaisa } \| null }` |
| A6 | Flag | Kill switch skips refund (order still CANCELLED) |
| A7 | UI | buyer-web **Cancel** on pre-ship statuses |
| A8 | Smoke | `pnpm demo:e2e` pay → cancel → payment REFUNDED |

---

## B. Quality gate

| # | Check | How |
| --- | --- | --- |
| B1 | `pnpm typecheck` | |
| B2 | `pnpm test` | |
| B3 | `pnpm check:api-contract` | |

---

## C. Deferred

- Real PSP refund
- Partial cancel of lines only
- Cancel fees / restocking fee
