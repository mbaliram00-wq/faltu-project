# Dispatch Module

**Last Updated:** 2026-08-03  
**Status: Partial** — manual + auto-assign (load + optional distance); offer path ranks by weighted multi-factor RiderScore ([DELIVERY_MATCHING.md](../DELIVERY_MATCHING.md)); H3 res-9 hex index + kRing nearest-rider query + Hungarian batch solver live; peak-window batch collector live; no Valhalla/map-match. The composition root fires `createOffers` on every `PACKED` transition (both modes) — Blinkit/Zomato skip the operator button.
**Package:** `@faltu/modules/dispatch` · **Path:** `packages/modules/dispatch`  
**Mount:** `/dispatch` on `@faltu/monolith`

---

## Fit in Stage 1 / Stage 2 lite

Writes `DispatchAssignment` and advances order **PACKED → ASSIGNED** via injected `transitionOrder` (composition root). Full fleet engine: [DISPATCH_ENGINE.md](../DISPATCH_ENGINE.md) (Planned).

## HTTP

| Method | Path | Auth | Behavior |
| --- | --- | --- | --- |
| `GET` | `/dispatch/queue` | partner/manager/admin/support/rider | PACKED+ASSIGNED orders (store-scoped for partner/manager) |
| `GET` | `/dispatch/my-assignments` | rider (admin/support + `?riderId`) | Active jobs: ASSIGNED \| PICKED_UP \| IN_TRANSIT |
| `GET` | `/dispatch/loads` | partner/manager/admin/support | Active load + optional `distanceKm` when GPS known |
| `GET` | `/dispatch/nearest?lat&lng&k_ring&limit` | rider / ops | H3 kRing nearest-rider query (res 9, k_ring default 2 cap 4, limit default 5 cap 20; 422 `OUT_OF_BOUNDS`, 400 over-budget). Riders ranked by haversine, stale (>90s) excluded |
| `POST` | `/dispatch/location` | rider | GPS ping `{ lat, lng, at?, vehicleType?, speed?, heading?, accuracy?, batteryLevel? }` → Redis/memory. Validated per LOCATION_INGESTION.md: bounds + 30s freshness + 422 `SPEED_ANOMALY` (>250 km/h reported) / `HEX_JUMP_ANOMALY` (>250 km/h derived teleport); bad points never stored; 1 ping/5s per rider → 429 `RATE_LIMITED` + `Retry-After: 5` |
| `GET` | `/dispatch/location/:riderId` | rider (self) / ops / buyer (assigned rider) | One location |
| `GET` | `/dispatch/locations` | ops / rider | Pool (or self) locations |
| `GET` | `/dispatch/assignments/:orderId` | JWT ops | Assignment row |
| `GET` | `/dispatch/surge` | partner/manager/admin/support | Rule-based surge multiplier + demand/supply breakdown (DYNAMIC_PRICING.md fallback formula; feeds Delivery Matching `surgeMultiplier` factor) |
| `POST` | `/dispatch/assign` | partner/manager/admin/support | Body `{ orderId, riderId? }` — upsert assignment + status |
| `POST` | `/dispatch/auto-assign` | partner/manager/admin/support | FIFO PACKED; score = load×10 + km to store (when GPS known) |

Default `riderId` when omitted: seed rider `bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb`.

## Cross-module

| Interaction | Stage 2 lite |
| --- | --- |
| Order | Monolith injects `transitionOrder` → `ASSIGNED` |
| Location | Redis `faltu:rider:loc:{id}` or memory; store anchor injected |
| Matching | 6-factor weighted RiderScore (ETA-to-store/buyer via Haversine proxy, surge, rating, idle fairness, store familiarity) on `POST /dispatch/offers`; scores + factors persisted on `DispatchOffer`. Auto-assign stays greedy least-load. Batch: `solveBatchAssignment` (Hungarian O(n³), cost = 1−score, greedy fallback >100 riders, brute-force-verified) — window collector not built. Geo: coarse geohash buckets for wide scans (geo-index.ts), H3 res-9 hex membership for kRing nearest (h3-index.ts, `h3-js` v4) — same Redis HASH adapter. No Valhalla |
