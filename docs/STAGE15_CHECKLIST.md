# Stage 15 Lite Checklist

**Last Updated:** 2026-07-26  
**Status: Implemented** — Stage 15 **lite** done enough (promo codes at checkout)

> Complements Stage 1–14. Live map: [IMPLEMENTATION_STATUS.md](./IMPLEMENTATION_STATUS.md)

---

## A. Promos (done enough)

| # | Check | How |
| --- | --- | --- |
| A1 | List | `GET /config/promos` → FREEDEL, SAVE50, WELCOME20 |
| A2 | Get | `GET /config/promos/:code` |
| A3 | Checkout | `POST /cart/checkout` `{ promoCode }` |
| A4 | FREEDEL | `appliedDeliveryFeePaisa = 0`, `freeDeliveryApplied` |
| A5 | Fixed | SAVE50 / WELCOME20 subtract `discountPaisa` (min subtotal enforced) |
| A6 | Flag | `promos_enabled` kill switch ignores codes |
| A7 | Overlay | Redis `werone:promos` partial merge |
| A8 | UI | buyer-web promo presets + input |
| A9 | Smoke | `pnpm demo:e2e` FREEDEL + tip on cart checkout |

---

## B. Quality gate

| # | Check | How |
| --- | --- | --- |
| B1 | `pnpm typecheck` | |
| B2 | `pnpm test` | |
| B3 | `pnpm check:api-contract` | |

---

## C. Deferred

- Redemption limits / per-user once
- Percentage promos
- Stacking rules
- Admin promo write API
