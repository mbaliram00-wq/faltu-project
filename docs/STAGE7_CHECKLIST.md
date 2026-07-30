# Stage 7 Lite Checklist

**Last Updated:** 2026-07-25  
**Status: Implemented** — Stage 7 **lite** done enough (haversine serviceability + open hours)

> Complements Stage 1–6 checklists. Live map: [IMPLEMENTATION_STATUS.md](./IMPLEMENTATION_STATUS.md)  
> Target design: [SERVICEABILITY.md](./SERVICEABILITY.md)

---

## A. Serviceability (done enough)

| # | Check | How |
| --- | --- | --- |
| A1 | City anchors | `CityConfig` has `lat`, `lng`, `radiusKm` (Gurgaon + Bengaluru defaults) |
| A2 | Check API | `GET /config/serviceability?lat=&lng=` (+ optional `citySlug` / `storeId`) |
| A3 | Distance | Haversine ≤ `radiusKm` → in range |
| A4 | Hours | `openLocal`/`closeLocal` in city timezone; closed → not serviceable |
| A5 | Response | `{ serviceable, best, hits[] }` with `distanceKm`, `etaMinutes`, `openNow` |
| A6 | Client | `@faltu/api-client` `checkServiceability` |
| A7 | UI | buyer-web lat/lng pin + **Check delivery** |
| A8 | Smoke | `pnpm demo:e2e` near Gurgaon OK · Mumbai not serviceable |

---

## B. Quality gate

| # | Check | How |
| --- | --- | --- |
| B1 | `pnpm typecheck` | |
| B2 | `pnpm test` | |
| B3 | `pnpm check:api-contract` | |

---

## C. Deferred (full SERVICEABILITY.md)

- GeoHash / Redis geo tiles
- CDC index rebuild
- Hard block checkout when out of range
- Multi-store polygons per city
