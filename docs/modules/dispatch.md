# Dispatch Module

**Last Updated:** 2026-12-27
**Status: Partial** — manual + auto-assign (load + optional distance); offer path ranks by weighted multi-factor RiderScore ([DELIVERY_MATCHING.md](../DELIVERY_MATCHING.md)); H3 res-9 hex index + kRing nearest-rider query + Hungarian batch solver live; peak-window batch collector live; no Valhalla/map-match. The composition root fires `createOffers` on every `PACKED` transition (both modes) — Blinkit/Zomato skip the operator button.
**Package:** `@faltu/modules/dispatch` · **Path:** `packages/modules/dispatch`
**Mount:** `/dispatch` on `@faltu/monolith`

---

## Fit in Stage 1 / Stage 2 lite

The monolith injects `commitAssignment`. Order locks the order row and checks the version and legal **PACKED → ASSIGNED** edge. Dispatch inserts one rider, accepts an open, unexpired offer when applicable and withdraws rival offers in that transaction. Order verifies the active rider and appends one event. Any error before commit rolls back the writes together. New claims return 503 `ASSIGNMENT_UNAVAILABLE` if the adapter is missing.

Direct retries for the winning rider return the existing assignment. Another rider gets 409 `ASSIGNMENT_EXISTS`. A delayed batch, escalation or re-offer cannot replace the winner. Offer acceptance targets the rider’s current offer for this order. The transaction rejects an offer reissued during processing. An old client tap that first reaches the server after a reissue still targets the current offer.

Only a successful fresh claim triggers the post-commit rider notification. Delivery remains best effort. A crash after commit or a lost commit acknowledgement can leave the rider without a push. Clients should refresh active assignments. The watchdog can advance an older PACKED order with an active rider through the injected `transitionOrder` recovery path.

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
| `GET` | `/dispatch/assignments/:orderId` | opaque session ops | Assignment row |
| `GET` | `/dispatch/surge` | partner/manager/admin/support | Rule-based surge multiplier + demand/supply breakdown (DYNAMIC_PRICING.md fallback formula; feeds Delivery Matching `surgeMultiplier` factor) |
| `POST` | `/dispatch/assign` | partner/manager/admin/support | Development allows an omitted riderId demo fallback. Production requires an explicit persisted rider-role identity, current online heartbeat, and real store + buyer coordinates before assignment; otherwise 400/409. |
| `POST` | `/dispatch/auto-assign` | partner/manager/admin/support | FIFO PACKED demo only; fail-closed in production until approved rider-to-store membership, safety and capacity are provisioned. |

Default `riderId` when omitted: seed rider `bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb`.

## Stuck-order watchdog (Stage 1 R6)

`expireStaleOffers` is **lazy**: it runs only when somebody touches the offer path. An order whose
whole offer pool let the 30s TTL lapse — with nobody re-requesting offers — would sit `PACKED`
forever.

`reofferStuckOrders(deps, { thresholdMs?, take? })` (dispatch `service.ts`, run by the monolith
every 30s) closes that hole:

1. expires stale offers,
2. finds `PACKED` orders with **no assignment** and **no open offer** whose freshest offer
   (or pack time, for never-offered orders) is older than `3 × OFFER_TTL_MS` (90s),
3. re-runs `createOffers` for them — fresh ranking, the same ops escalations for an empty or
   bad pool.

Ops-noise control: an order escalated inside the last 5 minutes (`NO_AVAILABLE_RIDER` /
`NO_GOOD_MATCH`) is **not** re-offered again, so an unstaffable order cannot flood the log.
A single failing order never stalls the sweep — it is retried on the next pass.

## Offline-rider sweep (Stage 1 W5, F5)

A rider that drops off the network mid-delivery leaves the order in `PICKED_UP` / `IN_TRANSIT`
with nobody moving it — the assignment row still says "assigned". `sweepOfflineDeliveries(deps)`
(runs every 60s in the monolith) finds those orders and **reports** them; it never rewrites the
order state, because a rider who reconnects must find the order exactly as it left it:

- "offline" = no fresh GPS ping (the location key expired — TTL 60s — or the last fix is older
  than `OFFLINE_RIDER_GRACE_MS`, 3 minutes),
- an ops escalation (`RIDER_OFFLINE_MID_DELIVERY`) plus the `RIDER_OFFLINE` telemetry signal,
- at most one escalation per order per 5-minute window, so a rider who stays dark cannot flood
  the ops log,
- ops can investigate the offline rider. The escalation assignment endpoint can claim an
  unassigned PACKED order. It cannot transfer custody of a picked-up or in-transit order.

Telemetry seam: the module reports (`onDispatchSignal`), the composition root counts
(`dispatch_rider_offline_total`, `dispatch_reassignments_total`) — the dispatch module never
counts on its own.

## Ranking baseline

`matching.test.ts` freezes a golden pool: the ranked order **and** the normalized scores for a
fixed rider set, so a change in weights, normalisation or tie-breaking shows up as a diff instead
of silently changing who gets the order.

## Queue scoping (Stage 1 W6)

`GET /dispatch/queue` is the ops/store board. Scope by role:

| Role | Scope |
| --- | --- |
| `admin`, `support` | every store (ops view) |
| `partner`, `manager` | their own store (`session storeId`; a missing claim yields an empty list) |
| `rider` | **only their own assignments** (`dispatch.riderId = caller`) |

A rider is not staff of any store: before the W6 fix, the queue exposed every store's order ids,
buyer ids and amounts to any rider. `listQueue(storeId, { assignedRiderId })` carries the filter and
the route passes the caller's id for the rider role.

## Cross-module

| Interaction | Stage 2 lite |
| --- | --- |
| Order | Monolith injects `transitionOrder` → `ASSIGNED` |
| Location | Redis `faltu:rider:loc:{id}` or memory; store anchor injected |
| Matching | 6-factor weighted RiderScore (ETA-to-store/buyer via Haversine proxy, surge, rating, idle fairness, store familiarity) on `POST /dispatch/offers`; scores + factors persisted on `DispatchOffer`. Auto-assign stays greedy least-load. Batch: `solveBatchAssignment` (Hungarian O(n³), cost = 1−score, greedy fallback >100 riders, brute-force-verified) — window collector not built. Geo: coarse geohash buckets for wide scans (geo-index.ts), H3 res-9 hex membership for kRing nearest (h3-index.ts, `h3-js` v4) — same Redis HASH adapter. No Valhalla |
