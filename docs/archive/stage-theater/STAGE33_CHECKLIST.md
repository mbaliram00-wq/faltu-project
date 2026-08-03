# Stage 33 Lite Checklist

**Last Updated:** 2026-07-29  
**Status: Implemented** — Stage 33 **lite** done enough (edit delivery note post-place)

> Complements Stage 1–32. Live map: [IMPLEMENTATION_STATUS.md](./IMPLEMENTATION_STATUS.md)

---

## A. Edit note API (done enough)

| # | Check | How |
| --- | --- | --- |
| A1 | Route | `PATCH /orders/:id/note` `{ deliveryNote }` (max 200; empty clears) |
| A2 | Who | Buyer owner only |
| A3 | When | Pre-dispatch: `CREATED` … `PACKED` (`NOTE_NOT_EDITABLE` after) |
| A4 | Store | Same Redis `werone:order:note:{id}` as Stage 20 |
| A5 | Timeline | `actions.canEditNote` + refreshed `deliveryNote` |

---

## B. Client + UI (done enough)

| # | Check | How |
| --- | --- | --- |
| B1 | Client | `updateOrderNote(id, deliveryNote)` |
| B2 | Buyer | Track panel **Edit note** / **Add note** when `canEditNote` |

---

## C. Quality gate

| # | Check | How |
| --- | --- | --- |
| C1 | `pnpm typecheck` | |
| C2 | `pnpm test` | |
| C3 | `pnpm check:api-contract` | |
| C4 | `pnpm demo:e2e` | patch note + timeline assert |

---

## D. Deferred

- Prisma `Order.deliveryNote` column
- ~~Structured note types (leave at door / call / etc.)~~ → **Stage 38**
- Ops edit of buyer note
