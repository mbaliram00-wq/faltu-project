# Buyer Mobile — Food Home discovery

**Status:** Implemented
**Last updated:** 2026-11-12
**Scope:** `apps/buyer-mobile` only (HomeScreen food mode, RestaurantCard,
HeroBanner, CartScreen line merge). Backend data via `Store.cuisine` /
`Store.imageUrl` + the 6-restaurant seed — no backend behaviour changed in
this workstream.

---

## Information architecture (food mode, top → bottom)

1. `LocationBar` — picked address; subtitle carries the city promise (`~N min` open / `Opens HH:MM` closed) once a pin is serviceable.
2. `ServiceSwitcher` — Food/Grocery pills (`home-service-food`); compact twin
   (`home-compact-switch`) takes over after 120dp of scroll.
3. Search entry (`home-search-entry`) → Discover screen.
4. Recent-search chips (max 5).
5. Delivery context (`home-delivery-context`) — `Delivering in <city> · <fee>`,
   **city-level** (address zone, not a per-store promise).
6. Hero banner (`home-hero-<slide-id>`) — ≤3 slides, manual paging:
   top-rated store slide (food only) → mode promo → offers. Hidden over
   empty/offline states so it can't push the state CTA under the tab bar.
7. Cuisines rail (`home-cuisine-rail`, chips `home-cuisine-<name>`) — taps
   open Discover pre-queried. Rendered only when >1 distinct cuisine.
8. "Order again from your history" — only when prior orders exist.
9. For you feed (`home-feed`) — HomeContext feed sections, deduped by item
   set, cuisine items only, rendered as `RestaurantCard` (feed items are
   stores — never `ProductTile`, which would show ₹0 + post a store id as
   `productId`).
10. Nearby — every cuisine store, subtitle `N stores delivering`; exhaustive
    list sits **below** the discovery rails.
11. Sticky cart bar + floating tab dock.

Not serviceable (outside zone / past closing) → `EmptyStateView
kind=serviceable`; no restaurants → `kind=search`; offline → `kind=offline`.

## Data provenance

| Field | Source | Rule |
|---|---|---|
| `Store.cuisine` | Prisma migration + seed | `null` ⇒ grocery dark store; set ⇒ restaurant. Demo store stays `null`. |
| `Store.imageUrl` | seed | Card + hero imagery; missing ⇒ map-pin placeholder. |
| ETA / openNow | `LocationContext` delivery (city config) | City-level only; ETA may fall back to `store.slaMinutes`. Missing availability remains unknown in `RestaurantCard` and is shown as `Availability unconfirmed` rather than treated as open. |
| Feed sections | `HomeContext` (monolith home feed) | Filtered to cuisine items + deduped client-side. |

Seed: 6 restaurants (`61000000-…-0005` … `-0010`) with cuisine, imageUrl,
rating, products; `pnpm --filter @faltu/db seed`.

## Availability presentation (updated 2026-11-12)

- `RestaurantCard` uses the shared tri-state resolver: `open`, `closed`, or `unknown`.
- Unknown is neutral and explicitly labelled; it is not dimmed or accessibility-disabled because the card can still open the menu.
- Confirmed closed is dimmed and announced as closed.
- The Home card does not infer open status from a missing `openNow` value.

## Deliberate ceilings (documented, not bugs)

- **Hero has no auto-advance** — a 4s timer raced taps (content moved under
  the touch point; killed `home-nav` E2E and would hit real users). Manual
  dots + swipe only. Re-adding auto-advance needs pause-on-touch *and*
  pause-on-blur.
- **ETA/openNow are city-level**, no per-store realtime promise; `slaMinutes`
  is the store's own SLA.
- **Closed hours reuse the `serviceable` empty state** — no per-store
  "Opens at HH:MM" delivery line (needs per-store hours API).
- **Cart lines are thin** (`GET /cart` = id + qty): `CartScreen` merges the
  grocery home feed, then fetches the cart's store menu once
  (`searchCatalog(storeId, {})`) when a line (restaurant dish) isn't in the
  feed. Checkout screen re-renders lines from the same cart state.
- Feed default ETA (10 min) when the feed omits one.

## Verification

- Unit: `pnpm test` — buyer-mobile 192/192, catalog 26/26 (honesty mapping).
- Contract: `pnpm check:api-contract` (openapi + API.md + matrix).
- E2E (2026-10-01, all green): `food/run-all.sh` — journey, quantity, back,
  duplicate-add, unavailable; `home/` suite — cuisine-rail, home-nav,
  home-deeplink, home-refresh, home-render, home-switch; `cart/` suite.

## Related

- `apps/buyer-mobile/.maestro/README.md` — flow layout, selector policy.
- `docs/CONTEXT.md` §1 — order states (unchanged here).
- `docs/audit/lessons-ledger.md` — hero race, tab-bar tap, fold-assert lessons.
