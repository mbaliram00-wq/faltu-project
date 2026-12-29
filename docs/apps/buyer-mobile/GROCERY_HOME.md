# Buyer Mobile — Grocery Home

**Status:** Implemented
**Last updated:** 2026-12-29
**Scope:** `apps/buyer-mobile` only. Grocery is not a route — it is the grocery
branch of `HomeScreen` (`serviceMode === 'grocery'` from `ServiceContext`).
See [pack selection](PRODUCT_DETAILS.md) and the [Grocery fulfilment guide](../../ECOSYSTEM_SERVICES.md#grocery) for stock, picking and substitutions.

---

## Information architecture (grocery mode, top → bottom)

1. `LocationBar` (`home-location-bar`) — picked address → AddressPicker. Flat text, not a card. Subtitle carries the city promise once a pin is serviceable: `~N min` (open), `Opens HH:MM` (closed), "Can't check delivery — tap to retry" (check failed). Never a rider ETA.
2. Delivery context (`home-delivery-context`) — `Delivering in <city> · <fee>`, directly under the address. Minutes live in the bar above, so the two never repeat or disagree; fee segment is silent until the city config loads. City-level (same source as food); shows for **both** modes. An unknown answer is never "not delivering here".
3. `ServiceSwitcher` — Food/Grocery labels always on (`home-service-grocery`), including the compact twin (`home-compact-switch`) after 168dp. Compact row also has `home-search-recover`.
4. Search entry (`home-search-entry`) — visible copy "What do you need today?". Discover input keeps "Search products, brands & essentials…".
5. Offline banner (`NetworkBanner`) — full-bleed, only when the network is
   down; cached shelves stay visible underneath.
6. Optional live-order strip — when an order is in an active status, links to
   its tracking screen and uses the server timeline state; it is not a new ETA
   estimate.
7. Categories — `Shop by category` + wrapped chips (no horizontal scroller).
   Tap filters in place; tap the selected category again to clear it. `See all`
   opens the full Category browser (details below).
8. Your usuals — `config.homeSections.primary` rail, `N from your orders`, Add all:
   order history ∩ live catalog, **out-of-stock excluded** (P2: an OOS line
   409s on add). No reorderable lines + prior orders → plain
   `Buy again from your history` row.
9. Popular in your store (`home-popular-rail`) — wrapped grid, not a horizontal rail. Ranking from
     `GET /stores/:id/recommendations`, minus anything Buy Again already shows.
     Hidden unless ≥2 ranked items survive in the live catalog; an empty or
     failed fetch hides this rail and nothing else.
10. `Under ₹300` — only when `valueShelf()` narrows ≥3 (seed is uniformly
     sub-₹300, so it usually does not render).
11. Products — `N items` + first 10 `ProductCard`, `See all` → Search.
12. Grocery stores on Faltu — the initial directory shows up to eight compact
     media-left rows. **See all N grocery stores** expands the remaining entries;
     **Show fewer stores** collapses back to the first eight. The count reflects
     grocery stores remaining after Home applies the outlet eligibility filter.
     Opening a card enters [Store Details](STORE_DETAILS.md), which checks that
     specific store against the selected pin.
13. Hero (`home-hero-promo-*`) — rendered **below the shelves it used to bury**
     (D2). Two slides in grocery: the store/promo slide and `promo-savings`,
     whose title/subtitle quote the first enabled record from
     `GET /config/promos` (`promoHeroCopy`) and fall back to the static
     "Offers & promo codes" copy when none is live. Same `promo-savings` id
     either way, so every deep link and E2E anchor still lands. It never
     invents a discount.
14. Sticky cart bar + floating tab dock.


## Category browser (`categories` route)

- The category index is a responsive 2/3/4-column grid using the shared
  `productGridColumns()` breakpoints. Category labels and item counts come
  from the catalog facets; the icon and pastel tile are deterministic
  fallbacks, not product/category photography.
- A persistent **Search products & brands** entry opens the existing grocery
  Discover screen. The same search action remains available after a category
  is selected, so shoppers can change intent without backing out first.
- Selecting a category fetches that category's products and reuses
  `ProductTile`, store-scoped cart-conflict handling, favorites and the
  existing sort/filter sheet.
- When filters remove every visible product, the screen explains the empty
  result and provides a one-tap **Clear filters** recovery action. A genuine
  empty catalog and a failed request keep their separate browse/offline states.

Not serviceable → `EmptyStateView kind=serviceable`; catalog loaded and empty →
`kind=catalog` (D4: was `search`, which claimed a search that never happened);
offline → `kind=offline`; no token → sign-in card.

Loading → mode-matched skeleton (`GROCERY_SKELETON_BLOCKS`: search row → chips →
category strip → hero → product rows; food gets `FOOD_SKELETON_BLOCKS`) instead
of one generic block set for both (P1).

## Data provenance

| Field | Source | Rule |
|---|---|---|
| Categories | `searchCatalog` facets | Static, alphabetical; `getCategoryCounts` mirrors it. |
| Grocery store directory | `GET /stores` and `GET /config/serviceability` | [Home](../../../apps/buyer-mobile/src/screens/HomeScreen.tsx) selects stores without a cuisine. For `scope=store` it intersects those stores with `serviceableStoreIds`. City-only coverage leaves a directory without an outlet-level guarantee. |
| ETA / city | `LocationContext` delivery | City-level, mode-agnostic (D1). |
| Buy Again | `GET /orders` ∩ catalog | Newest-first, deduped, OOS filtered (P2). |
| Popular rail | `GET /stores/:id/recommendations` | Units-sold ranking server-side; client only projects ids onto the loaded catalog. Failure → `[]` → rail hidden, nothing else affected. |
| Hero slides | `GET /config/promos` + static | Live copy only when an enabled promo record exists; otherwise the static honest fallback. |
| Serviceability error | `LocationContext.serviceError` | Check failure ≠ out-of-zone. |
| Empty vs error | `HomeContext.loadFailed` | Retryable failure → `offline`, never `catalog`. |

## Address → catalog (D3)

`HomeContext` used to read `citySlug` once at mount: picking an address in a
different city left the previous city's store, stock and prices on screen.
`HomeProvider` now subscribes `useLocation().citySlug`:

- first distinct city sighting only *records* itself (the auth/token effect
  already loaded — re-firing it here is the double-fetch the lessons ledger
  records);
- a **changed** city sets `citySlug`, which is now a `load()` effect dep →
  storeId, products, stock and prices re-derive for the new address;
- `locSeenRef` guards against `load()`'s own `listCities` correction ping-ponging
  the two states into a reload loop.

## Deliberate ceilings (documented, not bugs)

- **Home ETA is city-level**, not a per-address promise. The store page uses the store's city-anchor fulfillment fields and separately checks the selected pin against that store's serviceability radius.
- **Promo hero is copy-only** — the slide links to Offers, it never applies a
  discount inline; `/feed/home.banners` is still a stub, so there is no
  creative/banner wire.
- **Popular rail degrades to nothing** — no fallback shelf, no "trending"
  invention: an empty ranking hides the section rather than padding it.
- **Single empty/error state** — per-section failure fan-out not built. The
  popular rail is the one exception (own fetch, own failure).
- **Skeleton is a vertical approximation** — rails are horizontal; the block
  set matches heights/order, not pixel-exact rows.

## Data truthfulness (§60) — quality matrix

Every buyer-visible claim on Grocery Home, where it comes from, and how
falsification was ruled out. Rule: *show less, but show the truth.*

| On-screen claim | Source of truth | Fabrication risk ruled out | Evidence |
|---|---|---|---|
| `Delivering in <city> · <n> min` | `LocationContext` city delivery config | City-level only — never presented as per-store/per-doorstep promise | D1 gate in `HomeScreen.tsx`; `home-render` E2E; ceiling documented above |
| Category rail + counts | `searchCatalog` facets (alphabetical, static) | No invented popularity, no "trending", no dynamic ordering | provenance table; `home-render` asserts `Shop by category` |
| `N from your orders` (Buy Again) | `GET /orders` ∩ live catalog | Only real past orders; OOS lines excluded so no addable-looking dead rows | unit `groceryHome.test.ts` (OOS excluded / unknown stock kept); grocery `journey` E2E |
| Stock badge / "only N left" / out-of-stock | server inventory per store | Server is sole writer; UI never computes stock | E2E `stock-out` (add blocked), `stock-cap` (inc blocked at available), `stock-change` (server drop reaches listing + detail) |
| Prices, subtotal, bill totals | integer paisa from catalog/cart | No client-side price math beyond display; no fake discounts | E2E `bill-details` (line sums == To pay), `duplicate-add` (`₹45 × 12`) |
| Hero slides | `promoHeroCopy(promos)` over `GET /config/promos`, static fallback | Copy only ever quotes a real enabled promo record (its own description + discount + code) or the static fallback — never a made-up %off, countdown or scarcity; coupon slide points at a real endpoint (FREEDEL verified) | `promoHeroCopy` unit tests; `home-nav` scrolls to `home-hero-promo-*` and taps through to Offers; payment `coupon` E2E |
| `Popular in your store` | `GET /stores/:id/recommendations` projected onto the loaded catalog | Server-side units-sold only — no invented scores, no "trending" badge; ids the catalog no longer sells are dropped, and a stub or empty ranking hides the rail instead of faking one | `popularShelf` unit tests (incl. fallback when Buy Again owns the whole ranking); `home-render` asserts `home-popular-rail`; §56 crop captures |
| Serviceability check failure | `LocationContext.serviceError` | Rendered as "Couldn't check delivery … tap to retry", never as an out-of-zone verdict | `LocationContext.test.tsx` tri-state suite; `recheckServiceability` on press |
| `Under ₹300` shelf | `valueShelf(products)` over real prices | Renders only when ≥3 real products qualify — no seeded "deals" | `HomeScreen.tsx:411` (`under300.length >= 3`) |
| Empty catalog state | `HomeContext.loadFailed` + loaded-but-empty | D4: says "No products here yet" — never claims a search that never happened; retryable failure uses `offline`, not `catalog` | `EmptyStateView` `catalog` kind; unit + `home-refresh` E2E |
| Loading state | `GROCERY_SKELETON_BLOCKS` | Shimmer blocks only — no fake product names/prices during load | P1; `home-render` waits out the skeleton before asserting |
| ETA anywhere | city-level delivery config | Never per-store, never "arrives in 9 min" precision | deliberate ceiling (above) |

## Verification (evidence)

- **Unit:** `src/utils/groceryHome.test.ts` (buy-again OOS filter,
  `popularShelf` ranking/fallback, `promoHeroCopy` quoting),
  `src/state/HomeContext.test.tsx` (auth gate, address → catalog reload,
  popularity + promos fetch) and `src/state/LocationContext.test.tsx`
  (serviceability tri-state) — `pnpm test` in `apps/buyer-mobile`: **301/301**.
- **Gate:** `pnpm verify` green on 2026-10-01 — typecheck, tests + coverage
  40.3/34.6/32.6/42.71%, lint, build, workspace, api-contract, docs.
- **E2E (Maestro, emulator `faltu` on `emulator-5554`, artifacts under
  `e2e-artifacts/`):** latest result per flow across all runs = **86/87 pass**;
  the 1 fail is a retired flow name (`Cart dark-mode visual capture…`,
  superseded by `Cart dark + light visual capture…` which passes). Today's
  legs:

| Suite | Flows | Result |
|---|---|---|
| smoke + dev-data + cart-visual | 3 | 3/3 |
| auth | 7 | 7/7 |
| home (deeplink, nav, refresh, render, switch, cuisine-rail) | 6 | 6/6 |
| §56 width matrix (320/360/390/430dp × hero, popular, food) | 4 | 4/4 |
| home error-recovery (offline → retry → refresh legs) | 4 | 4/4 |
| search (8 bare + destroy 3 + hold 3, incl. setup) | 14 | 14/14 |
| ui (a11y, empty cart, empty search) | 3 | 3/3 |
| cart (14 + no-address + oos-line ×2) | 17 | 17/17 |
| food (journey, quantity, back, duplicate-add, unavailable) | 5 | 5/5 |
| grocery (journey, quantity, persistence, multi-product, duplicate-add, stock-out, stock-cap, stock-change ×2) | 8 | 8/8 |
| payment (COD, orders, coupons ×2, UPI, track, cancel, restart, duplicate, upi-failed) | 10 | 10/10 |

- **Screenshots:** 52 PNGs under `e2e-artifacts/*/debug/*/screenshots/`
  (shelf order, hero, cart lines, OOS states, dark/light captures).
- **Current source order:** categories → Buy Again → Popular in your store
  → Under ₹300 (only when qualifying products exist) → first product rows
  → stores → promo hero. The StockBadge label is also covered (a clipped pill
  would read "In", not "In stock").
- **§56 Device Test Matrix:** `scripts/e2e-shot-matrix.sh` resizes the emulator
  to 320/360/390/430dp and runs `.maestro/home/home-shot.yaml` once per width,
  capturing 3 shots each — hero, a crop of `home-popular-rail`, food shelf —
  for **12 PNGs** in `e2e-artifacts/shots-matrix-<stamp>/`. Result: 12/12 on
  2026-10-03; no clipping observed at any width. `SHOT_WIDTHS="360"` re-runs a
  single width.
- **Hero paging note:** the carousel swipes in `home-nav` are full-width
  coordinate drags at three y bands (50/65/75%). `scrollUntilVisible` exits as
  soon as the card is fully on screen, so `centerElement` does not reliably
  center the hero — a single fixed y missed it (and `from:`-anchored element
  swipes only travel ~55% of a snap interval, so the card sprang back). Each
  band's wait is `optional: true` except the last, so a miss costs ~3s instead
  of aborting the flow.
