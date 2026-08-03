# Stage 27 Lite Checklist

**Last Updated:** 2026-07-26  
**Status: Implemented** — Stage 27 **lite** done enough (saved delivery pin)

> Complements Stage 1–26. Live map: [IMPLEMENTATION_STATUS.md](./IMPLEMENTATION_STATUS.md)

---

## A. Delivery pin API (done enough)

| # | Check | How |
| --- | --- | --- |
| A1 | Save | `PUT /cart/pin` `{ lat, lng, citySlug? }` |
| A2 | Get | `GET /cart/pin` → pin or `404` |
| A3 | Clear | `DELETE /cart/pin` → `{ cleared: true }` |
| A4 | Store | Redis `werone:buyer:pin:{userId}` (90d TTL) |
| A5 | Range | lat −90…90, lng −180…180 |

---

## B. Client + UI (done enough)

| # | Check | How |
| --- | --- | --- |
| B1 | Client | `getDeliveryPin` / `setDeliveryPin` / `clearDeliveryPin` |
| B2 | Buyer | Load saved pin on login; **Save pin** button |

---

## C. Quality gate

| # | Check | How |
| --- | --- | --- |
| C1 | `pnpm typecheck` | |
| C2 | `pnpm test` | |
| C3 | `pnpm check:api-contract` | |
| C4 | `pnpm demo:e2e` | pin save/get/clear |

---

## D. Deferred

- Multi-address address book
- ~~Reverse geocode label~~ → **Stage 49** (manual label; no geocode API)
- ~~Checkout uses saved pin when lat omitted~~ → **Stage 28**
- Auto-save pin on successful serviceability check
