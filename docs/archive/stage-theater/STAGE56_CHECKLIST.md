# Stage 56 Lite Checklist

**Last Updated:** 2026-07-29  
**Status: Implemented** — Stage 56 **lite** done enough (delete post-delivery tip)

> Complements Stage 1–55. Live map: [IMPLEMENTATION_STATUS.md](./IMPLEMENTATION_STATUS.md)

---

## A. Tip delete (done enough)

| # | Check | How |
| --- | --- | --- |
| A1 | Route | `DELETE /orders/:id/tip` → `{ deleted: true, orderId }` |
| A2 | Gate | Must exist (`404`); post-delivery only |
| A3 | Timeline | `canDeleteTip` when tip set |
| A4 | Re-add | After delete, `canAddTip` true again |
| A5 | Client | `deleteOrderTip` |
| A6 | Buyer | Remove tip button |

---

## B. Quality gate

| # | Check | How |
| --- | --- | --- |
| B1 | `pnpm typecheck` | |
| B2 | `pnpm test` | |
| B3 | `pnpm check:api-contract` | |
| B4 | `pnpm demo:e2e` | DELETE tip + re-add |

---

## C. Deferred

- Tip → PSP reverse
- Soft-delete audit trail
