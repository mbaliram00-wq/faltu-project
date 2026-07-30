# Stage 55 Lite Checklist

**Last Updated:** 2026-07-29  
**Status: Implemented** — Stage 55 **lite** done enough (edit post-delivery tip)

> Complements Stage 1–54. Live map: [IMPLEMENTATION_STATUS.md](./IMPLEMENTATION_STATUS.md)

---

## A. Tip edit (done enough)

| # | Check | How |
| --- | --- | --- |
| A1 | Route | `PATCH /orders/:id/tip` `{ tipPaisa }` |
| A2 | Gate | Must already have tip (`404` Tip); post-delivery only |
| A3 | Timeline | `canEditTip` when tip set; `canAddTip` false |
| A4 | Storage | Redis tip-extra only (no PSP / total) |
| A5 | Client | `updateOrderTip` |
| A6 | Buyer | Edit tip presets when `canEditTip` |
| A7 | Unit | order.test Stage 55 edit after add |

---

## B. Quality gate

| # | Check | How |
| --- | --- | --- |
| B1 | `pnpm typecheck` | |
| B2 | `pnpm test` | |
| B3 | `pnpm check:api-contract` | |
| B4 | `pnpm demo:e2e` | PATCH tip 1500→2500 |

---

## C. Deferred

- Tip → PSP capture / order total
- Tip delete (zero out)
- Rider payout split
