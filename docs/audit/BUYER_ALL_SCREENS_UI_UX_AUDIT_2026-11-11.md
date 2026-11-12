# Buyer App — Full-Screen UI/UX Audit

**Status:** Partial — current native and web buyer routes have been inventoried and source-reviewed. Fresh visual, browser, accessibility and device verification remain outstanding.  
**Audit date:** 2026-11-11  
**Reviewed revision:** `master` at `1c9a7e9674437972ef51d6897194b16196038b3f`  
**Surface scope:** `apps/buyer-mobile` (24 registered screens) and `apps/buyer-web` (9 route screens plus shared chrome).  
**Product boundary:** Food delivery and Grocery / Quick Commerce only.

> This is a source-led audit, not a claim that every screen passed visual QA. Source-backed findings are labelled as such; older device captures are historical evidence only. No current browser/device run or test command was executed for this audit.

## 1. Executive summary

Faltu has a substantial buyer surface with the core commerce journey represented on native and web: Home, Search, store/restaurant browsing, product detail, Cart, Checkout, order history, tracking, saved addresses and support. The native app has the richer discovery and post-order experience; the web app is a smaller commerce surface with shared Store Detail and simpler order/account journeys.

The architecture has useful foundations: Food and Grocery are distinct service modes; native theme and typography tokens are consumed by screens; location/serviceability distinguishes an out-of-range result from a failed check; search and checkout use server-backed data; checkout quotes expire and are revalidated; tracking has a stale-data warning/retry; and common loading/empty/error components are present.

**The next work should not be another cosmetic redesign. Fix the buyer-trust and fulfilment gaps first:**

1. **P1 — Delivery destination integrity:** selecting a fresh GPS location that is not already saved can make native Checkout fall back to the first saved address. The quote and order use that fallback pin.
2. **P1 — Security-state truthfulness:** Privacy & Security converts failed session/passkey/history requests into empty lists, so a failed request can look like “no sessions” or “no passkeys”.
3. **P1 — Bihar-first language coverage:** the native locale catalog supports English, Hindi and Bhojpuri, but localized text is concentrated in account/support surfaces. The principal commerce, payment and order-lifecycle screens remain English-first; Maithili and Urdu are not represented.
4. **P2 — Favourites completeness:** the mobile Favourites screen filters saved items against the single currently loaded catalog, which is store-scoped; favourites from other stores can disappear from the visible list.
5. **P2 — Address activation feedback:** native saved-address selection swallows failure from the server's “use this pin” operation and navigates back as if selection succeeded.
6. **P2 — Media and content polish:** Store Detail does not filter placeholder image URLs consistently with Product Detail and RestaurantCard; a seeded product description still contains API-documentation fixture text.
7. **P2 — Web trust/compliance polish:** the footer makes an unqualified “10-minute delivery” claim for both service modes and renders Terms/Privacy as non-interactive text.

Do not merge or ship based on the existence of source tests alone. The current master source has not been compiled or exercised on an emulator/browser in this session.

## Location-service implementation follow-up — 2026-11-12

The current buyer location service was traced through `LocationContext`, `AddressPickerScreen`, `resolveCheckoutLocation`, cart pin-book routes and `GET /config/serviceability`.

- Confirmed existing strengths: cached foreground GPS, permission-denial recovery, distinct unknown vs confirmed-unserviceable states, independent food/grocery hit classification, saved-pin CRUD, and checkout store-specific revalidation.
- Fixed selection failure UX: `AddressPickerScreen` now remains on the picker and displays the failure toast when server-side `useDeliveryPin` activation fails; it no longer implies success by navigating away.
- Location architecture guidance has been consolidated in `docs/SERVICEABILITY.md`, including Bihar locality data requirements, privacy boundaries, polygon coverage evolution, and a required QA matrix.
- **Draft/active destination separation:** new-address GPS capture now uses `requestLocation({ apply: false })`; it does not persist or switch the active delivery destination. The new saved pin is activated through `POST /cart/pins/:addressId/use` before the client LocationContext is updated. Activation failure leaves the address saved, displays an error and lets the buyer select it from the list; the form is cleared before activation so retrying cannot create a duplicate.
- **Stale async-state protection:** LocationContext uses a revision fence so a delayed boot-cache read or earlier GPS result cannot overwrite a newer saved/manual selection or clear action. Draft location telemetry no longer includes raw coordinates or address text.
- **Bihar address entry:** the form now captures house/village, village/tola/mohalla, landmark, block/town, district and optional six-digit PIN code. New address labels are stored through the existing label field (maximum 240 characters), translated in English, Hindi and Bhojpuri. The native buyer app also supports map-pan pin adjustment using the existing Maps SDK; Android requires the restricted Maps SDK key. This remains a single unstructured field; postal validation, normalized district/PIN lookup and address autocomplete are not implemented.
- **GeoHash freshness safety:** changes to store coordinates/radius or city radius mark the store-coverage index dirty. Missing/dirty/unreadable index state bypasses GeoHash narrowing and uses the full database scan; an admin rebuild returns the index to clean state only after successful completion.
- **Regression source added/updated:** draft GPS must not change active location; address selection and creation activation; Bihar label formatting and limit; locale key parity; stale-index fallback and dirty-marker behavior. These tests are authored, not yet executed.
- **Verification limitation:** this GitHub connector can read/write repository text, but it cannot run pnpm/Vitest/TypeScript/Android tests in the repository. Do not treat tests authored or source edits as passing builds. CI runner health has also previously prevented job steps from starting.

## 2. Swiggy buyer-app benchmark

### Publicly observable facts

- Swiggy's public Food Delivery description outlines discovery of restaurants, menu browsing, ordering, payment and delivery tracking. Its Instamart description outlines browsing grocery/household assortment, merchant fulfilment through dark stores and delivery by delivery partners. Source: [Swiggy — Our Businesses](https://www.swiggy.com/corporate/our-business/).
- In an interview published by Apple Developer on 2026-09-01, Swiggy's iOS team said it prioritized Home and Search as high-interaction journeys when transitioning Instamart and Dineout from hybrid experiences to native. The team cited slow page loads, hangs on large SKU lists, memory pressure and inconsistent animation as issues it wanted to address, and described unifying the Food, Instamart and Dineout experiences under a design system. Source: [Apple Developer — Swiggy's transition to native pays off](https://developer.apple.com/news/?id=o5spbekm).
- Apple's article includes example screens showing restaurant discovery, product detail and menu search. Public App Store marketing imagery also shows a prominent service switcher, search entry and rich Food/Grocery discovery rails. Marketing imagery is illustrative; it is not proof that every screen or interaction currently ships exactly as shown.

### Faltu adaptation

Adopt the *principles*, not the full Swiggy service catalogue or visual identity:

- Keep the top-level choice limited to **Food** and **Grocery**. Do not import Dineout, reservations, events, Genie, Minis or other unrelated verticals.
- Treat Home and Search as performance-critical. Keep the first interaction fast, results virtualized, image loading bounded, and old results non-actionable while a new query/mode is loading.
- Let Food discovery optimize for restaurants, cuisines, menus, availability and preparation; let Grocery optimize for product/brand/category, pack size, stock and quick repeat purchase.
- Keep cart, quote, payment and order state honest and server-backed. An attractive “10-minute” promise is not a replacement for address-specific serviceability and ETA.
- Use native interaction patterns where they improve low-end Android responsiveness. Do not add animation, high-resolution media, AI calls or promotional rails without measurable benefit.
- Reuse Faltu's own tokens and components. Do not copy Swiggy's branding, illustrations, proprietary copy or implementation.

## 3. Evidence and limits

### Evidence labels

| Label | Meaning |
| --- | --- |
| **Verified in source** | Directly supported by current code, route registration, API call or test source. |
| **Historical screenshot** | A captured screen from an earlier revision; useful to locate visual questions, not proof of current rendering. |
| **Inference / recommendation** | A design or product conclusion to validate with runtime evidence or analytics. |
| **Unknown / not verified** | Requires a current browser/emulator/device, a live service or an executed test. |

### Repository baseline

- The current rendered native buyer app is `apps/buyer-mobile`; `packages/buyer-app` is a headless domain package, not a rendered screen.
- The web buyer app is `apps/buyer-web`, mounted by `src/App.tsx`; its React UI shares a state bridge with `src/main.ts`.
- Native navigation registers 24 screens across Home, Search, Cart, Orders and Profile stacks.
- Web registers 9 route screens: Home, Cart, Checkout, Search, Store Detail, Order Tracking, Order History, Address Book and Login. Shared chrome includes NavBar, FloatingCartBar, Footer, ModalHost, ToastHost and ErrorBoundary.
- The design document `docs/UI_UX_SYSTEM.md` identifies itself as a design reference rather than a runtime contract. Native screens consume `@faltu/web-tokens/rn`; web consumes `@faltu/web-tokens/tokens.css`. The code and rendered consumers—not the design target document—decide whether an individual screen is consistent.
- `docs/buyer-app-visual-review.md` records prior Android/emulator visual work and screenshot assets, with its latest stated pass dated 2026-10-16. Those captures predate this audit's master revision and must be treated as historical until recaptured.

### Not verified in this session

- No pnpm test, TypeScript build, web build, browser automation, screenshot comparison, emulator journey or physical-device journey was run.
- No current screenshot set was generated for the reviewed master SHA.
- No performance profile, memory trace, TalkBack run, font-scale run or network-throttling run was collected.
- A test file or old screenshot is not a passing current screen.

## 4. All native buyer screens

| # | Screen | Current source-backed experience | Audit result / next check |
| --- | --- | --- | --- |
| 1 | **Home — Food and Grocery** | Location/serviceability bar, Food/Grocery switch, search entry, contextual chips, service-specific discovery shelves, live-order context and sticky cart. Food and Grocery use separate service configuration and discovery content. | Strong foundation. Re-capture the current first fold for both modes; confirm service switch remains visible without pushing the highest-value cuisine/category/product entry too far down. Verify the location label and ETA always describe the selected pin. Main copy is not localized. |
| 2 | **Discover / Search** | Cross-store search, category facets, server filters, typo correction, search history, buy-again, shopping-list and budget intent, voice input, AI suggestion after successful empty search, loading/retry/empty states and paginated results. | Richer than the web search. Bhojpuri currently selects the device Hindi recognizer locale (`hi-IN`); this is a fallback, not verified Bhojpuri recognition. Most visible search/voice error copy is English. Test mic denial, unsupported language, no speech, network failure, stale result, filter replacement and slow scroll on a low-end device. |
| 3 | **Category Grid** | Category browse/grid, counts, skeleton, offline retry, filtered-empty state and pull-to-refresh. | Core browsing states exist. Copy is English. Verify long category names, missing category images/counts, and a category with products but zero currently orderable products. |
| 4 | **Grocery Store Detail** | Store hero, location/rating/ETA/fee metadata, category rail, product list, stock/quick add, search and sticky cart. | Hero image is rendered whenever `store.imageUrl` exists; unlike Product Detail and RestaurantCard, this screen does not filter the generated placeholder URL first. Apply the same placeholder guard and test absent, placeholder, invalid and slow image responses. |
| 5 | **Restaurant Detail / Menu** | Restaurant header and serviceability, open/closed context, ETA/fee, menu search, veg filter, section/category navigation, dish cards and sticky cart. | Functional Food-specific structure. Verify closed restaurant behavior, unavailable dish/add-on, customization price changes, empty menu, and that “min order” is never confused with minutes. Copy is English-first. |
| 6 | **Product Detail** | Product image/gallery (only real image URLs), name/brand/pack, price/MRP/savings, unit price, variants, stock, serviceability, add-ons, related items and bottom add-to-cart action. | Good data-truth direction: the screen avoids inventing nutrition/allergen fields and drops placeholder image URLs. It renders `product.description` verbatim, however; the current seed contains “Seed product used in API.md examples”. Clean the demo/seed catalog before customer or partner demos. Verify variant/add-on changes against a new quote and stale-request ordering. |
| 7 | **Cart** | Cart hydration, cached display, product/menu metadata join, stock check, price-change notice, recommendations, promo preview, minimum order, delivery fee/free-delivery progress, cross-store conflict, reorder, clear and checkout. | Good transactional foundation. If the stock-check request fails, `stockAvailability` is set to an empty map; the screen must distinguish “stock not confirmed” from “no stock issue”. Final server quote remains authoritative, but the buyer should see that stock is pending verification. |
| 8 | **Checkout** | Selected pin, serviceability, address display, server quote, expiry/requote, bill summary, promo, delivery note, kitchen instructions, cutlery preference, rider tip, COD/UPI/card choice, biometric gate and final CTA. | **P1 destination-selection defect (F-01 below).** The bottom CTA also displays “Refresh total” while disabled when there is no valid quote; the separate quote-error action is available only when a quote error exists. Make the retry action/state unambiguous for the “quote not yet loaded” case. |
| 9 | **Address Picker** | GPS acquisition, saved pin list, address label/line, add/remove and selection; location is persisted to device context and serviceability is rechecked. | **P1 interaction with Checkout (F-01)** and **P2 activation feedback (F-05)**. “Use current location” updates local location and returns without adding a saved pin. Selecting a saved address swallows `useDeliveryPin` failure and navigates back regardless. |
| 10 | **Authentication** | Phone/OTP validation, resend/cooldown, secure auth continuation and checkout return path; developer login appears in the screen source. | Checkout continuation is present. Verify the developer/seed-buyer affordance is never exposed in production builds; test OTP expiry, resend throttling, back navigation and session restoration. Copy is localized through the account dictionary. |
| 11 | **Orders** | Order history, filters, refresh/pagination, expanded order details and actions such as tracking, cancellation, reorder, rating and rider tip. | Good action coverage. Visible copy/status labels remain English-first. Verify large histories, mixed Food/Grocery orders, cancelled/refunded/awaiting-payment states and action eligibility from server state. |
| 12 | **Order Detail** | Order status, line items, payment, delivery address, tracking, cancel/return, rating, tip and eligible add-items window. | Source contains loading/offline states and order actions. Verify every action against server eligibility and stale detail refresh; all labels remain English-first. |
| 13 | **Order Success** | Confirmation state, order ID, amount, ETA/“confirming” fallback, Track order and Continue shopping. | Small but usable completion screen. Verify payment-pending is clearly distinct from paid/confirmed; test deep-link/back behavior and repeat submission protection. Copy is English-first. |
| 14 | **Order Tracking** | Server timeline, status headline/progress, countdown/ETA, rider location/map when available, address, amount, map handoff, refresh and stale-update warning. | Strong source-level recovery direction: it retains last known state and supports retry. Validate a late order, no rider assignment, rider location permission/offline, terminal transitions, stale ETA and background/foreground on a real device. Copy is English-first. |
| 15 | **Profile / You** | Account identity, active order, shortcuts to orders/favourites/addresses/offers/returns, preferences, inbox, settings, Help and Privacy. | Good information architecture and localized account copy. Verify signed-out state, incomplete profile, missing contact fields and large text; keep all primary commerce/support entry points discoverable without an overloaded menu. |
| 16 | **Edit Profile** | Name/email edits, validation and verification notes, save/discard. | Localized and compact. Verify email verification transition, phone-change verification, duplicate email and server conflict states. |
| 17 | **Settings** | Appearance, language, notification preferences, delivery/location, privacy, support, account and logout. | Localized settings shell. Verify persisted appearance/locale before first paint and OS dark-mode change. |
| 18 | **Notifications Inbox** | Chronological order/promo/payment notifications, unread marker, order tracking/offers deep links, skeleton, empty, offline and pull-to-refresh. | Source has basic states. Copy is English-first; verify pagination or a bounded retention policy for large inboxes and a clear “opened/read” result. |
| 19 | **Notification Settings** | OS-level permission, Push/SMS/Email channel preferences, save/rollback and quiet-hour presets. | Useful separation of device permission and account channel preference. Copy is English-only; quiet hours are preset choices rather than arbitrary times. Verify denied permission, OS settings return, partial API failure and accessibility announcement of saved/reverted values. |
| 20 | **Offers** | Offer list, terms/code and apply-at-checkout entry, skeleton, empty and offline retry. | Copy is English-first. Verify expired, ineligible, minimum-order and service-mode-specific offers; show terms without relying solely on a promo code label. |
| 21 | **Favourites** | Saved products, add-all, product add/stepper, favorite toggle, refresh and empty/offline state. | **P2 cross-store visibility defect (F-04).** It filters server favourites against the one catalog currently held in CatalogContext, which is loaded for a selected store. A favourite from another store can be silently omitted. |
| 22 | **Returns** | Return reason, item-level selection, partial return request, note, pending request, cancel and request history. | Useful partial-return flow. Copy is English-only. Verify item-level eligibility, refund status/amount, expired return window, duplicate request and non-returnable restaurant orders. |
| 23 | **Help & Support** | Order-specific help/FAQs, support case create/history/reply, refresh and support actions. | Stronger than a static FAQ page and account copy is localized. Verify missing order context, slow support case thread, duplicate submission, attachment/photo complaint roadmap and SLA expectations. |
| 24 | **Privacy & Security** | Active sessions, passkeys, sign-in history, revoke session, delete credential and delete account. | **P1 security-state defect (F-02).** Failed reads can become false empty states. The screen must never claim “no active sessions” when the endpoint failed. |

## 5. All web buyer routes and shared UI

| Route / surface | Current source-backed experience | Audit result / next check |
| --- | --- | --- |
| **Home** `/` | City chooser, Food/Grocery mode, search autocomplete, greeting, reorder hero, category/feed rails, store list or product grid, empty/offline/sign-in state. | City is visible in the header, but it is not the same as a confirmed delivery pin. Make the distinction between city browsing and exact drop-off location explicit before a buyer relies on delivery availability/ETA. |
| **Search** `/search` | URL-driven query, budget/meal intent, typo correction, server filters, store and product results, loading/error/retry/empty state. | Useful web search foundation. It is less rich than native Search (no equivalent voice session, recent-search/discover rails or visible AI suggestion). This may be intentional platform scope; document the supported web journey rather than implying feature parity. |
| **Store Detail** `/store/:storeId` | One generic page handles store/restaurant detail with category chips, FilterBar, menu search, product cards and cart rail; shows rating, open/closed, ETA, fee and hours when supplied. | Validate Food vs Grocery terminology and card anatomy using real service-mode data. Current page uses a generic “Menu” heading even for the grocery assortment. Ensure image URL normalization and placeholder handling are consistent. |
| **Cart** `/cart` | Cart item list, quantity/remove/clear, stock warning/trim, totals and checkout. | Stock-trim sequencing was fixed in merged PR #178. Cart content is text-first compared with native image-rich rows; assess whether buyers can confidently identify similar SKUs without item imagery/pack-size. |
| **Checkout** `/checkout` | Address, Offer, Payment and Confirm steps; saved location selection, controlled promo input and order summary; server quote and payment path lives in the state bridge. | Core journey has guards. Keep the selected saved pin and quote payload aligned; test address refresh/removal, quote expiry, COD/prepaid failure, payment pending and browser back/refresh. |
| **Order History** `/orders` | Order list and entry to order tracking. | Simpler than native Orders; verify filtering/pagination and clear links to detail, returns and support for long histories. |
| **Order Tracking** `/orders/:orderId` | Timeline/ETA, order progress, map content when available and fallback when it is not. | Browser runtime and map permissions/network behavior not verified. Test stale data, unavailable rider position, retry and mobile web viewport. |
| **Address Book** `/addresses` | Browser GPS request, label/address line, saved pin list, selected/active state and retry handling. | Improvements from merged PR #178/#186 are present. Browser geolocation still needs HTTPS permission-denied, timeout and unavailable-device testing. |
| **Login** `/login` | Phone/OTP with intended return URL. | Verify query-string return path, browser refresh during OTP, expired OTP, resend and signed-in navigation. |
| **Shared NavBar** | City/SLA label, Food/Grocery toggle, search autocomplete, Orders/Account/Cart, sign-in/out and theme switch. | City label is not a saved address or a serviceability check. Add clear drop-off context or explicitly label the control as city selection. |
| **Shared Footer** | Faltu intro, Explore, Account and Legal content. | **P2 copy/link defect (F-08).** “Hyperlocal 10-minute delivery” is an unqualified promise across Food and Grocery; Terms and Privacy are rendered as non-interactive spans instead of links. |
| **Shared loading/error chrome** | Lazy route loading, ErrorBoundary, ModalHost, ToastHost, FloatingCartBar. | Route-level Suspense fallback is only plain “Loading…” text. Add an announced loading state and layout-stable skeleton where appropriate; test chunk-load failure and browser back/forward. |

## 6. Prioritized findings

### F-01 — P1: Current GPS can be replaced by the first saved address at Checkout

**Verified in source**

- In `AddressPickerScreen.tsx`, “Use current location” calls `requestLocation()` and returns to the previous screen when a fix is acquired. It does not create a saved address-book pin.
- In `CheckoutScreen.tsx`, the chosen pin is derived as a saved address matching `LocationContext.lat/lng`, falling back to `addresses[0]` when there is no match.
- `loadPins()` applies the same matching-then-first-address fallback for serviceability.
- `quoteOptions` and `pay()` derive coordinates from this `pin`; `doCheckout` receives the selected pin's latitude/longitude.

**Impact:** A buyer can explicitly choose live GPS, return to Checkout, and have the first saved address used for serviceability, quoted total and order destination instead. With no saved pins, Checkout has no `pin` and remains blocked even though a current fix exists. This is a fulfilment/destination integrity issue, not just a label defect.

**Required fix:** Introduce one explicit checkout delivery-location model: either a saved pin selected by ID or a current-location pin with its own coordinates/label. Never silently fall back from an unmatched live location to `addresses[0]`. The same resolved object must drive the visible address, serviceability request, quote request and order payload. Offer an explicit “Save this location” step when the chosen GPS fix needs persistence.

**Acceptance tests:** (1) current GPS with no saved pins, (2) current GPS with one unrelated saved pin, (3) current GPS matching a saved pin, (4) select saved pin A then GPS B, (5) serviceability failure after changing pin, (6) quote expiry after changing pin. Assert the exact same coordinates are shown, quoted and submitted.

### F-02 — P1: Privacy & Security turns failed reads into false empty states

**Verified in source**

`PrivacyScreen.tsx` uses `Promise.allSettled([listSessions(), listCredentials(), loginHistory()])`; each rejected request is mapped to an empty array. The `error` state is not set for these rejected reads. The UI therefore renders the same empty copy it would render for a successful response containing no sessions/passkeys/history.

**Impact:** A user can be told there are no active sessions or passkeys when the app simply failed to load security data. This can cause a buyer to make a security decision on false information.

**Required fix:** Keep independent loading/success/empty/error state for sessions, passkeys and sign-in history. Render “Could not load” with retry for failed sections; reserve “None found” for a successful empty response. Revoke/delete actions must also have a visible pending/success/failure result.

**Acceptance tests:** Fail each of the three reads independently and all together; ensure none displays the successful-empty copy. Retry each section and verify only the affected section changes state.

### F-03 — P1: Localized copy does not cover the core Bihar buyer journey

**Verified in source**

- `account.ts` defines `en`, `hi` and `bho`.
- Text localization via `useLocale().t()` is concentrated in Auth, Address Picker, Profile, Edit Profile, Settings, Help and Privacy. Search reads the selected locale to choose a speech locale, but most Search copy itself remains literal English.
- Home, Cart, Checkout, Product Detail, Store Detail, Restaurant Detail, Orders, Order Detail, Order Success, Order Tracking, Category Grid, Offers, Favourites, Returns, Notifications and Notification Settings do not consume the locale provider.

**Impact:** A buyer may select Hindi or Bhojpuri in Settings and still encounter English copy in the journey that determines product choice, price, payment, failure recovery and delivery status. Maithili and Urdu are not in the current locale list. The Search voice code maps Bhojpuri to `hi-IN`; that is a Hindi-recognizer fallback, not proof of Bhojpuri recognition.

**Required fix:** Move customer-facing copy from inline literals into complete per-screen dictionaries, prioritizing Home/Search, item/store details, Cart, Checkout, OTP and payment errors, Order Success/Tracking, Returns and Support. Decide explicitly whether Maithili/Urdu are launch commitments or later roadmap. Label voice-language support honestly; do not claim native Bhojpuri speech recognition until verified on target devices.

**Acceptance tests:** Complete Food and Grocery journeys in English, Hindi and Bhojpuri at 320–360dp width and 200% text scale; check validation/errors/empty states, item names, pluralization, numerals, currency and speech input. Test the Hindi fallback separately from Bhojpuri recognition.

### F-04 — P2: Mobile Favourites hides items outside the currently loaded store catalog

**Verified in source**

- `CatalogContext.loadProducts(sid, ...)` replaces the shared `products` array with the catalog of the selected store.
- `FavoritesScreen.tsx` loads all server favourites, then filters them to IDs that exist in that single `products` array before rendering.

**Impact:** A buyer who saved items from multiple stores can see only favourites present in the current store catalog. Other saved favourites silently disappear; if none match, the screen may look like the buyer has no favourites even though the server returned items.

**Required fix:** Resolve favourite details by their `storeId/productId` or use a server endpoint that returns the joined product/store data. Preserve unavailable/deleted items with an explicit unavailable row rather than silently dropping them. Keep Add All clear about items that cannot be added.

### F-05 — P2: Native saved-address activation failure is swallowed

**Verified in source**

In `AddressPickerScreen.tsx`, selecting a saved address calls `api.useDeliveryPin(a.id).catch(() => {})`, then updates local LocationContext and navigates back without waiting for the server result.

**Impact:** The UI can show the address as selected while the backend's primary-pin update failed. The current checkout has explicit coordinates, but future sessions/devices and other server-default consumers can disagree about the primary pin.

**Required fix:** Await `useDeliveryPin`; update local location and navigate back only after success. On failure, keep the previous confirmed selection, show a retryable message and leave the address list open. Use a busy state to prevent duplicate selections.

### F-06 — P2: Grocery Store Detail does not apply the shared placeholder-image guard

**Verified in source**

`ProductDetailScreen` filters generated placeholder URLs using `isPlaceholderImage`; `RestaurantCard` also checks placeholder media. `StoreDetailScreen` currently renders `store.imageUrl` whenever it is present and does not apply the same guard.

**Impact:** A generated placeholder can be treated as a real store hero image, producing a visually inconsistent/letterboxed header instead of the monogram/tinted fallback.

**Required fix:** Reuse the existing media helper in Store Detail; validate remote image errors and keep store title/metadata visible when the image fails.

### F-07 — P2: API-documentation seed copy can appear as customer product description

**Verified in source + historical screenshot**

- `packages/db/prisma/seed.ts` seeds the Amul Butter sample with description “Seed product used in API.md examples”.
- `ProductDetailScreen.tsx` renders `product.description` directly.
- The historical October buyer screenshot `docs/assets/buyer-mobile-shots/pdp-after.png` shows that description on the product detail screen.

**Impact:** Demo/seed catalog content looks like internal documentation rather than a real product description. This damages trust in demos and makes product detail appear unfinished.

**Required fix:** Replace the seed description with accurate user-facing copy or omit it. Keep fixture/test descriptions out of customer-facing sample catalogs. Do not fabricate nutrition, ingredient, allergy or health claims.

### F-08 — P2: Web footer overpromises delivery speed and contains inert legal labels

**Verified in source**

`Footer.tsx` states “Hyperlocal 10-minute delivery. Grocery & restaurants.” and renders “Terms of Service” and “Privacy Policy” as `span` elements, not links.

**Impact:** One static 10-minute statement is applied to both Food and Grocery even though delivery time varies by mode, store, location, operating hours and capacity. Legal labels look actionable but cannot be opened.

**Required fix:** Use accurate neutral copy unless the ten-minute promise is contractually supported for the buyer's location and service. Link the Terms and Privacy destinations to real approved pages; do not render inert legal labels.

### F-09 — P2: Web header's city selector is not an exact delivery address

**Verified in source**

`NavBar.tsx` labels a city selector “Change city” and displays a city name plus `slaMinutes`. The actual saved delivery address lives separately under Address Book/Checkout.

**Impact:** City context can be mistaken for a confirmed drop-off point or exact ETA, while city SLA is not necessarily the buyer's address-specific promise.

**Required fix:** Distinguish “Browsing city” from “Delivering to” and show the selected delivery pin/address where it is known. Only show a delivery ETA after the current location has been serviceability-checked.

## 7. Screen-level shared quality assessment

| Concern | Current evidence | Required standard |
| --- | --- | --- |
| Design tokens | Native ThemeProvider consumes `@faltu/web-tokens/rn`; web imports shared token CSS. Service-mode accents are additionally defined in ServiceContext. | One approved semantic token contract; document intentional platform adaptations; no screen-specific arbitrary palettes. |
| Typography / tap targets | Native `theme/type.ts` defines display/title/section/body/label/caption and `MIN_TAP_TARGET = 48`. | Verify dynamic font scale, truncation and text wrapping on all routes, including long Hindi/Bhojpuri copy. |
| Navigation | Native: 5 tabs with nested stacks; web: 9 routes and global NavBar. | Preserve checkout state/back path; use consistent labels and focus order; no dead-end or misleading navigation. |
| Loading / empty / error | Common skeleton/empty-state components exist and are used on many list screens. | Distinguish initial load, refresh failure, no results, filtered empty, permission denied, serviceability unknown, stale state, partial data and retry. Never turn API failure into a successful empty state. |
| Location / serviceability | LocationContext caches GPS, bounds GPS/geocoder waits, validates coordinate ranges and keeps service-check errors distinct from out-of-range results. | The same resolved pin must drive the header, saved address, serviceability, quote, order and tracking. No silent fallback. |
| Pricing / stock | Cart and checkout call server stock/quote endpoints; checkout quote has expiry/revalidation. | Client totals are previews only. Always show unknown/pending when verification fails; explain price/stock changes before charging. |
| Images | Product Detail and RestaurantCard use placeholder detection; Store Detail does not. | Consistent media guard, image load/error fallback, bounded prefetch, correct aspect ratios and no layout jumps. |
| Accessibility | Native components use many accessibility labels/roles and a 48dp target constant; web NavBar has skip link and semantic navigation. | Run TalkBack and browser keyboard/screen-reader tests. Audit every icon-only control, live status, disabled/busy state, selected state, contrast and text scaling. |
| Localization | English, Hindi and Bhojpuri dictionaries exist, but visible coverage is concentrated on account/support. | Translate all high-frequency buyer tasks; review human copy with native speakers; do not equate a locale code or Hindi ASR fallback with successful Bhojpuri support. |
| Performance | Search is debounced/paginated; product imagery is prefetched; list screens use FlatList/SectionList in native. | Profile low-end Android, slow network, large SKU lists, 200+ orders, image cache pressure, first input latency and memory. Capture frame drops and time-to-action. |
| Web responsiveness | Responsive CSS and mobile filter layout exist; App lazily loads route components. | Test 360px/768px/1280px, keyboard only, browser back/refresh, sticky cart/footer overlap, zoom and touch target sizes. |

## 8. Prioritized remediation sequence

### Phase 1 — release integrity (P1)
1. Replace the native checkout pin fallback with an explicit delivery-location model (F-01).
2. Give every Privacy data source independent error/retry/empty states (F-02).
3. Localize the complete core buyer path into Hindi and Bhojpuri; create an explicit decision for Maithili and Urdu coverage (F-03).

### Phase 2 — buyer trust and completeness (P2)
4. Resolve Favourites using all saved store/product pairs (F-04).
5. Await and surface native saved-pin activation failures (F-05).
6. Apply placeholder-image handling to Grocery Store Detail (F-06).
7. Clean the seed product description and sample catalog (F-07).
8. Correct web delivery-speed copy and make legal links functional (F-08).
9. Distinguish city selection from the delivery pin in web chrome (F-09).

### Phase 3 — verified polish
10. Capture fresh screenshots for every native screen and web route from the reviewed commit.
11. Run the test/build commands for buyer-mobile and buyer-web, then add the exact passing run/revision to this audit.
12. Complete the manual journey matrix below before marking the audit Implemented.

## 9. Required verification matrix

### Food journey
- Home → select Food → Search restaurant/dish → Restaurant Detail → search menu → item detail/customization → Cart → Checkout → payment → Success → Tracking.
- Test restaurant closed, menu empty, dish sold out, customization unavailable, cart from another restaurant, minimum order, quote/price changed, payment cancelled/failed/pending and late store acceptance.

### Grocery journey
- Home → select Grocery → Search product/brand → Category Grid → Store Detail → Product Detail/variant → Cart → Checkout → payment → Success → Tracking.
- Test large SKU list, no result, typo, Hindi/Bhojpuri voice, mic denied, zero stock, short stock, stale price, image placeholder, store closed and saved/fresh GPS addresses.

### Location and destination
- No saved addresses; one saved address; multiple saved addresses; saved address removed; permission denied; GPS timeout; GPS fix not serviceable; serviceability API offline; fresh GPS does not match any saved pin.
- Assert that the exact same lat/lng and label are visible and passed to quote/order. Assert that a current-location selection never silently becomes the first saved address.

### Account and post-order
- Signed out, expired session, OTP timeout/resend, guest cart continuation, profile incomplete, passkey absent, notification permission blocked, privacy endpoint failure, order history 200+ records, cancellation conflict, partial return, support case create/reply and account deletion.

### Device/browser/accessibility
- Low-end Android device, 2G/slow 3G, offline/reconnect, app background/foreground, 200% font scale, TalkBack, keyboard/IME visible, 360dp width, rotation and safe-area insets.
- Web at 360px, 768px and 1280px, keyboard-only, screen reader, browser back/forward, refresh on Checkout/Tracking and geolocation permission grant/deny/timeout.

### Suggested commands

Run from the repo root after the CI runner issue is resolved:

```bash
pnpm --filter @faltu/buyer-mobile build
pnpm --filter @faltu/buyer-mobile test
pnpm --filter @faltu/buyer-mobile test:tsx
pnpm --filter @faltu/buyer-web build
pnpm --filter @faltu/buyer-web test
```

## 10. Final audit decision

**Do not call the buyer UI fully audited/production-ready yet.** The screen inventory and source-level pass are complete for the registered native and web buyer routes. P1 destination selection, Privacy data truthfulness and Bihar-first localization should be fixed before a release candidate. Fresh screenshots, buyer app builds/tests, device/browser verification and the manual matrix remain required before the status can be upgraded from **Partial**.


## Baseline refresh — 2026-11-12

This audit was originally authored against the 2026-11-11 source snapshot. It has been re-carried into the current `master`-based buyer remediation integration commit (`85bce4bf2925173e914e00f03e37752c13ea7af8` ancestry). Findings that depend on later checkout, food-availability, menu-refresh or screen-copy changes must be rechecked against the integrated branch before being treated as current. This document remains a source-level inventory; it does not claim a device/browser visual pass or executed test results.

