# Buyer Mobile — Restaurant Details

**Status:** Implemented
**Last updated:** 2026-11-12
**Scope:** `apps/buyer-mobile` only (RestaurantDetailScreen + shared ProductCard /
DialogModal / useCartConflict fixes). **No backend or API-contract change** — status,
fee and hours are composed client-side from data checkout already enforces.

---

## Information architecture (top → bottom)

1. Hero image + back (`restaurant-back`) + share (`restaurant-share`,
   `Share.share` → `https://faltu.com/restaurant/<id>`).
2. Name, cuisine, rating, ETA (`restaurant-eta`), fee (`restaurant-fee`),
   free-delivery hint (`restaurant-free-above`).
3. Status pill (`restaurant-status`) — `Open now` / `Closed · Opens HH:MM` /
   `Availability not confirmed`. Only confirmed closed blocks ADD; unknown
   remains browsable and does not claim the store is open.
4. Menu search (`restaurant-menu-search` / `restaurant-menu-clear`) — instant
   **local** filter; server `q` only when the menu hit the 200-item cap.
5. Category rail — appears after 140px of scroll (`railVisible`), chips
   (`restaurant-category-all`, `restaurant-category-<value>`), tap jumps via
   `scrollToLocation`, scroll syncs the active chip via
   `onViewableItemsChanged` (stable ref + module-level viewability config).
6. `SectionList` — sections from `buildMenuSections()` (facet order +
   `Other` bucket), items `menu-item-<id>`, virtualized (the old
   `FlatList scrollEnabled={false}` inside `ScrollView` was not).
7. Footnote when `originalCount >= 200` (server default cap), then
   collapsible About (`restaurant-about`) — address, hours, ETA, fee,
   free-above, rating.
8. `StickyCartBar` uses `cartSubtotalPaisa` from `CartProvider` (was a local
   recompute that missed cart-level adjustments).

Not serviceable ⇒ `EmptyStateView kind=serviceable` (CTA → address picker).
Menu error ⇒ `kind=offline`; empty result ⇒ `kind=search`.

## Data provenance

| Field | Source | Rule |
|---|---|---|
| Open/closed, opens/closes | `GET /stores/:storeId` | `store.openNow` and `openLocal/closeLocal` are the store's server-clock city-anchor hours; the merchant's manual intake switch overrides the city schedule. Missing values render `Availability not confirmed`. Only positively confirmed closed blocks ADD. |
| ETA | `LocationContext.delivery` | Nearest serviceability hit/city-level estimate; it is not a per-restaurant travel-time promise. |
| Address-specific delivery fit | — | Food Restaurant Detail does not yet run a store-scoped serviceability check. Do not describe the global location result as proof that this restaurant serves the selected pin. |
| Delivery fee, free-above | `useCityDelivery()` (← `/config/cities/:slug`) | Same figure checkout charges. `null` ⇒ line hidden, never "free". |
| Min order | — | Always 0; backend has no per-store minimum. |
| Menu sections | `searchCatalog(storeId)` (≤200) + facet `categories` | Client-side only; chip taps never refetch. |
| Share URL | hard-coded `faltu.com/restaurant/<id>` | Deep-link route is a documented ceiling (no universal-links config yet). |

Helpers: `src/utils/restaurantStatus.ts`, `src/utils/menuSections.ts`
(unit-tested, 15 tests).

## Dish detail and add-on contract (updated 2026-11-12)

- Restaurant menu items open the shared `ProductDetailScreen`, which now detects food stores from the loaded `Store.cuisine` value and shows backend-supplied `servingInfo`, `spiceLevel` and `meatType` when present.
- Food dish add-ons are fetched only for confirmed restaurant stores; grocery PDPs do not make this request.
- The current API is a **flat list of active per-dish add-ons** (`name`, `pricePaisa`, `active`). The buyer may select multiple optional extras; the sticky total reflects selected extras and the order service resolves prices from the database.
- The current contract does **not** define required modifier groups, min/max selection counts, grouped choices or mandatory selections. Do not imply those constraints in the buyer UI until the catalog and order APIs support them.

## Related fixes (same workstream)

- `RestaurantDetailScreen` load race — `storeError` / `menuError` split
  (one shared `setError` + `Promise.all` let the slower request clobber the
  other's result).
- `ProductDetailScreen` now adds through `useCartConflict` (direct
  `addToCart` from another store silently wiped the cart server-side).
- `CategoryGridScreen` renders the conflict `dialog` it was discarding.
- `useCartConflict` "Clear & add": `try/catch` + busy spinner + toast;
  `DialogModal` actions may return a promise and keep the dialog open until
  it settles (sync actions auto-close as before).
- `ProductCard` optional `orderable` prop (default `true`).

## Deliberate ceilings (documented, not bugs)

- **No grouped modifier system** — per-dish optional extras exist, but required groups, min/max choices and grouped modifiers are not part of the current API contract.
- **No per-store address-fit promise on this screen** — store hours and manual intake come from the store payload, but ETA remains city-level and Restaurant Detail does not yet call `GET /config/serviceability?storeId=` for the selected pin. Min order still has no backend field; fee is currently shown from city config.
- **No store-level favorite, reviews list, stock/price push, or
  notification→restaurant link** — see `docs/apps/buyer-mobile/FOOD_HOME.md`.
- **Chip rail sync ≠ filter** — chips jump + highlight; search is the filter.
  Section headers deliberately do **not** stick (the rail owns the top slot;
  two sticky layers fought for it).
- **200-item menu cap** is the server default; a 200-item perf menu needs a
  one-off seed script (none exists — product create has no API).

## Test IDs (E2E)

`restaurant-back`, `restaurant-share`, `restaurant-status`, `restaurant-eta`,
`restaurant-fee`, `restaurant-free-above`, `restaurant-menu-search`,
`restaurant-menu-clear`, `restaurant-category-all`,
`restaurant-category-<value>`, `menu-item-<productId>`,
`restaurant-about`, `product-<id>-add/inc/dec/qty` (via `CartStepper`).
