# Stage 39 Lite Checklist

**Last Updated:** 2026-07-29  
**Status: Implemented** — Stage 39 **lite** done enough (custom tip free-text)

> Complements Stage 1–38. Live map: [IMPLEMENTATION_STATUS.md](./IMPLEMENTATION_STATUS.md)

---

## A. Custom tip (done enough)

| # | Check | How |
| --- | --- | --- |
| A1 | API | Existing `tipPaisa` 0–50000 (any integer; not only presets) |
| A2 | Buyer | Custom ₹ input → paisa (`Math.round(rupees * 100)`) |
| A3 | Clamp | UI clamps to ₹500 (API max) |
| A4 | Demo | Checkout with non-preset `tipPaisa: 1250` |

---

## B. Quality gate

| # | Check | How |
| --- | --- | --- |
| B1 | `pnpm typecheck` | |
| B2 | `pnpm test` | |
| B3 | `pnpm check:api-contract` | |
| B4 | `pnpm demo:e2e` | custom tip assert |

---

## C. Deferred

- Tip share to rider payout ledger / PSP capture
- ~~Post-delivery tip add-on~~ → **Stage 40**
