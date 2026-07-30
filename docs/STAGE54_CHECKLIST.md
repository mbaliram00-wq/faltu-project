# Stage 54 Lite Checklist

**Last Updated:** 2026-07-29  
**Status: Implemented** — Stage 54 **lite** done enough (multi-address pin book)

> Complements Stage 1–53. Live map: [IMPLEMENTATION_STATUS.md](./IMPLEMENTATION_STATUS.md)

---

## A. Address book (done enough)

| # | Check | How |
| --- | --- | --- |
| A1 | List | `GET /cart/pins` → `{ userId, items[], updatedAt }` |
| A2 | Add | `POST /cart/pins` `{ lat, lng, citySlug?, label? }` (max 5) |
| A3 | Remove | `DELETE /cart/pins/:addressId` |
| A4 | Use | `POST /cart/pins/:id/use` → primary `/cart/pin` |
| A5 | Storage | Redis `werone:buyer:pins:{userId}` 90d TTL |
| A6 | Client | `list/add/remove/useDeliveryPin` |
| A7 | Buyer | Save to book + use/remove chips |
| A8 | Unit | cart tests address book cap + use |

---

## B. Quality gate

| # | Check | How |
| --- | --- | --- |
| B1 | `pnpm typecheck` | |
| B2 | `pnpm test` | |
| B3 | `pnpm check:api-contract` | |
| B4 | `pnpm demo:e2e` | add / use / list |

---

## C. Deferred

- Edit saved address in place
- Geocode / map picker
- Default address flag independent of primary pin
