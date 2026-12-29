# Buyer Mobile — Food Home discovery

**Status:** Partial
**Last updated:** 2026-12-29
**Scope:** Buyer Home/LocationContext/RestaurantDetail, config serviceability,
and the cart quote/checkout gate, plus RestaurantCard and CartScreen line merge.
Home filters outlet IDs only when the backend response is `scope=store`; the
global `/stores` API itself remains an unfiltered directory. [Restaurant Detail](RESTAURANT_DETAILS.md)
checks the selected outlet and pin. See [Food delivery](../../ECOSYSTEM_SERVICES.md#food-delivery)
for the subsequent kitchen and rider handoff.

---

## Information architecture (food mode, top → bottom)

1. `LocationBar` shows the picked address and an estimate or opening time when available. The estimate covers the city and cannot establish a restaurant's preparation time.
2. `ServiceSwitcher` — Food/Grocery pills (`home-service-food`); compact twin
   (`home-compact-switch`) takes over after 120dp of scroll.
3. Search entry (`home-search-entry`) → Discover screen.
4. Recent-search chips (max 5).
5. Delivery context (`home-delivery-context`) — `Delivering in <city> · <fee>`,
   **city-level** (address zone, not a per-store promise).
6. Hero banner (`home-hero-<slide-id>`) — ≤3 slides, manual paging:
   restaurant spotlight (Food only; menu link, not a delivery promise) → mode
   promo → offers. Hidden over empty/offline states so it can't push the state
   CTA under the tab bar.
7. Cuisines rail (`home-cuisine-rail`, chips `home-cuisine-<name>`) — taps
   open Discover pre-queried. Rendered only when >1 distinct cuisine.
8. Food "Order again" rail — up to five completed orders from known restaurant stores, each with its own explicit reorder action; opens full history from "See all". The rail is hidden when no eligible order exists.
9. For you feed (`home-feed`) — HomeContext feed sections, deduped by item
   set, cuisine items only, filtered to eligible outlet IDs when
   `scope=store`, rendered as `RestaurantCard` (feed items are stores — never
   `ProductTile`, which would show ₹0 + post a store id as `productId`).
10. Restaurant list — `Restaurants delivering here` when per-outlet coverage
    is available; otherwise `Restaurants on Faltu` remains a directory label
    and its count is explicitly listed, not a delivery promise.
11. Sticky cart bar + floating tab dock.

Not serviceable (outside zone / past closing) → `EmptyStateView
kind=serviceable`; no restaurants → `kind=search`; offline → `kind=offline`.

## Food repeat-order eligibility

- The selector identifies restaurants from a non-empty persisted `Store.cuisine` value; Grocery dark stores have no cuisine marker.
- Only `DELIVERED`, `SETTLEMENT_PENDING` and `SETTLED` orders with at least one line are eligible. The server's existing history order is preserved and the Home shelf is capped at five cards.
- When outlet-level serviceability is known (`scope=store`), orders from outlets not in the current address's serviceable ID set are omitted. A city-only/unknown coverage response does not falsely mark an outlet unavailable; quote/checkout remains the final gate.
- Reorder targets the exact order selected. If the current cart is non-empty, the buyer must explicitly confirm replacement; CartProvider handles offline queue/account guards and keeps client cart state synchronized.
- Reorder copies product IDs and quantities from history. The server checks that the restaurant still lists the requested dishes before replacing the basket. Review current prices, extras and the outlet before checkout. See [checkout test results](../../ECOSYSTEM_SERVICES.md#local-checkout-findings).
- Orders for stores no longer present in the current store directory remain available from Orders history, but are not guessed into the Food Home shelf.

## Data provenance

| Field | Source | Rule |
|---|---|---|
| `Store.cuisine` | Prisma migration + seed | `null` ⇒ grocery dark store; set ⇒ restaurant. Demo store stays `null`. |
| `Store.imageUrl` | seed | Card + hero imagery; missing ⇒ map-pin placeholder. |
| ETA / openNow | `GET /stores` store payload | `etaMinutes` is the store's city-anchor SLA; `openNow` is server-clock city hours with the merchant intake switch applied. These are store-specific, but do not prove the selected address is inside that store's delivery radius. Null availability stays unknown in `RestaurantCard`. `LocationContext.delivery` is only the generic city/address context line, not a per-card override. |
| Feed sections | `HomeContext` (monolith home feed) | Filtered to cuisine items + deduped client-side; additionally intersected with eligible outlet IDs in `scope=store` mode. |
| Outlet eligibility | `GET /config/serviceability?lat=&lng=` | `scope=store`: Home retains only `hits[].storeId` where `serviceable=true`; this includes geocoded candidates and actual city-default Store rows that still use their configured anchor. `scope=city`: eligible outlet IDs remain unknown and the UI keeps the directory rather than claiming every restaurant delivers. |
| Restaurant detail | Same endpoint with `storeId` | One outlet-specific request per active restaurant/pin. Exact outlet hit controls the ADD state; check failure remains unknown and is rechecked at checkout. |
| Checkout eligibility | Cart quote + checkout | The server sends the cart's actual `storeId` to the store-specific serviceability probe; Home filtering is not a security or checkout boundary. |

Seed: 6 restaurants (`61000000-…-0005` … `-0010`) with cuisine, imageUrl,
rating, products; `pnpm --filter @faltu/db seed`.

## Availability presentation (updated 2026-11-12)

- `RestaurantCard` uses the store's own `openNow` payload through the shared tri-state resolver: `open`, `closed`, or `unknown`.
- A generic `LocationContext.delivery.openNow` result must not override a store's manual CLOSED/PAUSED intake state.
- Unknown is neutral and explicitly labelled; it is not dimmed or accessibility-disabled because the menu remains inspectable.
- Confirmed closed is dimmed and announced as closed, but the card remains navigable.
- The card's ETA comes from that store's city-anchor fulfillment payload; it is not an address-specific travel estimate.

## Deliberate ceilings (documented, not bugs)

- **Hero has no auto-advance** — a 4s timer raced taps (content moved under
  the touch point; killed `home-nav` E2E and would hit real users). Manual
  dots + swipe only. Re-adding auto-advance needs pause-on-touch *and*
  pause-on-blur.
- **The global `GET /stores` endpoint is still not coordinate-filtered:** Home intersects the directory and For-you feed with `serviceableStoreIds` only when the serviceability response is `scope=store`. Search remains a global discovery surface in this slice; checkout independently blocks an unserviceable cart outlet.
- **RestaurantDetail checks one outlet for one selected pin:** while the check is pending or the outlet is confirmed unavailable, menu browsing remains enabled but ADD is disabled. A failed request displays an unverified state and does not falsely tell the buyer the restaurant is out of range; quote/checkout repeat the server-side check.
- **Index freshness is operational:** outlet GeoHash coverage must be rebuilt after coordinates/radius/topology changes. There is no live CDC/Redpanda updater in this runtime; a non-empty stale index can omit a newly added outlet until reload.
- **City-only fallback is deliberately not sold as outlet coverage:** when no geocoded outlet rows are available, `scope=city` leaves the Home directory unfiltered and labelled as a directory. When only some outlets are geocoded, real city-default Store rows without coordinates are included in the `scope=store` hit set using their linked city anchor.
- **Per-outlet opening hours are not modeled yet:** a non-city-linked restaurant uses its partner intake switch; city opening hours apply when the outlet is linked to a city anchor. Do not invent outlet-specific `Opens at` times.
- **Closed hours reuse the `serviceable` empty state** — no per-store
  "Opens at HH:MM" delivery line (needs per-store hours API).
- **Cart details.** `GET /cart` lines include the product ID, quantity and
  optional customizations. [CartScreen](../../../apps/buyer-mobile/src/screens/CartScreen.tsx)
  uses [useCartMenu](../../../apps/buyer-mobile/src/hooks/useCartMenu.ts) to
  fetch the outlet's catalogue when the Home feed lacks a dish.
- **Delivery estimate.** Home omits the location bar estimate when the city
  is closed or the estimate is missing. An outlet card may show a city default.

## Historical verification

- Unit: `pnpm test` — buyer-mobile 192/192, catalog 26/26 (honesty mapping).
- Contract: `pnpm check:api-contract` (openapi + API.md + matrix).
- Historical E2E (2026-10-01): the listed food/home/cart suites passed at that
  revision. The outlet-scope and cart-store gate changes in this pass have not
  yet been run locally or on device; CI must validate them before merge.

## Related

- `apps/buyer-mobile/.maestro/README.md` — flow layout, selector policy.
- `docs/CONTEXT.md` §1 — order states (unchanged here).
- `docs/audit/lessons-ledger.md` — hero race, tab-bar tap, fold-assert lessons.
