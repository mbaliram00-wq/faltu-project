# Stage 19 Lite Checklist

**Last Updated:** 2026-07-26  
**Status: Implemented** — Stage 19 **lite** done enough (buyer favorites)

> Complements Stage 1–18. Live map: [IMPLEMENTATION_STATUS.md](./IMPLEMENTATION_STATUS.md)

---

## A. Favorites API (done enough)

| # | Check | How |
| --- | --- | --- |
| A1 | List | `GET /favorites` → `{ userId, items[], updatedAt }` |
| A2 | Add | `POST /favorites` `{ storeId, productId }` → `201` |
| A3 | Remove | `DELETE /favorites/:productId` |
| A4 | Cap | Max 50 items (newest first) |
| A5 | Store | Redis `werone:favorites:{userId}` (+ memory fallback, 90d TTL) |
| A6 | Idempotent | Re-add same product moves to front |

---

## B. Client + UI (done enough)

| # | Check | How |
| --- | --- | --- |
| B1 | Client | `listFavorites` / `addFavorite` / `removeFavorite` |
| B2 | Buyer | ☆ Save / ★ Saved on products; saved chips |

---

## C. Quality gate

| # | Check | How |
| --- | --- | --- |
| C1 | `pnpm typecheck` | |
| C2 | `pnpm test` | |
| C3 | `pnpm check:api-contract` | |
| C4 | `pnpm demo:e2e` | favorites add/list/remove |

---

## D. Deferred

- Prisma favorites table
- ~~Resolve product names on list (catalog join)~~ → **Stage 36**
- Add-all-favorites-to-cart
- Cross-device sync beyond Redis
