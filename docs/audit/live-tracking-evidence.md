# Live customer tracking — evidence (Swiggy-parity GPS slice)

**Status:** Implemented — 2026-10-20. Companion to [swiggy-partner-auth-evidence.md](./swiggy-partner-auth-evidence.md).

**What Swiggy does (the target):** the rider's phone captures GPS in the background, the
server processes and distributes it, the customer sees the rider move on a map, and the
ETA is recomputed from the rider's live position. Swiggy's own tech blog
(*Swiggy Bytes*, 25 May 2026) adds the semantic layer under it: POIs with entry gates,
**precision geofencing** (*"marked as having 'reached' a location when they cross the POI
boundary instead of when they enter an arbitrary radius"*), and **gate identification
learned from real GPS traces** of past deliveries (~70% accuracy pre-validation), with
ETA as a probabilistic, region-consistent model (*Swiggy Bytes*, 7 Oct 2026).
Both 2026 citations carry **no URL**: every fetch path (bytes.swiggy.com, medium,
mirrors, websearch) failed on 2026-10-22, so the posts stay unverifiable-from-here —
see [../research/swiggy-ecosystem/PUBLIC_ENGINEERING_SOURCES.md](../research/swiggy-ecosystem/PUBLIC_ENGINEERING_SOURCES.md).
Do not treat their specifics as 2026 topology.

Faltu now implements the customer-facing half: live ETA from the rider's position, the
rider's position pushed to the customer, and honest provenance on every number.

## What was broken before (found while wiring the slice)

| Gap | Symptom | Fix |
| --- | --- | --- |
| `etaToBuyerMin` was dead | Dispatch offer factors showed `{"etaToBuyerMin":null,"etaToStoreMin":null}` — the buyer anchor was never injected, and even if it had been, the value was the same for every rider (a constant factor cannot rank anyone) | Per-rider travel time from the order's own geography (`7a78464`… see commit `68b244a`) |
| The order had no destination | The buyer's pin (address book lat/lng, saved delivery pin) was resolved by the cart checkout and then dropped — no ETA, no ETA-to-buyer | `Order.deliveryLat/deliveryLng` persisted (both or neither, range-checked) — `7a78464` |
| The customer saw one static coordinate | The buyer app fetched the rider's position once when the panel opened | Position relayed to the buyer's channel + a poll-friendly ETA endpoint — `d1c0e05`, `bfef848` |
| The ws-gateway rejected every app token | compose hardcoded its own `OTP_HMAC_SECRET`, so tokens the monolith minted were refused and live events never reached the apps | compose and `.env` share one secret — `bfef848` |

## Evidence

### 1. The order carries its destination

```
POST /orders  { storeId, items, deliveryAddress, deliveryLat: 28.47, deliveryLng: 77.04 }
→ 201 { id: "bf3b0cff-…", … }
postgres: bf3b0cff-0a73-47a5-908e-e9c419a642d0 | CREATED | Flat 4, MG Road | 28.4595 | 77.0266
```

Rejections (the boundary, not the UI):

```
POST /orders { deliveryLat: 28.4595 }              → 400 {"code":"BAD_REQUEST","message":"deliveryLat requires deliveryLng"}
POST /orders { deliveryLat: 91, deliveryLng: 77 }  → 400 {"code":"VALIDATION_ERROR","details":[{"path":"deliveryLat","message":"Too big: expected number to be <=90"}]}
```

### 2. Dispatch scores riders on real travel time

Offer factors for a rider 4.4 km from the drop-off (same call, before → after):

```
before: {"rating":null,"etaToBuyerMin":null,"etaToStoreMin":null, …}
after:  {"rating":null,"etaToBuyerMin":0,"etaToStoreMin":4.386744698696322, …}
```

`etaToStoreMin` is now measured from the **order's store** (not the city anchor) and
`etaToBuyerMin` from the **rider's live position to the drop-off** — so it finally varies
per rider and can rank.

### 3. The live ETA says where it came from

```
GET /orders/26d4ce54-…/eta      (buyer token)
200 { "orderId":"26d4ce54-1c65-47a4-b5a0-b0bc29ddbaf4", "status":"ASSIGNED",
      "etaMin":11, "etaMax":12,
      "basis":"rider-position",        ← computed from the rider's fix
      "mode":"straight-line",          ← honest: no Valhalla tiles locally
      "distanceKm":4.44, "lastFixAt":"2026-10-20T01:15:16.273Z",
      "riderFix":{"lat":28.5,"lng":77.07,"updatedAt":"2026-10-20T01:15:16.273Z"} }
```

Degradation, verified by test and by hand:

| Situation | Response |
| --- | --- |
| No drop-off on the order | `basis: "sla"`, `mode: null` — the status estimate, labelled |
| Rider fix older than 10 min | `basis: "sla"`, `lastFixAt` still reported, `mode: null` |
| Valhalla unreachable | `mode: "straight-line"` (never "road") — a straight-line estimate is never presented as a road ETA |
| Another buyer reads it | **403** |

### 4. The rider's position reaches the customer — and nobody else

Device-issued relay (the monolith resolves the assignment → the order's buyer):

```
POST /dispatch/location { lat, lng }  (rider token)   → 200
buyer socket (user:58be94bd-…)  ← location.updated {"orderId":"26d4ce54-…","riderId":"bbbb…",
                                                "lat":28.5031,"lng":77.0731,"updatedAt":"2026-10-20T01:35:06.554Z"}
other buyer socket (user:921d533a-…) ← (nothing)

real buyer events: 1
other buyer events: 0
```

### 5. Buyer web (Chrome, live)

Verified in-browser, not mocked:

- Page: `http://localhost:5173/orders/26d4ce54-…` → **"ETA 1–2 min · from your rider (straight-line estimate)"**
- **"Rider at 28.4700, 77.0400 · 0.0 km away · updated 17s ago"**
- After a rider ping (no reload): **"Rider at 28.5123, 77.0987 · 7.4 km away · updated 0s ago"** and the ETA recomputed to **"ETA 19–20 min"** — pushed over the WS channel, refetched from the timeline.

### 6. Buyer mobile (physical device ZA22347M3M, release APK)

Signed in with the real phone+OTP path (OTP captured from the SMS webhook: `200667`),
opened **Track · #26d4ce54**:

- **"Arriving in 4–5 min"** and a live countdown **"3:55 · from your rider"**
- **"Delivery partner · updated just now · 1.4 km away"** + "Open in Maps"
- Progress timeline: Store accepted → Picker shopping → Packed → Out for delivery

## What is NOT here (honest gaps)

- **No map.** No maps library is used anywhere in the repo; the surfaces show the
  position, the distance, the freshness and a maps deep link. A real map is a deliberate
  follow-up, not a missing step.
- **Straight-line travel time.** `VALHALLA_URL` is not set locally, so the ETA is
  haversine at city speed (24 km/h) and says so (`mode: "straight-line"`). Valhalla runs
  in the compose `platform` profile but needs OSM tiles built; without them the routing
  engine errors and the provider fails open.
- **No POI/geofence layer.** Swiggy's arrival detection crosses a POI boundary; Faltu's
  arrival is still the rider's manual "I'm here" beat. Needs a POI model + gate
  learning from location history (which does not exist yet).
- **No location history.** Fixes are kept in Redis with a short TTL, so there is nothing
  to replay, calibrate, or learn gates from.
