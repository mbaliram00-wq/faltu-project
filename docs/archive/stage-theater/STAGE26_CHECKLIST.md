# Stage 26 Lite Checklist

**Last Updated:** 2026-07-26  
**Status: Implemented** — Stage 26 **lite** done enough (trim cart to available stock)

> Complements Stage 1–25. Live map: [IMPLEMENTATION_STATUS.md](./IMPLEMENTATION_STATUS.md)

---

## A. Trim stock (done enough)

| # | Check | How |
| --- | --- | --- |
| A1 | API | `POST /cart/trim-stock` |
| A2 | Reduce | qty &gt; available → set qty = available |
| A3 | Remove | available 0 → drop line |
| A4 | Response | `{ cart, trimmed, removed, stock }` |
| A5 | No-op | Already ok → trimmed 0 |

---

## B. Client + UI (done enough)

| # | Check | How |
| --- | --- | --- |
| B1 | Client | `trimCartStock()` |
| B2 | Buyer | **Trim stock** when cart shows short |

---

## C. Quality gate

| # | Check | How |
| --- | --- | --- |
| C1 | `pnpm typecheck` | |
| C2 | `pnpm test` | |
| C3 | `pnpm check:api-contract` | |
| C4 | `pnpm demo:e2e` | trim no-op when ok |

---

## D. Deferred

- Soft-reserve on add-to-cart (HARD slot) — Stage 44 is check-only
- ~~Auto-trim on stock-check failure without button~~ → **Stage 46** (checkout `trimStock`)
- Partial multi-store carts
