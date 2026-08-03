# Stage 38 Lite Checklist

**Last Updated:** 2026-07-29  
**Status: Implemented** — Stage 38 **lite** done enough (structured delivery note types)

> Complements Stage 1–37. Live map: [IMPLEMENTATION_STATUS.md](./IMPLEMENTATION_STATUS.md)

---

## A. Note types (done enough)

| # | Check | How |
| --- | --- | --- |
| A1 | Codes | `LEAVE_AT_DOOR`, `CALL_ON_ARRIVAL`, `DO_NOT_RING`, `OTHER` |
| A2 | Checkout | `POST /cart/checkout` `{ deliveryNote?, deliveryNoteCode? }` |
| A3 | Patch | `PATCH /orders/:id/note` `{ deliveryNote?, code? }` |
| A4 | Store | Redis JSON `{ code, note }` (plain text still readable) |
| A5 | Timeline | `deliveryNote` (display) + `deliveryNoteCode` |

---

## B. Client + UI (done enough)

| # | Check | How |
| --- | --- | --- |
| B1 | Client | `DELIVERY_NOTE_CODES` + checkout/note code opts |
| B2 | Buyer | Note type chips; Track shows code badge |

---

## C. Quality gate

| # | Check | How |
| --- | --- | --- |
| C1 | `pnpm typecheck` | |
| C2 | `pnpm test` | |
| C3 | `pnpm check:api-contract` | |
| C4 | `pnpm demo:e2e` | checkout code + patch code |

---

## D. Deferred

- Prisma `Order.deliveryNote` column
- Required code for ops
