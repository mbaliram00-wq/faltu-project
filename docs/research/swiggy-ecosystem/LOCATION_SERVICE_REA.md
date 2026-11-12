# REA: Swiggy Location Service → Faltu Adaptation

**Research date:** 2026-11-12  
**Scope:** Buyer address selection, saved locations, pre-order serviceability, partner/store coverage ownership, rider GPS and order tracking.  
**Status:** Evidence-based public research plus Faltu source mapping. No Swiggy private source code, credentials or internal APIs were accessed.

## 1. Evidence labels

- **PUBLIC FACT:** Directly described in public Swiggy product documentation, engineering publications or corporate material.
- **OBSERVED PRODUCT PATTERN:** Behavior visible in public consumer product guidance or app flows; does not prove backend implementation.
- **INFERENCE:** Plausible technical design consistent with public evidence, but not confirmed.
- **UNKNOWN:** Public evidence reviewed here does not establish the implementation.
- **FALTU SOURCE FACT:** Supported by current Faltu source or tests. Test source does not mean the test executed in this task.

## 2. Swiggy location service — publicly supported findings

### 2.1 Buyer destination and saved locations

**PUBLIC / OBSERVED**
- Swiggy's public ordering guidance describes using the device's current GPS location and maintaining saved delivery addresses with familiar labels such as Home, Work and Other.
- Swiggy's public Food API / Builders Club tool surface exposes saved-location retrieval and address creation. Saved locations have IDs and can be selected by ID for later calls; callers can supply coordinates rather than relying on an inferred location.
- The public add-address flow describes delivery-address details and a user-selected label/type. This supports separating the delivery coordinate from the human-readable address.

**FALTU implication**
- Keep a stable saved-address ID and one explicitly selected active destination.
- Never infer a precise delivery point from village, locality or a free-text address alone.
- Treat current GPS as a candidate until the buyer confirms it.
- Use the same exact selected coordinate pair for serviceability, quote and final checkout.

### 2.2 Pre-order serviceability

**PUBLIC FACT (historical engineering publication)**
- Swiggy Bytes' engineering article on serviceability says its decision is not just straight-line distance. Road accessibility, traffic, estimated travel time and available delivery capacity are described as relevant dimensions.
- Public engineering content supports the product concept of a deliverable area that can differ from a simple circular radius.

**INFERENCE**
- A large delivery marketplace likely combines geographic candidate discovery with more expensive eligibility checks and operational constraints. The exact current service decomposition, geometry store, routing provider, candidate index and thresholds are not publicly established by the sources reviewed here.

**FALTU implication**
- Keep candidate lookup separate from exact eligibility.
- Use current outlet coordinates/radius, hours, approval and intake as the authoritative checks.
- Treat a GeoHash candidate as a candidate, never as proof that the buyer is serviceable.
- Consider road-aware polygons only after measuring failures caused by rivers, bridges, road access or administrative boundaries in Bihar.

### 2.3 Rider location and tracking

**PUBLIC FACT (historical mobile engineering publication)**
- Swiggy's 2019 delivery-partner app article describes a mobile synchronization layer that reconciles server mutations with local persisted state, events/pub-sub and finite state machines for delivery-related UI and background work.
- Swiggy's public corporate material describes rider allocation and real-time delivery tracking as capabilities.

**UNKNOWN**
- The exact current rider GPS cadence, transport, storage, retention, stale-fix policy, dispatch algorithm and current mobile architecture are not established by those historical publications.

**FALTU implication**
- Keep rider GPS separate from the buyer's saved address.
- Dispatch owns rider-location ingestion and post-assignment tracking.
- Buyer address selection must not require background location.
- Treat stale or missing rider fixes as unknown and fall back to a status-based ETA rather than presenting stale coordinates as live.

### 2.4 What must not be copied or assumed

- Swiggy's private service boundaries, databases, queues, geospatial indexes, dispatch scoring, traffic models or internal APIs.
- Any exact GPS cadence or delivery-radius threshold not stated in current public evidence.
- Swiggy branding, copy, proprietary assets or source code.
- A universal "10-minute" promise; speed depends on actual outlet coverage, inventory, operating hours, rider capacity and road access.

## 3. Faltu current implementation map

| Layer | Faltu owner | Current source-backed behavior |
|---|---|---|
| Buyer GPS | `apps/buyer-mobile/src/state/LocationContext.tsx` | Foreground permission, bounded GPS acquisition, last-known fix fallback, local cache and serviceability tri-state |
| Draft vs active pin | `LocationContext.requestLocation({ apply: false })` | Draft coordinates are captured without persisting or changing the active buyer destination |
| Buyer map pin | `apps/buyer-mobile/src/components/AddressPinMap.native.tsx` | Native map pan with a fixed centre pin; Android needs the already-configured restricted Maps SDK key; absent key has an explicit fallback |
| Address entry | `apps/buyer-mobile/src/screens/AddressPickerScreen.tsx` | House/village, locality/tola/mohalla, landmark, block/town, district and optional six-digit PIN; English/Hindi/Bhojpuri prompts |
| Saved pin book | `packages/modules/cart/src/pin-book.ts` | Buyer-scoped list up to five addresses; Redis TTL with process-memory fallback; stable address IDs |
| Active pin | `/cart/pin`, `/cart/pins/:addressId/use` | Server primary pin is updated before local context is synchronized for saved-address activation |
| Serviceability | `packages/modules/config/src/service.ts` | GeoHash candidate lookup plus exact Haversine, hours, partner intake and restaurant approval checks |
| Discovery | `packages/modules/catalog` + buyer Home | Store-scoped IDs filter buyer Home where the serviceability result is outlet-scoped; checkout still checks the actual cart outlet |
| Checkout | `apps/buyer-mobile/src/screens/CheckoutScreen.tsx`, cart module | One resolved destination for address display, store-specific serviceability, quote and order |
| Admin coverage | `PATCH /config/stores/:storeId/geo`, `POST /config/serviceability/reload` | Admin controls outlet coordinates/radius and rebuilds candidate coverage |
| Rider GPS | Dispatch module + `apps/delivery-mobile` | Separate rider H3/location path; used after assignment for dispatch and tracking |

## 4. Bihar-first Faltu user journey

1. The buyer chooses current GPS or selects a previously saved address.
2. For a new address, a fresh GPS point is captured as a draft. It does not change the active destination.
3. The buyer may pan the native map until the centre pin is at the entrance/delivery point.
4. The buyer enters house/village, tola/mohalla, landmark, block/town, district and optional PIN code. PIN shape is checked when supplied; PIN-to-locality correctness is not currently verified.
5. The app saves the address and uses the returned saved ID to update the server's primary delivery pin. Only after activation does the local buyer location context change.
6. The serviceability engine returns independent Food and Grocery availability. A failure to check is unknown, not an out-of-zone verdict.
7. Checkout probes the actual cart outlet and reuses the same destination coordinates for quote and order.
8. After dispatch assignment, the rider app sends its own GPS. Buyer tracking consumes rider location separately from the saved destination.

## 5. Faltu safeguards and reliability rules

- **Permission:** foreground location only for buyer discovery/address selection; permission denial must preserve manual address entry.
- **Draft isolation:** draft GPS must not overwrite the active destination or local cache.
- **Stale async responses:** revision fencing prevents late cache/GPS results replacing a newer selection.
- **Server/client consistency:** saved-address activation happens server-side before local context update.
- **Duplicate protection:** after address-book creation succeeds, clear the form before attempting activation; if activation fails, ask the buyer to select the saved row rather than submit a duplicate.
- **Serviceability truth:** `true` means serviceable, `false` means confirmed unavailable, `null` means not checked/unknown. Never convert a network failure into `false`.
- **Outlet truth:** exact Haversine, opening hours, partner intake and restaurant approval checks remain authoritative after GeoHash candidate lookup.
- **Index freshness:** missing/dirty/unreadable index state bypasses GeoHash narrowing. The clean/dirty marker expires before the 24-hour GeoHash bucket TTL, so the full database scan becomes the safe fallback when the index ages.
- **Checkout:** changing destination invalidates old availability/quote; the server independently revalidates the final cart outlet and quote.
- **Privacy:** do not log raw buyer coordinates or address text; no buyer background GPS; use coarse zone identifiers for analytics.
- **Low-end Android:** bounded GPS calls, no infinite spinner, manual fallback, map disabled with a clear message when Android map key is absent.

## 6. Ecosystem ownership

| Actor | Owns | Must not own |
|---|---|---|
| Buyer | Personal delivery destination and saved address book | Outlet coverage or rider GPS |
| Restaurant partner | Store hours and intake state | Self-approving coverage expansion |
| Dark-store / picker staff | Picking/packing work for the assigned store | Buyer destination or geospatial index configuration |
| Admin / operations | Store coordinate/radius changes, coverage reload and service-area approval | Buyer personal address edits |
| Rider | Own live location during delivery and dispatch execution | Buyer saved addresses or outlet radius |

Partner self-service outlet map editing, address autocomplete, normalized address/PIN verification and polygon authoring are not current Faltu capabilities. Do not imply otherwise.

## 7. Adopt / test / defer

| Decision | Capability | Reason |
|---|---|---|
| **Adopt** | Stable saved-address IDs and one active destination | Prevents label/coordinate mismatch and makes checkout deterministic |
| **Adopt** | Separate buyer pin from rider GPS | Clear privacy and system ownership boundary |
| **Adopt** | Unknown vs confirmed-unserviceable states | Prevents network outages appearing as coverage denials |
| **Adopt** | Hindi and Bhojpuri address prompts | Relevant to Bihar adoption; still needs native-speaker QA |
| **Test** | Coverage polygons for selected Bihar outlets | Validate only where radial checks demonstrably fail because of roads, rivers or bridges |
| **Test** | Better district/PIN normalization | Needs reliable source data and explicit address model migration |
| **Test** | Partner-proposed, admin-approved store pin correction | Avoid unauthorized merchant radius expansion |
| **Defer** | Paid place autocomplete on every address/app launch | Cost and API dependence without conversion/accuracy evidence |
| **Defer** | ML/traffic-driven pre-order ETA | Current calibration and route/capacity data are insufficient |
| **Defer** | Continuous buyer background location | Not required for grocery or restaurant discovery |

## 8. Open gaps

1. Address details still share one 240-character label field. A future migration should create typed address fields while preserving backward compatibility.
2. Android map adjustment requires `EXPO_PUBLIC_GOOGLE_MAPS_API_KEY`, restricted to Maps SDK for Android. No Places API is enabled by this implementation.
3. Address autocomplete and authoritative PIN/district validation are not implemented.
4. Partner coordinate proposals and admin polygon tooling are not implemented.
5. Runtime verification on physical Android and iOS, with and without the Android Maps key, remains mandatory.
6. The current GeoHash dirty-index fallback needs load measurement because full database scans are slower. Measure p95/p99 serviceability latency and DB load before broad rollout.

## 9. Sources

1. Swiggy Bytes, “A brief introduction to Engineering challenges at Swiggy”, 2021-03-15: https://medium.com/swiggy-bytes/engineering-challenges-at-swiggy-430dea6c86a3 — public historical serviceability dimensions and shared hyperlocal commerce primitives.
2. Swiggy Bytes, “Architecture and Design Principles Behind the Swiggy’s Delivery Partners app”, 2019-11-13: https://medium.com/swiggy-bytes/architecture-and-design-principles-behind-the-swiggys-delivery-partners-app-4db1d87a048a — historical rider mobile sync/persistence/events/state-machine discussion.
3. Swiggy public ordering guide: https://blog.swiggy.com/food/a-beginners-guide-to-ordering-food-online/ — observed GPS and saved-address consumer pattern.
4. Swiggy public Food / Builders Club API reference: https://mcp.swiggy.com/builders/docs/reference/food/ — public saved-location and address API surface. Availability and exact methods depend on its current access terms.
5. Swiggy corporate prospectus, filed 2024-11-08: https://www.swiggy.com/corporate/wp-content/uploads/2025/01/Swiggy-Limited-Prospectus-Final-filing1.pdf — high-level rider allocation and tracking capability statements.
6. Swiggy public privacy policy: https://driver-media-assets.swiggy.com/roadrunner-assets/sites/privacy-policy.html — user-location privacy and permissions context.

**Research limitation:** these sources establish public product/engineering statements, not Swiggy's current private implementation. Re-check publication dates and access terms before using any public API integration.
