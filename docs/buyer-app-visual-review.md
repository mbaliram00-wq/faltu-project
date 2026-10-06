# Buyer Mobile — Visual Review

**Last Updated:** 2026-10-06
**Status:** Implemented — screen-by-screen visual/UX pass over `apps/buyer-mobile`, with screenshots.

Device: Android emulator `faltu` (1080×1920 @ 420 dpi), app `app.faltu.buyer`, seeded demo data (178+ orders, Dosa Junction + Faltu Demo Store). Screenshots: [`docs/assets/buyer-mobile-shots/`](./assets/buyer-mobile-shots/) (540×960 WebP-safe PNGs).

## Pass 2 (2026-10-06) — production-grade, one-by-one from Home

Environment fix: emulator API calls broke after reboot (no `adb reverse`, `.env` pointed at `localhost`). Root fix: `apps/buyer-mobile/.env` → `http://10.0.2.2:3000` (emulator loopback to host; gitignored dev config). Side effect found: cart price-hydration that fails once never retries — masked while network is healthy; retry still open.

| # | Screen | Problem | Fix |
| --- | --- | --- | --- |
| 13 | Home (food) | Every cuisine chip used the same coffee glyph | Letter-avatar chips in service tint (`HomeScreen.tsx`) |
| 14 | `RestaurantCard` | Min-order rendered as `· ₹199 min` (reads as minutes) | `· Min order ₹199`; dropped the meta-row ETA that duplicated the image badge |
| 15 | `RestaurantCard` | Imageless stores showed a gray box + map pin | Monogram placeholder (initial on `accentPale`) |
| 16 | Home (grocery) | `Stores delivering to you` hidden with exactly 1 store | `> 1` → `>= 1` |
| 17 | Home | Live-order banner claimed `Arriving · Payment confirmed` pre-accept | `Confirmed · Waiting for store` for `PAYMENT_CONFIRMED` |
| 18 | Discover | No way to remove recent searches (typos stuck forever) | `SearchContext.clearRecents` + Clear button; idle list label `Discover` instead of `Search results, 0 items` |
| 19 | Profile | Inbox row hid 20 unread; Appearance/Language rows showed no current value | `20 unread` sub, `System` / `English` subs |
| 20 | Profile | Favourites/Addresses rows showed no count | `1 saved` sub; `Label +N` for multiple pins |

## Fixes shipped in this pass

| # | Screen | Problem | Fix |
| --- | --- | --- | --- |
| 1 | Search (all) | Placeholder clipped ("Search products…") | Shortened copy in `ServiceContext.tsx` (grocery `Search products & brands…`, food `Search dishes & cuisines…`) |
| 2 | Tab bar | Active tab chip looked like a blob over icons | Removed `accentSoft` chip fill from `TabBar.tsx` |
| 3 | Home categories | Selected chip used generic accent, not service tint | `CategoryRail.tsx` reads `useService().config.tint/tintSoft` |
| 4 | Cart / sticky bars | Thin server cart lines rendered `₹0` subtotals | `utils/cartPricing.ts` (`pricedSubtotalPaisa`) + `CartProvider` price-hydration effect |
| 5 | Home compact header | Floating search pill was transparent — section text bled through | Opaque pill (surface bg, hairline, shadow) in `HomeScreen.tsx` |
| 6 | Product tiles (grid) | Conditional pack/stock rows made row heights uneven across cards | `ProductTile.tsx` reserves `packSlot` (16px) + `stockSlot` (20px) |
| 7 | PDP | Weak "Related products" header, no path to the store | Header now `More from <store name>` + **View store** action (`ProductDetailScreen.tsx`, `getStore`) |
| 8 | Checkout | Item row showed raw product UUID (restaurant lines missing from grocery catalog) | Cart-store menu fetch merged into lines (same pattern as `CartScreen`) |
| 9 | Checkout | Address subtitle showed raw coordinates even when the pin had a street line | Splits `Label — line1`, line becomes subtitle; coords last resort |
| 10 | Order tracking | `PAYMENT_CONFIRMED` claimed "Store is preparing your order" | Headline now "Waiting for store to accept" until `STORE_ACCEPTED` |
| 11 | Privacy | Raw API error ("Route GET /auth/sessions not found") on a settings screen | Sessions load is best-effort; degrades to empty states |
| 12 | Restaurant header | `₹29.0 delivery`, `₹199.0` — stray decimals | Reused shared `formatPaisa` (`restaurantStatus.ts` local helper deleted) |

## Screen-by-screen

Verdicts: ✅ production-grade · ⚠️ acceptable with notes · ❌ needs work.

| Screen | Shot | Verdict | Notes |
| --- | --- | --- | --- |
| Home (grocery) | `02-home-grocery.png` | ✅ | Location row, service switch, categories, usuals, shelves; float pill fixed |
| Home (food) | `home-food.png` | ✅ | Cuisine rail, restaurant cards, hero carousel |
| Search (idle) | `search-idle.png` | ⚠️ | Recent chips + Buy-again rail good; a11y list label says "0 items" while showing recents (cosmetic, screen-reader only) |
| Search (results) | `01-search.png` | ✅ | Chips, clear ×, 2-col grid, aligned tiles |
| Categories index | `category-grid.png` | ✅ | Counts per category |
| Category grid (Dairy) | `category-grid-dairy.png` | ✅ | Sort/filter entry, aligned tiles |
| Store detail | `store-detail.png` | ✅ | Hero, coupons, shelf, sticky cart bar (`1 item ₹130`) |
| Restaurant detail | `restaurant-detail.png` | ✅ | Rating, fee labels fixed, menu search, sticky `View cart` |
| PDP | `03-pdp-before.png`, `pdp-after.png` | ✅ | Price/MRP/unit, pack chips, offers; same-store rail header + View store |
| Cart | `cart.png` | ✅ | Conflict dialog verified (Keep cart / Clear & add), bill, free-delivery nudge |
| Checkout | `checkout.png` | ✅ | Item names resolved, delivery instructions, UPI/CARD/COD |
| Orders list | `orders.png` | ✅ | Inline expand: Buy again / Details / Track / Cancel |
| Order detail | `order-detail-screen.png` | ✅ | Timeline, bill (item+delivery=total consistent), cancel |
| Order tracking | `order-tracking.png` | ✅ | Hero, progress rails, rider-free copy for pre-accept states |
| Order success | — | ⚠️ | Not captured (requires placing a live order; covered by `pnpm demo:e2e`) |
| You / Profile | `you-profile.png` | ✅ | Identity card, active-order shortcut, grouped menus |
| Edit profile | `edit-profile.png` | ✅ | Phone/email verification hints |
| Settings | `settings.png` | ✅ | Appearance (System/Light/Dark), language incl. हिन्दी/भोजपुरी |
| Notification settings | `notification-settings.png` | ✅ | Device permission banner, per-channel toggles, quiet hours |
| Notifications inbox | `notifications.png` | ✅ | Unread markers, status transitions |
| Offers | `offers.png` | ✅ | 4 coupons, apply-at-checkout copy (no double-apply) |
| Favorites | `favorites.png` | ✅ | Add-all rail |
| Wallet | `wallet.png` | ⚠️ | Honest "not live yet" placeholder (backend coins ledger absent) |
| Returns | `returns.png` | ✅ | Empty state routes to Orders |
| Help | `help.png` | ✅ | FAQ accordion + current-order shortcut |
| Privacy & security | `privacy.png` | ✅ | Sessions/passkeys/history empty states (error leak fixed) |
| Address picker | `address-picker.png` | ✅ | List, default/remove, add form with GPS requirement |

## Known gaps

- **OrderSuccess** screenshot skipped — needs a real order placement; lifecycle covered by `pnpm demo:e2e`.
- Cross-store cart conflict fires between restaurant and grocery carts by design (server wipes on cross-store add); dialog copy verified.

## Backend missings (app degrades honestly; needs server work)

Found during the Profile pass — the app already handles each as an empty state, but leading apps ship these:

| Missing | Evidence | App behavior today |
| --- | --- | --- |
| Account deletion (Play Store Data Safety requirement) | No `deleteAccount` route in `api-client` or monolith; `privacy.noDelete` string | "Account deletion is not available." |
| Coins balance (`GET /subscriptions/coins` → 404) | `Route GET /wallet/coins not found` | Wallet screen "isn't live yet"; profile row shows no balance |
| Membership tier (`GET /subscriptions/me` → 404) | 404 | Wallet membership section unreachable |
| App version footer on Profile/Settings | `expo-constants` not a dependency | No version shown (skipped: not worth a new dep for a footer) |
| Default-pin fallback when GPS unavailable | `LocationContext` has no address-book access | "Set location" persists on GPS-less devices until the user taps |
| Cart price-hydration retry | `CartProvider` effect runs once per cart object; failure is sticky | Stuck `₹0` until a cart mutation (masked when network is healthy) |

## Reproducing

```bash
# device running, app installed, metro up
/tmp/shot.sh <name>   # → docs/assets/buyer-mobile-shots/<name>.png (540×960)
```
