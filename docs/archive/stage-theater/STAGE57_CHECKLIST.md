# Stage 57 Lite Checklist

**Last Updated:** 2026-07-29  
**Status: Implemented** — Stage 57 **lite** done enough (edit pin-book address)

> Complements Stage 1–56. Live map: [IMPLEMENTATION_STATUS.md](./IMPLEMENTATION_STATUS.md)

---

## A. Address edit (done enough)

| # | Check | How |
| --- | --- | --- |
| A1 | Route | `PATCH /cart/pins/:addressId` partial fields |
| A2 | Validation | At least one field; lat/lng bounds; label ≤ 80 |
| A3 | Client | `updateDeliveryPin` |
| A4 | Unit | cart.test label + lat patch |
| A5 | Demo | rename Work → Work HQ |

---

## B. Quality gate

| # | Check | How |
| --- | --- | --- |
| B1 | `pnpm typecheck` | |
| B2 | `pnpm test` | |
| B3 | `pnpm check:api-contract` | |
| B4 | `pnpm demo:e2e` | PATCH pins |

---

## C. Deferred

- Buyer-web inline edit form
- Geocode / map picker
