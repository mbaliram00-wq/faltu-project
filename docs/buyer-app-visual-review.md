# Buyer Mobile — Visual Review

**Last Updated:** 2026-11-12
**Status:** Implemented — screen-by-screen visual/UX pass over `apps/buyer-mobile`, with screenshots. Passes 3–6 device-verified on a moto g85 5G (2026-10-16: pattern ports incl. tracking countdown + sticky cart progress; home promise + live strip + tile quick-add; checkout tip presets + remembered pay method; support promoted in the You tab). Zomato profile review recorded 2026-10-16 (evidence only).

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

## Pass 3 (2026-10-15, device-verified 2026-10-16) — Zomato/Blinkit pattern mirror

Patterns ported from the studied reference surfaces (evidence: [Q-COMMERCE-UI-UX-TRENDS-2025-2026.md](./Q-COMMERCE-UI-UX-TRENDS-2025-2026.md), Zomato V17/Sushi and Blinkit teardown sources). Verified live on a moto g85 5G (pass 2 was the Pixel-class emulator): `pass3-tracking-countdown.png` (preparing, ticks 14:52→14:46), `pass3-tracking-out-for-delivery.png` (4:56 + "Arriving in ~5 min"), `pass3-restaurant-menu-card.png`, `pass3-sticky-cart-progress.png` (₹45 of ₹199 → "₹154 more for free delivery"), `pass3-home-food-state.png` (For you rails context).

| # | Surface | Pattern (source) | Change |
| --- | --- | --- | --- |
| 1 | Order tracking | Blinkit live countdown ("arrives in 9:47") | Hero ticks `m:ss` from the server's own `etaMinutes`; anchored once per (status, eta) so 20 s polls never snap the clock back up (`utils/etaCountdown.ts`, `OrderTrackingScreen.tsx`) |
| 2 | Order tracking | Zomato honest delay language | Countdown expiry flips the headline to **Running late** instead of parroting a stale "5–6 min" window |
| 3 | Sticky cart bar | Blinkit/Zepto threshold nudge | Free-delivery nudge gains a progress fill toward the unlock (`StickyCartBar.tsx` `progress`; wired on Home) |
| 4 | Restaurant menu | Zomato V17 menu card | `ProductCard variant="menu"` — larger image, stepper rides the image's bottom edge, description line (`RestaurantDetailScreen.tsx`) |
| 5 | Sticky cart bar | Device-pass bug: guest→login left the city fee fetched as guest (401), so the nudge stayed blank until an app restart | `useCityDelivery` refetches on token change (`[slug, token]` deps) — verified by logging out/in mid-session |

Deferred — needs data that does not exist yet (would invent state): Bestseller / "Highly reordered" tags (catalog never populates `ordersCount`), dish-photo "What's on your mind" (no cuisine→photo mapping), "On Time" promise chip (no promised-at field on the timeline), buyer substitution consent (picker-initiated flow; no customer substitution-preference model — see `apps/picker-mobile/src/lib/substitution.ts`).

## Pass 4 (2026-10-16, device-verified 2026-10-16) — Blinkit promise, home clock, image quick-add

Same reference evidence (Blinkit grocery teardown: `docs/audit/world-class-ui-patterns.md`, [Q-COMMERCE-UI-UX-TRENDS-2025-2026.md](./Q-COMMERCE-UI-UX-TRENDS-2025-2026.md) §6). Verified live on the moto g85 5G: `pass4-home-promise-countdown.png` (`Home · ~10 min` under the address, delivery line `Delivering in Gurgaon · ₹29 delivery` with no duplicated minutes, strip ticking `Arriving in 9:58` → `4:47` over the session), `pass4-tile-quick-add.png` (quick-add rides the image on every tile), `pass4-home-running-late.png` (anchor expiry flips the strip — never `0:00`).

| # | Surface | Pattern (source) | Change |
| --- | --- | --- | --- |
| 1 | Home header | Blinkit keeps the delivery promise on the location bar, not in a chip below it | `LocationBar` subtitle carries the city SLA (`~N min` open, `Opens HH:MM` closed, retry line on a failed check) via `utils/locationPromise.ts`; the clock chip under the address is gone and the delivery line stays city + fee (`home-delivery-context`) so the two never repeat or disagree |
| 2 | Home live order | Blinkit shows the countdown on the home screen itself | Strip fetches one `getOrderTimeline` per (live order, status) and ticks `Arriving in m:ss` with the same anchored clock as tracking (`utils/liveOrderStrip.ts`); expiry → **Running late**; `PAYMENT_CONFIRMED` keeps "Confirmed · Waiting for store" (no arrival promise); no home poll — a refresh re-anchors |
| 3 | Product tiles | Blinkit quick-add rides the product photo | `ProductTile` quick-add overlays the image bottom-right (same responder trick as the menu card); the below-price stepper row is deleted |

Cut: 3-col category-grid restyle — `CategoryRail` is already a wrapped grid and the seed store exposes only 2 categories, so the restyle changes nothing on device and pushes Usuals down.

## Pass 5 (2026-10-16, device-verified 2026-10-16) — checkout tip presets, remembered pay method

Blinkit checkout evidence: preset tip chips over a custom amount, and the payment chip you used last is pre-tapped (all methods stay visible). Verified live on the moto g85 5G: `pass5-checkout-tip-chips.png` (₹0 · ₹10 · ₹20 · ₹30 with ₹0 selected while the tip is empty), `pass5-checkout-tip-selected.png` (tap ₹20 → chip highlights and the custom field reads 20; the placed order carried it — DB `totalPaisa` 20200 = 9500 items + 8700 surge delivery + 2000 tip), `pass5-checkout-cod-preselected.png` (re-entering checkout after a COD order preselects COD; UPI and CARD stay visible).

| # | Surface | Pattern (source) | Change |
| --- | --- | --- | --- |
| 1 | Checkout | Blinkit tip presets above a custom amount | `TIP_PRESETS` chips write the existing `tipRupees` field (₹0 clears); custom input kept for other amounts (`CheckoutScreen.tsx`) |
| 2 | Checkout | Blinkit remembers the last used pay method | A successful order writes the method to AsyncStorage (`faltu_last_pay_method`); mount preselects it unless the buyer already tapped a chip (same late-hydration guard as `ServiceContext`); COD is never hidden |

Note: the sticky "To pay" still excludes the tip (and any server surge) — pre-existing; the confirmation total is the truth. E2E: `payment/upi.yaml` now taps UPI explicitly because the default chip is no longer guaranteed.

## Pass 6 (2026-10-16, device-verified 2026-10-16) — support promoted in the You tab

Blinkit's own copy routes order issues through the in-app **Customer support** section, not a phone line ([blinkit.com/contact](https://blinkit.com/contact), [blinkit.com/faq](https://blinkit.com/faq)); ours sat as the last row of Support, below the fold. Verified live on the moto g85 5G: `pass6-profile-customer-support.png` (`Customer support` is the first Account row, directly under the live-order card).

| # | Surface | Pattern (source) | Change |
| --- | --- | --- | --- |
| 1 | You / Profile | Blinkit: issues go through the in-app support section | The existing `profile-help` row moves to the top of the Account group, relabeled `Customer support` (EN; HI/BHO keep `मदद`). Same `HelpScreen`, same testID, no new surface. `hub-routes.yaml` taps it right after the wallet route and asserts Report/Rate/Share at the list end (`"Log out"` anchor — support rows can no longer be centered at the scroll end) |

## Pass 7 (2026-11-12) — Profile data trust and recovery

Source review found two misleading failure states in the Profile hub:

| Surface | Before | Change |
| --- | --- | --- |
| Addresses | `listDeliveryPins()` failure was caught as an empty list, making a saved address book look genuinely empty | Address reads now have independent loading/error/loaded state. A failed read preserves the last confirmed pins, shows an explicit notice and provides Retry; the count shows unavailable until a successful read. |
| Orders | Failed `listOrders()` cleared the in-memory page and the Profile summary could display `0` | Orders now retain the last server-confirmed page when refresh fails. The Profile shows a retry notice and uses `—` when no confirmed count exists. A `+` suffix marks a paginated count when more pages may exist. |
| Profile automation | `hub-routes.yaml` still expected `profile-wallet`, although the current Profile screen and mounted ProfileStack expose no wallet row/route | Removed the stale wallet step. No wallet or membership link is added while the coins/tier backend endpoints are absent. |
| Share app | Static copy promised groceries and meals “in 10 minutes” without a serviceability/capacity condition | Replaced with localized area-based delivery copy; no universal ETA promise. |

Customer Support stays first in the Account group. Profile remains a short account hub: identity, order shortcut, order/favourite/address summaries, Customer Support, account actions, preferences and privacy. No duplicate profile header entry, wallet, referral, rewards or saved-payment rows were added without a live Faltu contract.

Regression coverage added:
- `OrdersContext.test.tsx`: a failed refresh preserves the last confirmed order page and settles loading.
- `ProfileScreen.layout.test.tsx`: address/order error recovery, paginated count handling, Customer Support order and absence of an unbacked wallet link.
- `account.test.ts`: existing locale key-set assertion also covers the new profile recovery/share copy.
- Maestro profile hub no longer taps the obsolete wallet row.

**Verification note:** source edits and test definitions are committed on `fix/profile-data-trust`; local pnpm/TypeScript/Maestro commands and physical-device checks have not been run through the GitHub connector in this session.

## Zomato profile review (2026-10-16) — evidence, no code change

Studied Zomato's account surface (food reference, same method as pass 3) for the food side of the You tab. Verdict: the tab already mirrors every element our stack supports — **no buyer-mobile change this pass**. The two real gaps are backend-blocked and already recorded under **Backend missings** below.

Evidence (captured 2026-10-16). No direct screenshot of the profile tab exists — it is login-gated:

| Source | What it shows | Tier |
| --- | --- | --- |
| Play listing real app frames (the 720×1280 slots, not the marketing posters) | Profile entry = **avatar button top-right of Home**, next to an offers icon; VEG toggle; Gold splash screen; payment-methods sheet | First-party asset |
| [Terms of Service](https://www.zomato.com/policies/terms-of-service) | "Go to Profile > Setting > Security > click on the 'Delete Account' button"; Gold support is in-app Gold chat / gold@zomato.com | First-party text |
| [Contact page](https://www.zomato.com/contact) | Support is "the 'Support' or 'Online ordering help' section in your app" — no web path | First-party text |
| zomato.com + [Wayback 2026-01](https://web.archive.org/web/2026/https://www.zomato.com/) | Web is a download-only landing page; the profile is an app-only surface | First-party |
| Reddit (r/CreditCardsIndia) + 2026-08 YouTube tutorial — two independent descriptions | Profile icon top-right → profile → **"Gold Member >"** entry; "tap on your profile section… select your orders to open your order history" | Secondary, cross-checked |
| NDTV (Oct 2025) | CEO feature: delete orders from order history | Secondary |
| Store listing copy | Veg mode, ratings/reviews, dining, gift cards, schedule/party orders | First-party copy |

Row-level layout rests on the secondary descriptions only — zomato.com fetches time out (Cloudflare) and the profile tab never appears in store frames; treat it as directional.

Mapped / cut:

| Zomato element | Our state | Call |
| --- | --- | --- |
| Avatar entry top-right of Home | You tab, always visible | Keep the tab — a header entry would duplicate it |
| Orders / order history on profile | Orders row (+ status value), live-order card, stats | Parity ✓ |
| Support is in-app only | `profile-help` "Customer support", first Account row (pass 6) | Parity ✓ |
| Profile > Settings > Security (delete account) | No API (`api-client`/monolith) | Defer — backend slice, not a UI mirror |
| Gold membership entry on profile | Subscriptions module **removed 2026-09** ([IMPLEMENTATION_STATUS.md](./IMPLEMENTATION_STATUS.md), Subscriptions row); `/subscriptions/me` and `/wallet/coins` 404 | Cut — it would show a dead program; if subscriptions is ever mounted this becomes a one-row mirror |
| Delete orders from history (CEO feature) | none | Defer — Orders-screen feature needing API/DB |
| Photo, reviews/collections, dining, gift cards, scheduled/party orders, veg mode | no data models (veg mode is a Home/search control, not profile) | Cut — mirroring would invent state |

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
| Checkout | `checkout.png` | ✅ | Item names resolved, delivery instructions, tip presets + custom field, remembered payment chip |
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
| Wallet (legacy screenshot only) | `wallet.png` | Historical | No current Profile entry or mounted Wallet route; do not surface a dead destination while the coins ledger is absent |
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
| Coins balance (`GET /subscriptions/coins` → 404) | `Route GET /wallet/coins not found` | No Wallet entry in the current Profile hub; legacy wallet screenshot is not evidence of a live route |
| Membership tier (`GET /subscriptions/me` → 404) | 404 | Wallet membership section unreachable |
| Default-pin fallback when GPS unavailable | `LocationContext` has no address-book access | "Set location" persists on GPS-less devices until the user taps |
| Cart price-hydration retry | `CartProvider` effect runs once per cart object; failure is sticky | Stuck `₹0` until a cart mutation (masked when network is healthy) |

## Reproducing

```bash
# device running, app installed, metro up
# physical device over USB: adb reverse tcp:3000 tcp:3000 && adb reverse tcp:8081 tcp:8081
/tmp/shot.sh <name>   # → docs/assets/buyer-mobile-shots/<name>.png (540 wide; height follows device aspect — 960 on the emulator, 1200 on the moto g85)
```
