# Stage 16 Lite Checklist

**Last Updated:** 2026-07-26  
**Status: Implemented** — Stage 16 **lite** done enough (percent promos + admin promo write)

> Complements Stage 1–15. Live map: [IMPLEMENTATION_STATUS.md](./IMPLEMENTATION_STATUS.md)

---

## A. Percent promos (done enough)

| # | Check | How |
| --- | --- | --- |
| A1 | Kind | `percent_discount` with `discountPercent` 0–100 |
| A2 | Code | `PCT10` — 10% off, min subtotal ₹50 |
| A3 | Checkout | Cart passes `discountPercent` → order clamps to subtotal |
| A4 | Resolve | `resolvePromo` returns computed `discountPaisa` for known subtotal |

---

## B. Admin promo write (done enough)

| # | Check | How |
| --- | --- | --- |
| B1 | API | `PATCH /config/promos/:code` admin only |
| B2 | Overlay | Redis `werone:promos` merge |
| B3 | Client | `api-client` `updatePromo` |
| B4 | Smoke | `pnpm demo:e2e` admin patches PCT10 12→10 |

---

## C. Quality gate

| # | Check | How |
| --- | --- | --- |
| C1 | `pnpm typecheck` | |
| C2 | `pnpm test` | |
| C3 | `pnpm check:api-contract` | |

---

## D. Deferred

- Redemption limits / once-per-user
- Stacking multiple promos
- Creating new promo codes (only built-in keys writable)
