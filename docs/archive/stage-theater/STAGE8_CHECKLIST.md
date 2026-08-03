# Stage 8 Lite Checklist

**Last Updated:** 2026-07-25  
**Status: Implemented** — Stage 8 **lite** done enough (checkout serviceability enforcement)

> Complements Stage 1–7. Live map: [IMPLEMENTATION_STATUS.md](./IMPLEMENTATION_STATUS.md)  
> Builds on [STAGE7_CHECKLIST.md](./STAGE7_CHECKLIST.md) / [SERVICEABILITY.md](./SERVICEABILITY.md)

---

## A. Checkout gates (done enough)

| # | Check | How |
| --- | --- | --- |
| A1 | Body | `POST /cart/checkout` accepts optional `lat` + `lng` (both or neither) |
| A2 | Open hours | Without pin, city anchor used → **409** `STORE_CLOSED` when outside hours |
| A3 | Range | With pin outside `radiusKm` → **409** `NOT_SERVICEABLE` |
| A4 | Flag | `serviceability_enforcement` kill switch skips gate |
| A5 | Cart intact | Failed gate does not clear cart / create order |
| A6 | Client / UI | api-client passes pin; buyer-web checkout uses lat/lng pin |
| A7 | Smoke | `pnpm demo:e2e` Mumbai pin 409 · Gurgaon pin succeeds |

---

## B. Quality gate

| # | Check | How |
| --- | --- | --- |
| B1 | `pnpm typecheck` | |
| B2 | `pnpm test` | |
| B3 | `pnpm check:api-contract` | |

---

## C. Deferred

- Hard-require lat/lng (always)
- Multi-store polygon per city
- Soft warning UI before submit
