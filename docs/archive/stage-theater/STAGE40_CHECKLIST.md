# Stage 40 Lite Checklist

**Last Updated:** 2026-07-29  
**Status: Implemented** — Stage 40 **lite** done enough (post-delivery tip add-on)

> Complements Stage 1–39. Live map: [IMPLEMENTATION_STATUS.md](./IMPLEMENTATION_STATUS.md)

---

## A. Post-delivery tip (done enough)

| # | Check | How |
| --- | --- | --- |
| A1 | Route | `POST /orders/:id/tip` `{ tipPaisa }` (1–50000) → 201 |
| A2 | Who | Buyer owner only |
| A3 | When | Post-delivery statuses (same as rateable) |
| A4 | Once | Second call → 409 `TIP_ALREADY_SET` |
| A5 | Store | Redis `werone:order:tip-extra:{id}` |
| A6 | Scope | **Does not** change `order.totalPaisa` or PSP |
| A7 | Timeline | `tipExtraPaisa` + `actions.canAddTip` |

---

## B. Client + UI (done enough)

| # | Check | How |
| --- | --- | --- |
| B1 | Client | `addOrderTip(id, tipPaisa)` |
| B2 | Buyer | Track **Extra tip** presets when `canAddTip` |

---

## C. Quality gate

| # | Check | How |
| --- | --- | --- |
| C1 | `pnpm typecheck` | |
| C2 | `pnpm test` | |
| C3 | `pnpm check:api-contract` | |
| C4 | `pnpm demo:e2e` | tip after rate flow |

---

## D. Deferred

- Tip share to rider payout ledger / PSP capture
- Edit tip amount
