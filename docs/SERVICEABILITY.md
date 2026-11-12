# Faltu Location Service — Buyer Address & Fulfilment Context

**Last updated:** 2026-11-12  
**Status:** Architecture and current implementation guide. This document records shipped contracts separately from proposed improvements.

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
| Device location | `apps/buyer-mobile/src/state/LocationContext.tsx` | Foreground permission, bounded GPS acquisition, last-known fix fallback, AsyncStorage cache |
| Address selection | `apps/buyer-mobile/src/screens/AddressPickerScreen.tsx` | GPS action, saved pin list, create and remove address |
| Active buyer context | `LocationContext` + `/cart/pin` | Exact selected coordinates and optional label; persisted locally and server-side |
| Saved addresses | `packages/modules/cart/src/pin-book.ts` | Up to five per buyer; Redis TTL-backed with process-memory fallback |
| Pre-order serviceability | `packages/modules/config` → `GET /config/serviceability` | Outlet-aware candidate lookup, exact Haversine distance, outlet radius, hours, approval and partner intake |
| Discovery | `packages/modules/catalog` | Store/product discovery; buyer Home intersects store-scoped serviceable IDs where implemented |
| Quote/checkout enforcement | `packages/modules/cart` + monolith composition | Rechecks the actual cart outlet and destination; quote and checkout are server-authoritative |
| Post-order rider position | `packages/modules/dispatch` | Rider GPS and ETA after assignment; not a pre-order delivery promise |

## Destination selection contract

1. On app open, use a cached buyer-confirmed location for fast rendering, then refresh its serviceability.
2. Ask for foreground location permission only when the buyer chooses current location or a feature needs it. Denial must leave manual address selection available.
3. A GPS fix is a candidate, not a verified postal address. Show the resolved locality when available; do not invent house, street, landmark or PIN code.
4. Let the buyer select a saved pin or an explicit current GPS point. The selected coordinate pair is canonical.
5. Selecting a saved address must first activate it on the server, then synchronize local location context. If activation fails, keep the picker open and show an actionable error.
6. Serviceability has three states: `true` (eligible), `false` (confirmed not eligible), and `null` (not checked or failed). A network error must never be presented as an out-of-zone answer.
7. Food and grocery eligibility are independent. A restaurant hit must not imply a dark-store hit, or vice versa.
8. Checkout must use one resolved destination for address display, store-specific serviceability, quote and final order. Never silently fall back to the first saved address.
9. Changing the destination invalidates the old serviceability result and quote. The buyer must see the new check before payment.
10. Only post-assignment rider tracking may render rider position. Do not present stale rider coordinates as the buyer's location.

## Address data contract and Bihar-first UX

The existing pin book stores `id`, `lat`, `lng`, optional `citySlug`, `label`, and `updatedAt`. Its current limit is five addresses. The buyer-facing UX should use recognizable labels (Home, Work, Other) while retaining a free-form recipient note/landmark within the existing 80-character label budget until a richer address schema is explicitly designed.

Address entry should support Bihar-specific locality context without assuming every user lives in a formally numbered street:
- House / building or village.
- Tola / mohalla / locality.
- Landmark (school, chowk, temple, market, post office).
- Block / town / city.
- District and PIN code when known.

Do not make district or PIN code mandatory until the data model and address verification path support them. Do not infer a precise point from a vague village name. Ask the user to pin the exact delivery point when geocoding is ambiguous.

Localization priority: Hindi and Bhojpuri for location prompts and errors; keep English as fallback. Add Maithili/Urdu only when complete translation coverage and QA are available.

## Geospatial serviceability

The current implementation uses Redis GeoHash candidate buckets and exact Haversine checks against store coordinates/radius. Keep index candidate generation and exact eligibility as separate steps. A GeoHash candidate is never proof of serviceability.

Current shipped coverage model:
- Outlet center + explicit radius, or 5 km when outlet coordinates exist without an outlet radius.
- City anchor + configured city radius when the outlet has no explicit coordinates.
- Redis GeoHash candidate buckets (resolution 7, fallback 6), followed by exact database/Haversine, approval, intake and hours checks.
- Admin can read and update outlet coverage. A geo update indexes the new coverage before writing the Store row, preserves overlap tiles, and removes old-only cells. A full rebuild remains available as recovery.

Not shipped:
- Buyer map-pin dragging or map-based manual coordinate selection in buyer-mobile.
- A production geocoding/autocomplete contract for buyer-mobile. Typed house/village/tola/landmark text remains an address note and is not converted into coordinates.
- Delivery-area polygons or road-network reachability. The admin editor currently manages a center and radius only.

Next evolution, gated by operational evidence:
- **Test:** outlet/zone polygons in a small Bihar pilot where known roads, rivers, bridges or access boundaries produce false positives/negatives under a circle. Compare polygon and circle decisions with actual accepted/delivered/cancelled orders before enabling it.
- **Defer:** paid geocoding on every app launch, buyer background GPS, live-traffic ETA and ML delivery promises. These add recurring cost/privacy risk without current evidence of positive unit economics.

Any future polygon should be versioned and scoped to an outlet or operating zone, with a documented fallback policy. Never silently widen an outlet's delivery area when geometry is absent or stale. Record source, effective time and approval actor for every coverage change.

## Reliability and privacy invariants

- Validate finite latitude/longitude and legal bounds client- and server-side.
- Use request sequence IDs so late serviceability responses cannot overwrite a newer selection.
- Keep location permission optional for browsing. When a manual address-search/map-pin path is not available, explain the GPS requirement before the buyer attempts to save a pin.
- Do not collect buyer background location. It is not required for food/grocery discovery.
- Keep rider background location separately consented and active only for the delivery workflow.
- Avoid logging raw buyer coordinates in analytics. Prefer coarse geohash/zone IDs and retention limits.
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

## Rollout

1. Keep current GPS + saved-pin + outlet-aware serviceability as baseline.
2. Fix destination and selection correctness before visual additions.
3. Pilot polygon coverage only for outlets with known false-positive/false-negative radius cases.
4. Instrument coarse zone outcomes (eligible, ineligible, unknown, checkout revalidation rejection) without raw coordinates.
5. Review delivery cancellation, rider travel and support contact rates before changing coverage or promising faster SLAs.

## Execution update — 2026-11-12

The location rollout branch adds the following verified source changes:
- `GET /config/stores/:storeId/geo` (admin only) reads an explicit outlet center/radius; JSON `null` means no outlet override.
- `PATCH /config/stores/:storeId/geo` automatically updates the GeoHash index. New tile membership is added first and only old-only cells are removed, so overlapping tiles are retained during a move.
- Exact outlet checks and the full index rebuild now use the same 5 km outlet fallback when outlet coordinates exist but the outlet radius is null.
- Admin Web has an outlet selector, saved-coverage read, validated center/radius form, confirmation step and a separate full-index recovery action. Admin geo form state is cleared on logout/session expiry.
- Buyer mobile address creation requests a location fix for that save rather than attaching a new typed label to previously selected context coordinates. Expo may return a last-known position when a new fix is unavailable; the UI explains that text is not geocoded. English, Hindi and Bhojpuri explanations are provided.
- The E2E script now checks the admin geo read and probes buyer outlet discovery without passing a `storeId`.

Regression tests were added for overlapping tile replacement, immediate geo index updates, the aligned 5 km radius, address coordinate selection and the Hindi/Bhojpuri helper copy. They are authored, not executed in this change session.

## Evidence and limitations

Repository source and tests were inspected on 2026-11-12. The linked GitHub workflow history indicates Actions runner allocation has previously failed before steps executed; therefore source presence or authored tests must not be reported as passing runtime verification. No Swiggy private backend or internal app behavior was accessed. No local Android device was available for this operation.
