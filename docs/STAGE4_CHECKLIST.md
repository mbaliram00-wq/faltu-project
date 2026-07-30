# Stage 4 Lite Checklist

**Last Updated:** 2026-07-25  
**Status: Implemented** — Stage 4 **lite** done enough (5 min add-items + ledger payment bump)

> Complements Stage 1–3 checklists. Live map: [IMPLEMENTATION_STATUS.md](./IMPLEMENTATION_STATUS.md)

---

## A. Add items after checkout

| # | Check | How |
| --- | --- | --- |
| A1 | API | `POST /orders/:id/items` `{ items: [{ productId, quantity }] }` as buyer |
| A2 | Window | Only while status is `PAYMENT_CONFIRMED` and ≤5 min after PAYMENT_CONFIRMED event |
| A3 | Stock | HARD reserve for new lines; totalPaisa increases |
| A4 | Payment ledger | `payment.amountPaisa` raised to match order total (no PSP re-capture) |
| A5 | Response meta | `addItemsWindowMsRemaining`, `addItemsExpiresAt`, `paymentAmountPaisa`, `addedPaisa` |
| A6 | ACL | Buyer owner only (not partner/admin) |
| A7 | UI | buyer-web/mobile **Add to order** + window seconds remaining |
| A8 | Smoke | `pnpm demo:e2e` add-items after pay; payment amount matches total |

---

## B. Quality gate

| # | Check | How |
| --- | --- | --- |
| B1 | `pnpm typecheck` | |
| B2 | `pnpm test` | |
| B3 | `pnpm check:api-contract` | |

---

## C. Deferred

- Real PSP incremental capture / new charge
- Partial cancel of added lines
- Admin force-add
