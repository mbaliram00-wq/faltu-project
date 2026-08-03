# Stage 49 Lite Checklist

**Last Updated:** 2026-07-29  
**Status: Implemented** — Stage 49 **lite** done enough (delivery pin label)

> Complements Stage 1–48. Live map: [IMPLEMENTATION_STATUS.md](./IMPLEMENTATION_STATUS.md)

---

## A. Pin label (done enough)

| # | Check | How |
| --- | --- | --- |
| A1 | Field | `DeliveryPin.label` nullable string max 80 |
| A2 | Write | `PUT /cart/pin` `{ label? }` |
| A3 | Store | Same Redis JSON key as Stage 27 |
| A4 | Scope | Manual label only — no reverse-geocode |

---

## B. Client + UI (done enough)

| # | Check | How |
| --- | --- | --- |
| B1 | Client | `setDeliveryPin({ label })` |
| B2 | Buyer | Label input next to lat/lng |

---

## C. Quality gate

| # | Check | How |
| --- | --- | --- |
| C1 | `pnpm typecheck` | |
| C2 | `pnpm test` | |
| C3 | `pnpm check:api-contract` | |
| C4 | `pnpm demo:e2e` | pin label assert |

---

## D. Deferred

- Reverse geocode provider
- Multi-address book
