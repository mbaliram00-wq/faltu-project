# Buyer Mobile — Store Details

**Status:** Implemented
**Last updated:** 2026-12-29
**Scope:** grocery/quick-commerce store page — `StoreDetailScreen` + `utils/storeDetail.ts`
on mobile, targeted fixes on `buyer-web`, and the `GET /stores` / `GET /stores/:id`
fulfillment fields they consume (contract updated: `docs/openapi.yml` Store schema,
`docs/API.md`).

---

## Why a separate screen

[Restaurant Details](RESTAURANT_DETAILS.md) and [Grocery Store Details](../../../apps/buyer-mobile/src/screens/StoreDetailScreen.tsx) both check the selected outlet and pin through `GET /config/serviceability`. Grocery requires a positive result, an open or unconfirmed intake state and a loaded, error-free catalogue before enabling Add. The restaurant menu handles an unknown delivery result differently.

## Backend fulfillment fields (`GET /stores`, `GET /stores/:id`)

| Field | Type | Meaning |
|---|---|---|
| `etaMinutes` | `number \| null` | City-anchor SLA (`CityConfig.slaMinutes`) |
| `openNow` | `boolean \| null` | Server-clock hours (`openLocal`/`closeLocal`/`timezone`); same hours checkout enforces |
| `openLocal` / `closeLocal` | `string \| null` | `HH:MM` in `timezone` |
| `timezone` | `string \| null` | IANA zone of the anchor city |
| `deliveryFeePaisa` | `number \| null` | City delivery fee, integer paisa (ADR-005) |
| `freeDeliveryAbovePaisa` | `number \| null` | Free-delivery threshold; null/0 = none |

**Rule: `null` = no city anchor ⇒ show no promise.** Never render a zero fee
or a fake ETA. `openNow` is computed per request (city list cached 30s);
checkout re-checks hours authoritatively.

Address-dependent truth (per-store radius override, saved pin) stays on
`GET /config/serviceability?storeId=` — the store payload cannot know the
buyer's pin.

Wiring: `CatalogServiceDeps.getStoreFulfillment` → composition root
(`apps/backend/monolith/src/server.ts`) → `attachStoreMeta` in
`packages/modules/catalog/src/service.ts`. Hook throw ⇒ all-null (never
blocks the route).

## Information architecture (StoreDetailScreen)

1. Hero + back (`store-back`) + share (`store-share`, → `faltu.com/store/<id>`).
2. Name (`store-name`), location, rating, ETA (`store-eta`), fee (`store-fee`),
   free-above (`store-free-above`).
3. Status pill (`store-status`) — rendered **only when `openNow` is known**
   (unknown ⇒ no pill, a guess is worse than silence). Closed ⇒ every
   `ProductCard` gets `orderable=false`.
4. Offers strip — `listPromos({limit:6})`, chips `store-offer-<CODE>`
   (`SAVE50 · ₹50 off when cart ≥ ₹100`). Strip failure is silent; checkout
   still validates codes.
5. In-store search (`store-search` / `store-search-clear`) — instant local
   filter; server `q` only at the 200-item cap (same as restaurant page).
6. Sticky category rail + `SectionList` — same `buildMenuSections()` /
   `jumpToSection` / viewability sync as `RestaurantDetailScreen`.
7. Collapsible About (`store-about`), `StickyCartBar`, conflict `dialog`.

Store-scoped serviceability `false` ⇒ `EmptyStateView kind=serviceable`
(CTA → address picker) — same treatment the restaurant page gives a
city-level miss. Foreground revalidation (AppState) refreshes store +
serviceability, mirroring `ProductDetailScreen`.

## Grocery home shelf

`HomeScreen` grocery branch renders `Grocery stores on Faltu` — grocery
stores (no `cuisine`) from the global `GET /stores` directory in a vertical
shelf of `RestaurantCard` (`testID="store-card"`, ETA uses each store's
city-anchor `slaMinutes ?? etaMinutes`), each tap → `storeDetail`. The
directory endpoint is global. [Grocery Home](GROCERY_HOME.md) narrows the list
when it has eligible outlet IDs. `StoreDetailScreen` then checks the specific
store and selected pin. Route registered in
`HomeStack` + `SearchStack`
(`nav/stacks.tsx`); deep links `faltu://store/<id>` / `https://faltu.com/store/<id>`
(allowlist `state/deepLinkRoute.ts`, dispatch `state/DeepLinkProvider.tsx`).

## buyer-web (targeted fixes, not a parity rebuild)

- `StoreDetailPage` header shows the same fulfillment fields (open/closed
  badge, ETA, fee, free-above, hours) — `null` hides the line.
- `AddToCartButton` refuses ADD when the store is `openNow === false`
  (positive knowledge only; unknown stays orderable).
- Grocery search sends `q` (`loadProducts` used to send it only for
  `searchMode === 'dishes'`, which grocery never sets — every grocery query
  returned the unfiltered catalog); store-name matching is now
  restaurants-mode only.
- `FilterBar` sorts limited to what `parseProductSort` accepts
  (`name`/`price_asc`/`price_desc`) — `delivery_time`/`rating`/`popularity`
  chips used to activate and silently do nothing.
- Cart fee honesty: `CartTotals.feeKnown` — no city config renders
  "At checkout", never a ₹0/"free" guess.
- Feed ETA (W7): `getHomeFeed` uses `getStoreFulfillment` per store,
  falling back to the city SLA default (10) when the hook or anchor is absent.

## Deliberate ceilings (documented, not bugs)

- **No `minOrderPaisa`** — backend has no per-store minimum; clients treat
  0/null as none.
- **No store-level favorites** — favorites API is product-scoped.
- **No per-store offers field** — offers strip lists global promo codes.
- `GET /stores` returns a global directory. Home filters it when it knows
  which outlets serve the address. Stock changes do not push live updates to this screen.
- **buyer-web is fixes-only** — no mobile-parity store page rebuild.
- **Share URL ceiling** — `faltu.com/store/<id>` matches the deep-link
  allowlist; no universal-links config yet.

## Test IDs (E2E)

`store-back`, `store-share`, `store-name`, `store-status`, `store-eta`,
`store-fee`, `store-free-above`, `store-offer-<CODE>`, `store-search`,
`store-search-clear`, `store-category-all`, `store-category-<value>`,
`store-item-<productId>`, `store-about`, `store-card` (home shelf),
plus `product-<id>-add/inc/dec/qty` via `CartStepper`.

Unit tests: `src/utils/storeDetail.test.ts` (7), `state/deepLinkRoute.test.ts`
(store route), `packages/modules/catalog/src` (fulfillment embed + feed ETA).
