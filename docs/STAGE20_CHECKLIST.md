# Stage 20 Lite Checklist

**Last Updated:** 2026-07-26  
**Status: Implemented** — Stage 20 **lite** done enough (delivery notes)

> Complements Stage 1–19. Live map: [IMPLEMENTATION_STATUS.md](./IMPLEMENTATION_STATUS.md)

---

## A. Delivery note (done enough)

| # | Check | How |
| --- | --- | --- |
| A1 | Checkout | `POST /cart/checkout` optional `deliveryNote` (max 200) |
| A2 | Create | `POST /orders` optional `deliveryNote` |
| A3 | Store | Redis `werone:order:note:{orderId}` (+ memory fallback, 30d TTL) |
| A4 | Timeline | `GET /orders/:id/timeline` → `deliveryNote: string \| null` |
| A5 | Response | Checkout `order.deliveryNote` when set |

---

## B. Client + UI (done enough)

| # | Check | How |
| --- | --- | --- |
| B1 | Client | `checkoutCart({ deliveryNote })` |
| B2 | Buyer | Note field on cart; Track shows note |

---

## C. Quality gate

| # | Check | How |
| --- | --- | --- |
| C1 | `pnpm typecheck` | |
| C2 | `pnpm test` | |
| C3 | `pnpm check:api-contract` | |
| C4 | `pnpm demo:e2e` | checkout note + timeline |

---

## D. Deferred

- Prisma `Order.deliveryNote` column
- ~~Edit note after place (pre-dispatch only)~~ → **Stage 33**
- ~~Structured note types (leave at door / call / etc.)~~ → **Stage 38**
