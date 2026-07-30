# Stage 14 Lite Checklist

**Last Updated:** 2026-07-26  
**Status: Implemented** — Stage 14 **lite** done enough (rider tip on cart checkout)

> Complements Stage 1–13. Live map: [IMPLEMENTATION_STATUS.md](./IMPLEMENTATION_STATUS.md)

---

## A. Tips (done enough)

| # | Check | How |
| --- | --- | --- |
| A1 | Body | `POST /cart/checkout` `{ tipPaisa?: 0–50000 }` |
| A2 | Total | `order.totalPaisa = subtotal + deliveryFee + tip` |
| A3 | Pricing | Response `pricing.tipPaisa` |
| A4 | Flag | `tips_enabled` kill switch ignores tip (charges 0) |
| A5 | UI | buyer-web tip presets None / ₹10 / ₹20 / ₹50 |
| A6 | Smoke | `pnpm demo:e2e` tip 2000 paisa on cart checkout |

---

## B. Quality gate

| # | Check | How |
| --- | --- | --- |
| B1 | `pnpm typecheck` | |
| B2 | `pnpm test` | |
| B3 | `pnpm check:api-contract` | |

---

## C. Deferred

- Tip share to rider payout ledger / PSP capture
- ~~Post-delivery tip add-on~~ → **Stage 40** (Redis ledger only)
- ~~Custom tip free-text input~~ → **Stage 39**
