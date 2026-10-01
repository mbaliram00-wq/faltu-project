# Buyer Mobile — Grocery Home

**Status:** Implemented
**Last updated:** 2026-10-01
**Scope:** `apps/buyer-mobile` only. Grocery is not a route — it is the grocery
branch of `HomeScreen` (`serviceMode === 'grocery'` from `ServiceContext`).
Backend data unchanged: catalog facets + `/feed/home` city-level delivery.

---

## Information architecture (grocery mode, top → bottom)

1. `LocationBar` (`home-location-bar`) — picked address → AddressPicker.
2. `ServiceSwitcher` — Food/Grocery pills (`home-service-grocery`); compact
   twin (`home-compact-switch`) after 120dp of scroll.
3. Search entry (`home-search-entry`) — "Search products, brands & essentials…".
4. Delivery context (`home-delivery-context`) — `Delivering in <city> · <n> min`.
   City-level (same source as food); shows for **both** modes (D1: grocery used
   to promise nothing).
5. Categories — `Shop by category` + `CategoryRail` (static facet list,
   alphabetical from `searchCatalog`), tap filters in place, tap-again clears.
6. Buy Again — `config.homeSections.primary` rail, `N from your orders`:
   order history ∩ live catalog, **out-of-stock excluded** (P2: an OOS line
   409s on add). No reorderable lines + prior orders → plain
   `Buy again from your history` row.
7. Hero (`home-hero-promo-*`) — static honest slides (grocery/offer), rendered
   **below the shelves it used to bury** (D2), so the first viewport answers
   "what can I buy". No `listPromos` fetch (deliberate).
8. `Under ₹300` — only when `valueShelf()` narrows ≥3 (seed is uniformly
   sub-₹300, so it usually does not render).
9. Products — `N items` + first 10 `ProductCard`, `See all` → Search.
10. Sticky cart bar + floating tab dock.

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
| ETA / city | `LocationContext` delivery | City-level, mode-agnostic (D1). |
| Buy Again | `GET /orders` ∩ catalog | Newest-first, deduped, OOS filtered (P2). |
| Hero slides | static in `HomeScreen` | No promo API call. |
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

- **ETA is city-level**, not a per-store or per-address promise (no hours API).
- **Hero is static** — no promo/feed-banners backend (`/feed/home.banners` is a
  stub); honest copy beats a wire we don't own yet.
- **No popularity ranking** — `Products` is catalog order; ranking needs a
  ranking signal that does not exist.
- **Single empty/error state** — per-section failure fan-out not built.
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
| Hero slides | static copy in `HomeScreen` (`heroSlides`) | No promo API called → no fabricated %off, countdowns, or scarcity; store slide uses real store name + cuisine + ETA; coupon slide points at a real endpoint (FREEDEL verified) | `home-nav` scrolls to `home-hero-promo-*`; payment `coupon` E2E |
| `Under ₹300` shelf | `valueShelf(products)` over real prices | Renders only when ≥3 real products qualify — no seeded "deals" | `HomeScreen.tsx:411` (`under300.length >= 3`) |
| Empty catalog state | `HomeContext.loadFailed` + loaded-but-empty | D4: says "No products here yet" — never claims a search that never happened; retryable failure uses `offline`, not `catalog` | `EmptyStateView` `catalog` kind; unit + `home-refresh` E2E |
| Loading state | `GROCERY_SKELETON_BLOCKS` | Shimmer blocks only — no fake product names/prices during load | P1; `home-render` waits out the skeleton before asserting |
| ETA anywhere | city-level delivery config | Never per-store, never "arrives in 9 min" precision | deliberate ceiling (above) |

## Verification (evidence)

- **Unit:** `src/utils/groceryHome.test.ts` (buy-again OOS filter) and
  `src/state/HomeContext.test.tsx` (auth gate + address → catalog reload) —
  part of the 1667-test suite.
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
| home error-recovery (offline → retry → refresh legs) | 4 | 4/4 |
| search (8 bare + destroy 3 + hold 3, incl. setup) | 14 | 14/14 |
| ui (a11y, empty cart, empty search) | 3 | 3/3 |
| cart (14 + no-address + oos-line ×2) | 17 | 17/17 |
| food (journey, quantity, back, duplicate-add, unavailable) | 5 | 5/5 |
| grocery (journey, quantity, persistence, multi-product, duplicate-add, stock-out, stock-cap, stock-change ×2) | 8 | 8/8 |
| payment (COD, orders, coupons ×2, UPI, track, cancel, restart, duplicate, upi-failed) | 10 | 10/10 |

- **Screenshots:** 52 PNGs under `e2e-artifacts/*/debug/*/screenshots/`
  (shelf order, hero, cart lines, OOS states, dark/light captures).
- **`home-render` specifically asserts the D2 shelf order:** categories →
  Buy Again (`from your orders`) → hero (scrolled to) → Products.
