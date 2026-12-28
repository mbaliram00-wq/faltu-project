# Faltu Location Service — Buyer Address & Fulfilment Context

**Last updated:** 2026-12-26

**Status:** Partial. The runtime enforces location and intake checks. Capacity-based delivery promises remain unverified.

## Product boundary

Faltu uses one buyer-confirmed delivery destination for two services only:

- Restaurant food delivery.
- Grocery / quick commerce from eligible merchant or dark-store outlets.

The buyer's selected destination is not the rider's live GPS location. The buyer location is used for discovery, outlet eligibility, delivery promises, quote and checkout. Rider GPS starts after assignment and is owned by Dispatch.

## Observable Swiggy patterns adopted

Publicly documented and observable patterns include GPS-based location entry, saved address labels such as Home and Work, selecting a saved address for subsequent discovery/order flows, location-scoped restaurant discovery, and delivery tracking after order placement. Swiggy's public guidance also describes saved addresses and GPS entry. Its published serviceability engineering article explains why directional delivery boundaries are more expressive than a simple radius circle. Faltu adopts those product patterns, not Swiggy's proprietary implementation.

References:
- Swiggy's beginner ordering guide: https://blog.swiggy.com/food/a-beginners-guide-to-ordering-food-online/
- Swiggy Bytes, "What Serviceability means at Swiggy?": https://medium.com/swiggy-bytes/what-serviceability-means-at-swiggy-c94c1aad352a
- Swiggy Food API public docs for saved address and coordinate-based restaurant search: https://mcp.swiggy.com/builders/docs/reference/food/
- Swiggy privacy policy describes location collection subject to permission and purpose: https://driver-media-assets.swiggy.com/roadrunner-assets/sites/privacy-policy.html

## Faltu architecture (current source)

| Concern | Faltu owner | Current behavior |
|---|---|---|
| Device location | `apps/buyer-mobile/src/state/LocationContext.tsx` | Foreground permission, bounded GPS acquisition, last-known fix fallback, AsyncStorage cache; `requestLocation({ apply: false })` captures a draft coordinate without changing the active destination; revision fencing blocks stale cache/GPS overwrites |
| Address selection | `apps/buyer-mobile/src/screens/AddressPickerScreen.tsx` | Separate active-location action from draft GPS capture; saved pin list, Bihar locality fields, create/remove and server-side primary-pin activation |
| Active buyer context | `LocationContext` + `/cart/pin` | Exact selected coordinates and optional label; persisted locally and server-side |
| Saved addresses | `packages/modules/cart/src/pin-book.ts` | Up to five per buyer; Redis TTL-backed with process-memory fallback; one `label` field up to 240 characters (Bihar details composed into a string, not normalized fields) |
| Pre-order serviceability | `packages/modules/config` → `GET /config/serviceability` | Outlet-aware candidate lookup, exact Haversine distance, outlet radius, hours, approval and partner intake |
| Discovery | `packages/modules/catalog` | Store/product discovery; buyer Home intersects store-scoped serviceable IDs where implemented |
| Quote/checkout enforcement | `packages/modules/cart` + monolith composition | Rechecks the actual cart outlet and destination; quote and checkout are server-authoritative |
| Post-order rider position | `packages/modules/dispatch` | Rider GPS and ETA after assignment; not a pre-order delivery promise |

### Outlet-to-city ownership (2026-11-14)

- `Store.citySlug` is the explicit association for non-default outlets. It selects the city timezone, operating hours and SLA; it is not inferred from the buyer-supplied pin city.
- Admins set outlet coordinates, radius and optional `citySlug` together through `PATCH /config/stores/:storeId/geo`. The slug must resolve to an existing city configuration.
- Legacy rows with `citySlug = null` continue to use the existing `CityConfig.defaultStoreId` mapping. Do not use that legacy fallback to model additional outlets.
- A persisted outlet that cannot resolve either its explicit city mapping or its legacy `defaultStoreId` mapping is not serviceable. An explicit city mapping without outlet coordinates, or a slug absent from current city config, also fails closed. This prevents a new outlet from inheriting a generic city-center delivery point or silently skipping city-hours checks.
- Adding a Bihar city still requires approved fees, hours, SLA, radius, timezone and real outlet coordinates. This change does not invent Patna, Gaya or other city operating values.

## Destination selection contract

1. On app open, use a cached buyer-confirmed location for fast rendering, then refresh its serviceability.
2. Ask for foreground location permission only when the buyer chooses current location or a feature needs it. Denial must leave manual address selection available.
3. A GPS fix is a candidate, not a verified postal address. Show the resolved locality when available; do not invent house, street, landmark or PIN code.
4. Let the buyer select a saved pin or an explicit current GPS point. The selected coordinate pair is canonical.
5. Selecting a saved address must first activate it on the server, then synchronize local location context. If activation fails, keep the picker open and show an actionable error. Creating a new saved address captures a draft GPS point without changing the current active destination; after the address-book write, activate its returned saved ID before updating local context. If activation fails, keep the saved entry, clear the create form and offer selection from the list (never repeat the create request).
6. Serviceability has three states: `true` (eligible), `false` (confirmed not eligible), and `null` (not checked or failed). A network error must never be presented as an out-of-zone answer.
7. Food and grocery eligibility are independent. A restaurant hit must not imply a dark-store hit, or vice versa.
8. Checkout must use one resolved destination for address display, store-specific serviceability, quote and final order. Never silently fall back to the first saved address.
9. Changing the destination invalidates the old serviceability result and quote. The buyer must see the new check before payment.
10. Only post-assignment rider tracking may render rider position. Do not present stale rider coordinates as the buyer's location.

## Address data contract and Bihar-first UX

The existing pin book stores `id`, `lat`, `lng`, optional `citySlug`, `label`, and `updatedAt`. Its current limit is five addresses. The existing label field now allows up to 240 characters and the buyer form composes house/village, locality, landmark, block/town, district and optional PIN code into that one field. This is a compatibility bridge, not a normalized address schema: the parts cannot yet be independently queried or validated by the backend. Do not claim postal-address verification from a GPS fix or from these text fields. A valid six-digit PIN-code shape is checked client-side when supplied; PIN-to-locality correctness is not verified.

Address entry should support Bihar-specific locality context without assuming every user lives in a formally numbered street:
- House / building or village.
- Tola / mohalla / locality.
- Landmark (school, chowk, temple, market, post office).
- Block / town / city.
- District and PIN code when known.

Do not make district or PIN code mandatory until the data model and address verification path support them. Do not infer a precise point from a vague village name. Ask the user to pin the exact delivery point when geocoding is ambiguous.

Localization priority: Hindi and Bhojpuri for location prompts and errors; keep English as fallback. Add Maithili/Urdu only when complete translation coverage and QA are available.

## Geospatial serviceability

The delivery radius for Food and Grocery is the smallest of **5 km**, the linked city radius and any configured outlet radius. A 3 km city therefore limits an 8 km outlet to 3 km. A legacy outlet using a city anchor retains any tighter outlet limit. Admin settings remain unchanged. The `radiusKm` returned in each serviceability hit is the effective limit.

The server compares the unrounded Haversine distance with that limit, including the boundary. At a 5 km limit, 5,000 m qualifies and 5,000.3 m falls outside the delivery area, even though both display as 5 km. Use the server's `serviceable` result for eligibility. The displayed `distanceKm` is rounded to the nearest metre.

Redis GeoHash buckets narrow the candidates (resolution 7 with a coarser fallback). Each hit still requires exact distance, operating hours, partner intake and restaurant approval where applicable. Pre-order eligibility uses straight-line distance. Road travel time and live rider or kitchen capacity remain outside this check.

**Index freshness safety (implemented):** `STORE_GEO_INDEX_DIRTY_KEY` records whether the coverage index can safely prefilter reads. New deployments with no marker, a dirty marker, or an unreadable marker use the full database scan. Store coordinate/radius changes and city-radius changes mark the index dirty before changing authoritative configuration. The admin full rebuild marks it dirty for the duration of the rebuild and sets it clean only after all current coverages have been written successfully. The clean/dirty marker expires after 23 hours, before the 24-hour coverage-bucket TTL; if it expires or is absent, serviceability returns to the full-scan path. A failed or partial rebuild therefore leaves serviceability on the slower full-scan path rather than silently omitting a moved outlet. Exact eligibility is always recomputed against current store data.

Recommended evolution, gated by evidence:
- **Pilot only after measurement:** admin-defined delivery polygons for specific outlets where rivers, bridges, road access or operating boundaries cause demonstrated radial false positives/false negatives. This is a proposal, not a live Faltu capability. Keep the current exact outlet check as a separate guard; define explicit polygon versioning, owner, approval and fallback behavior.
- **Test next:** PostGIS polygon containment and routing-aware reachability for selected Bihar locations. Compare false-positive/false-negative decisions against completed deliveries, cancellations and rider travel time before rollout.
- **Defer:** live traffic ETA, paid geocoding on every launch, continuous buyer GPS and ML delivery promises. These add cost/privacy risk and are not justified by current evidence.

Never widen an outlet's delivery area when polygon data is absent or stale. Record source, effective time and approval actor for every future coverage change.

## Reliability and privacy invariants

- Validate finite latitude/longitude and legal bounds client- and server-side.
- Use request sequence IDs so late serviceability responses cannot overwrite a newer selection.
- Keep location permission optional for browsing and manual pin entry.
- Do not collect buyer background location. It is not required for food/grocery discovery.
- Keep rider background location separately consented and active only for the delivery workflow.
- Avoid logging raw buyer coordinates or address text in analytics. Location-acquired telemetry records only whether the point was captured as a draft or applied as the active destination; prefer coarse geohash/zone IDs and retention limits.
- Address APIs are authenticated and buyer-scoped; never expose another buyer's pin book.
- Apply rate limits to serviceability checks and debounce repeated requests.
- On cache corruption or service failure, allow retry and manual selection; do not show false availability.
- Offline cached coordinates may render the last selection, but checkout must revalidate server-side.

## Required test matrix

| Scenario | Expected behavior |
|---|---|
| First launch, permission granted | GPS candidate obtained; locality shown only when resolved; serviceability checked |
| First launch, permission denied | Manual address entry remains available |
| GPS timeout / inaccurate fix | Last-known fix fallback or explicit retry; no false confirmation |
| Map/manual pin selection | Exact selected coordinates are retained |
| Saved Home/Work/Other selection | Server activation succeeds before navigation |
| Saved address activation fails | Picker remains open; error is visible; retry possible |
| No saved addresses | Empty state plus current-location and add-address actions |
| Address API offline | Error + retry; current GPS/manual selection remains possible |
| Serviceability request fails | Unknown state, not out-of-zone |
| Food only / grocery only / both | Service mode filtering remains independent |
| River/bridge/coverage boundary | Outlet polygon/zone policy wins over naive circle where configured |
| Location changed during serviceability call | Stale response is ignored |
| Location changed after quote | Prior quote is discarded and regenerated |
| Logout/account switch | Previous buyer's cached location is cleared |
| Low-end Android / approximate permission | Bounded loading, no unbounded spinner, manual fallback |
| Accessibility | Buttons have labels, selected/busy state, >=48dp targets, readable errors |

## Cross-ecosystem ownership and handoffs

| Actor/app | Location responsibility | Authority / guard |
|---|---|---|
| Buyer | Choose active delivery pin; add and remove saved addresses; view service availability | Buyer GPS is foreground-only; the exact active destination is the same one used by quote and checkout |
| Restaurant partner | Maintain store operating hours and intake state through partner operations | Store coordinate/radius edits are not partner self-service in the current route surface; an admin-controlled change is required |
| Dark-store / picker staff | Work orders for the assigned outlet; do not edit customer or outlet coordinates during fulfilment | Inventory and pick/pack state remain separate from location ownership |
| Admin / operations | Maintain store geocoordinates/radius, rebuild coverage index and review service-area changes | `PATCH /config/stores/:storeId/geo` and `POST /config/serviceability/reload` are admin-only |
| Rider | Send rider GPS for active delivery/dispatch and support live order tracking | Dispatch/H3 rider location is separate from buyer pin and serviceability/GeoHash |

Buyer drag-to-adjust map pin selection is implemented in the native buyer app using the existing map SDK; Android requires the restricted Maps SDK key and falls back with an explicit message when it is absent. Address autocomplete and polygon authoring are not implemented. Partner/store outlet coordinate editing is also not partner self-service: use a partner-proposed → admin-approved workflow rather than letting a merchant silently expand their own delivery radius.

## Rollout

1. Keep current GPS + saved-pin + outlet-aware serviceability as baseline.
2. Fix destination and selection correctness before visual additions.
3. Pilot polygon coverage only for outlets with known false-positive/false-negative radius cases.
4. Instrument coarse zone outcomes (eligible, ineligible, unknown, checkout revalidation rejection) without raw coordinates.
5. Review delivery cancellation, rider travel and support contact rates before changing coverage or promising faster SLAs.

## Evidence and limitations

Repository source and tests were inspected on 2026-11-12. The linked GitHub workflow history indicates Actions runner allocation has previously failed before steps executed; therefore source presence or authored tests must not be reported as passing runtime verification. No Swiggy private backend or internal app behavior was accessed. No local Android device was available for this operation.
