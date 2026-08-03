# Stage 28 Lite Checklist

**Last Updated:** 2026-07-26  
**Status: Implemented** — Stage 28 **lite** done enough (checkout uses saved pin)

> Complements Stage 1–27. Live map: [IMPLEMENTATION_STATUS.md](./IMPLEMENTATION_STATUS.md)

---

## A. Pin fallback on checkout (done enough)

| # | Check | How |
| --- | --- | --- |
| A1 | Lat/lng | Omitted body coords → `getDeliveryPin` |
| A2 | City | Omitted citySlug → pin.citySlug when set |
| A3 | Meta | `pricing.pinApplied`, `pricing.lat`, `pricing.lng` |
| A4 | Explicit | Body lat/lng win over saved pin |

---

## B. Quality gate

| # | Check | How |
| --- | --- | --- |
| B1 | `pnpm typecheck` | |
| B2 | `pnpm test` | |
| B3 | `pnpm check:api-contract` | |
| B4 | `pnpm demo:e2e` | checkout without lat uses pin |

---

## C. Client (done enough)

| # | Check | How |
| --- | --- | --- |
| C1 | Buyer | Successful **Check delivery** auto-saves pin |

## D. Deferred

- Multi-address book
- ~~Reverse geocode label~~ → **Stage 49** (manual label)
