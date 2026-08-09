# Stage 2 Lite Checklist

**Last Updated:** 2026-08-03  
**Status: Implemented** — Stage 2 **lite** done enough (optional Typesense + dispatch load/distance); H3 nearest-rider + Hungarian solver shipped on top

> Complements [STAGE1_CHECKLIST.md](./STAGE1_CHECKLIST.md). Stage 1 remains the baseline.
> Live map: [IMPLEMENTATION_STATUS.md](./IMPLEMENTATION_STATUS.md)

---

## A. Optional search (Typesense)

| # | Check | How |
| --- | --- | --- |
| A1 | Typesense up | `make typesense-up` or `docker compose --profile search up -d` |
| A2 | Reindex | `pnpm typesense:reindex` (or seed with `TYPESENSE_URL` set) |
| A3 | Search envelope | `GET /catalog/search?storeId=…&q=a` → `backend: typesense` **or** `postgres`, always `categories[]` |
| A4 | Empty browse | Same endpoint without `q` uses Typesense `*` when configured (fail-open) |
| A5 | Buyer UI | buyer-web / buyer-mobile: category chips + backend badge |

Without Typesense: Postgres search + facets still green — do not block Stage 1.

---

## B. Dispatch Stage 2 lite

| # | Check | How |
| --- | --- | --- |
| B1 | Auto-assign | `POST /dispatch/auto-assign` `{}` → load + haversine when GPS known |
| B2 | Force rider | Body `{ riderId }` assigns all PACKED to that rider |
| B3 | My jobs | `GET /dispatch/my-assignments` as rider (or support `?riderId=`) |
| B4 | Loads | `GET /dispatch/loads` → `[{ riderId, active, distanceKm? }]` |
| B5 | Location | `POST /dispatch/location` as rider; Redis `werone:rider:loc:*`; seed near/far GPS |
| B6 | Seed pool | `pnpm db:seed` → `riderId` + `rider2Id`; `pnpm mint-token rider2` |
| B7 | UIs | partner/manager/admin auto-assign + loads (km); rider **Share location** + my jobs; support loads |
| B8 | Smoke | `pnpm demo:e2e` (auto-assign, facets, loads, location ping) |
| B9 | H3 nearest | `GET /dispatch/nearest?lat&lng&k_ring&limit` — res-9 hex membership + kRing (k_ring ≤ 4, 422 OUT_OF_BOUNDS, 400 over-budget) |
| B10 | Batch solver | `solveBatchAssignment` — Hungarian O(n³), greedy fallback >100 riders; peak-window collector (`collector.ts`) live since 2026-08-03 |
| B11 | Ingest throttle | `POST /dispatch/location` 1 ping/5s per rider → 429 `RATE_LIMITED` + `Retry-After` |

Explicitly **not** required for this checklist: Valhalla/OSRM map-match, full scoring v2, peak-window batch collector.

---

## C. Quality gate (same as Stage 1)

| # | Check | How |
| --- | --- | --- |
| C1 | Typecheck | `pnpm typecheck` |
| C2 | Unit tests | `pnpm test` |
| C3 | API contract | `pnpm check:api-contract` |
| C4 | Docs checks | `pnpm check:docs` (optional) |

---

## D. Explicitly still deferred

- Map-match / Valhalla / OSRM
- Push providers (FCM/APNs/SMS)
- Firebase Auth / passkeys / BFF
- Temporal, Redpanda, microservices split
- Full Expo product UX (KYC, offline)

---

## E. Sign-off

| Role | Name | Date | Notes |
| --- | --- | --- | --- |
| Eng | | | A optional; B+C green for “Stage 2 lite done enough” |

---

## One-command recap

```bash
make setup && make dev          # terminal 1
pnpm demo:e2e && pnpm ws:smoke
# optional:
make typesense-up && pnpm typesense:reindex
pnpm verify
```
