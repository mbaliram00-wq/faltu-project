# Stage 42 Lite Checklist

**Last Updated:** 2026-07-29  
**Status: Implemented** — Stage 42 **lite** done enough (clear favorites after to-cart)

> Complements Stage 1–41. Live map: [IMPLEMENTATION_STATUS.md](./IMPLEMENTATION_STATUS.md)

---

## A. Clear after add (done enough)

| # | Check | How |
| --- | --- | --- |
| A1 | Body | `POST /favorites/to-cart` `{ clear?: boolean, productId? }` |
| A2 | Bulk | `clear: true` without productId → clear all after add |
| A3 | Single | `clear` + `productId` → remove only that favorite |
| A4 | Response | `cleared` count (0 when clear omitted) |

---

## B. Client + UI (done enough)

| # | Check | How |
| --- | --- | --- |
| B1 | Client | `favoritesToCart({ clear: true })` |
| B2 | Buyer | **Add → cart & clear** button |

---

## C. Quality gate

| # | Check | How |
| --- | --- | --- |
| C1 | `pnpm typecheck` | |
| C2 | `pnpm test` | |
| C3 | `pnpm check:api-contract` | |
| C4 | `pnpm demo:e2e` | to-cart clear=true |

---

## D. Deferred

- Choose store when favorites span multiple stores
- Quantity > 1 per favorite
