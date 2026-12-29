# Buyer Mobile — Restaurant Details

**Status:** Implemented
**Last updated:** 2026-12-29
**Scope:** [RestaurantDetailScreen](../../../apps/buyer-mobile/src/screens/RestaurantDetailScreen.tsx) in the Food journey. See [Food Home](FOOD_HOME.md) for discovery and [checkout findings](../../ECOSYSTEM_SERVICES.md#local-checkout-findings) for menu availability limits.

---

## Information architecture (top → bottom)

1. Hero image + back (`restaurant-back`) + share (`restaurant-share`,
   `Share.share` → `https://faltu.com/restaurant/<id>`).
2. Name, cuisine, rating, ETA (`restaurant-eta`), fee (`restaurant-fee`),
   free-delivery hint (`restaurant-free-above`).
3. Status pill (`restaurant-status`) — `Open now` / `Closed · Opens HH:MM` /
   `Availability not confirmed`. Restaurant intake, address eligibility and menu freshness each affect Add.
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

An overall unserviceable destination opens the address-picker prompt. When only
this restaurant is unavailable, the menu stays browsable. A failed menu refresh
leaves existing items visible with ordering disabled. With no items, a load
failure offers retry, an empty search offers reset and an empty menu has its own message.

## Data provenance

| Field | Source | Rule |
|---|---|---|
| Open/closed, opens/closes | `GET /stores/:storeId` | The outlet's intake switch and city schedule inform `openNow`. A confirmed closure blocks Add. Missing availability renders `Availability not confirmed`. |
| ETA | `LocationContext.delivery` | Nearest serviceability hit/city-level estimate; it is not a per-restaurant travel-time promise. |
| Address-specific delivery fit | `GET /config/serviceability` with `lat`, `lng` and `storeId` | A pending or negative result blocks Add. A failed check shows an unverified message and leaves the final check to checkout. The [product page](PRODUCT_DETAILS.md) requires a positive result to add or increase quantity. |
| Delivery fee, free-above | `useCityDelivery()` | The city fee is a preview. Hide missing values. The checkout quote determines the payable amount. |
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
- `ProductDetailScreen` adds through `useCartConflict`. The server rejects
  a cross-store add to a non-empty cart with `CART_STORE_MISMATCH`.
- `CategoryGridScreen` renders the conflict `dialog` it was discarding.
- `useCartConflict` "Clear & add": `try/catch` + busy spinner + toast;
  `DialogModal` actions may return a promise and keep the dialog open until
  it settles (sync actions auto-close as before).
- `ProductCard` optional `orderable` prop (default `true`).

## Deliberate ceilings (documented, not bugs)

- **No grouped modifier system** — per-dish optional extras exist, but required groups, min/max choices and grouped modifiers are not part of the current API contract.
- **Customized quantities** — the [cart store](../../../packages/modules/cart/src/store.ts) merges additions by `productId`. Adding the same dish with different extras can increase the original line's quantity while keeping its first customization. Separate customized servings remain a [product requirement](../../PRD.md#42-restaurant-food-delivery).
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
