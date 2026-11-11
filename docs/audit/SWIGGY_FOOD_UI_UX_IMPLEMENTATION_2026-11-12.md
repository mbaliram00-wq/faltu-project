# Faltu Food Buyer UI/UX — Swiggy-Informed Implementation

**Date:** 2026-11-12 (execution update)  
**Branch:** `feat/swiggy-inspired-food-ux-2026-11-12`  
**Scope:** Buyer-facing restaurant food delivery. Grocery remains a separate service mode and is not redesigned by this work.  
**Evidence rule:** Public Swiggy screens and product documentation inform interaction patterns only. No private Swiggy source, APIs, credentials, internal ranking logic or design tokens are used.

## 1. Product decision

Build a polished, high-trust food ordering journey using Faltu's existing Expo/React Native architecture and semantic theme tokens. Do not rebuild the buyer app or copy Swiggy branding/pixels.

The food journey must make these steps predictable:

`Location → Food mode → Discover → Search → Restaurant → Menu → Customize → Cart → Address → Quote → Pay → Track → Resolve / Rate / Reorder`

**Keep:** Food/Grocery switcher, shared account/cart/order infrastructure, server-backed pricing and stock, cross-store cart confirmation, existing menu and tracking routes.

**Do not add:** dine-in, table booking, events, rides, social feeds, fake scarcity, invented popularity, unverified ETA/rating/discount claims, or AI surfaces without a measurable user benefit.

## 2. Swiggy evidence and adaptation

| Evidence | What it supports | Faltu adaptation |
|---|---|---|
| Swiggy public food-delivery flow describes restaurant discovery, menu browsing, billing/payment and live order tracking | A connected end-to-end journey, not isolated screens | Make every transition and recovery state coherent |
| Public Swiggy ordering guide describes dish selection/customization, address selection, payment, order stages and rider GPS after pickup | Clear buyer-facing steps and status communication | Keep menu customization, address, payment and tracking visible and understandable |
| Swiggy public cancellation/refund policy describes eligibility and refund outcomes | Cancellation and refund consequences must be explicit | Show eligibility before cancellation and the actual refund state after it |
| Swiggy's published design-system engineering article describes reusable tokens/components across platforms | Consistency is a delivery capability | Reuse Faltu semantic tokens and components; do not introduce a second palette |
| Swiggy's September 2026 Apple engineering interview emphasizes home/search performance and incremental native improvements | High-frequency screens and older-device performance deserve priority | Improve Home, Search, Menu and Cart before decorative work |

Public references:
- https://www.swiggy.com/corporate/our-business/
- https://blog.swiggy.com/food/a-beginners-guide-to-ordering-food-online/
- https://www.swiggy.com/refund-policy
- https://medium.com/swiggy-bytes/swiggy-design-language-system-1ef9cca11186
- https://developer.apple.com/news/?id=o5spbekm

These references do **not** establish Swiggy's private algorithms, current exact layout, backend state machine, ranking or fee calculations. Treat third-party screenshots as dated visual evidence, not as a current design specification.

## 3. Faltu screen inventory and implementation map

The native buyer app already registers the core screens below. Improve existing screens in place; do not create parallel replacements.

| Journey | Native implementation | UX contract |
|---|---|---|
| Authentication | `AuthScreen.tsx` | Phone/OTP, resend/expiry, busy state, network retry, guest continuation and safe return to intended checkout |
| Delivery context | `LocationBar.tsx`, `AddressPickerScreen.tsx` | Selected address identity, permission-denied/timeout handling, serviceability unknown vs unavailable, saved-address selection |
| Food home | `HomeScreen.tsx` | Address and delivery context first, Food mode before search, cuisine discovery, relevant restaurants, live order entry, bounded promotion density |
| Search | `SearchScreen.tsx` | Restaurant/dish query, recent/trending terms, filters, voice transcript confirmation, latest-query-wins, distinct loading/empty/error/offline states |
| Restaurant listing cards | `RestaurantCard.tsx` | Real rating/ETA/fee, tri-state open/closed/unknown, no optimistic-open default, closed state distinguished accessibly |
| Restaurant detail | `RestaurantDetailScreen.tsx` | Restaurant identity, verified rating/ETA/fee/open state, menu search, dietary filter, synchronized sticky category navigation |
| Dish detail/customization | `ProductDetailScreen.tsx` + `ProductCard.tsx` | Food-aware serving/dish metadata, active per-dish optional extras, price recomputation, dietary marker, unavailable state, cart-conflict protection |
| Cart | `CartScreen.tsx` | Store identity, editable quantities, item availability/price changes, coupon preview, clear/reorder confirmation, truthful bill |
| Checkout | `CheckoutScreen.tsx` | Verified address/serviceability, server quote and expiry, item/fee/discount/tip breakdown, cooking/delivery notes, payment state and duplicate-submit lock; retryable address/serviceability-read failure distinct from empty-address and out-of-range states |
| Order confirmation | `OrderSuccessScreen.tsx` | Confirmed order identity and next step; never imply success from an ambiguous payment response |
| Live tracking | `OrderTrackingScreen.tsx` | Server timeline, ETA basis/range, rider assignment/location freshness, stale/retry state, cancellation eligibility and help entry |
| Order history | `OrdersScreen.tsx` | Active/completed/cancelled history, status, order summary, reorder and eligible actions |
| Order detail | `OrderDetailScreen.tsx` | Items, payment, timeline, cancellation/return/rating/tip outcomes |
| Offers | `OffersScreen.tsx` | Real eligibility/conditions and checkout application; no fabricated savings |
| Favorites | `FavoritesScreen.tsx` | Saved restaurants/products, unavailable state and remove/re-add actions |
| Notifications | `NotificationsScreen.tsx`, `NotificationSettingsScreen.tsx` | Read/unread, deep-link to correct order, permission-denied and empty states |
| Profile | `ProfileScreen.tsx`, `EditProfileScreen.tsx` | Identity, addresses, orders, settings, logout and account privacy |
| Support and returns | `HelpScreen.tsx`, `ReturnsScreen.tsx` | Order-linked issue, evidence where supported, case status/timeline, refund outcome and escalation |

Navigation source: `apps/buyer-mobile/src/nav/stacks.tsx`.

### Web buyer surface

The web router currently exposes Home, Search, Store detail, Cart, Checkout, Order history, Order tracking, Address book and Login. It does not expose every native account surface (for example Favorites, Offers, Notifications and the full Profile/Settings journey). Do not claim full native/web parity until those routes and workflows are deliberately scoped and implemented.

## 4. Visual and interaction rules

### Food visual hierarchy
1. Delivery destination and delivery availability.
2. Food/Grocery context switcher.
3. Search and voice entry.
4. Cuisine/category discovery and relevant restaurant list.
5. Restaurant identity, real rating count, delivery estimate and fees.
6. Menu sections with a sticky category rail.
7. Item customization and a persistent cart entry point.
8. Clear bill and payment confirmation.
9. Order status and help.

Use Faltu's existing semantic color, spacing, radius, typography and elevation tokens from `docs/UI_UX_SYSTEM.md` and `@faltu/web-tokens/rn`. No raw palette or legacy orange/blue theme should be introduced.

### Restaurant and menu
- Open, closed and unknown availability are separate states. Unknown must never render as “Open now” in the restaurant listing or detail view.
- Closed restaurants remain readable, but add controls are disabled.
- Rating and count are displayed only when supplied by the backend.
- ETA and delivery fee are shown only when the source and scope are known; city-level estimates must not masquerade as restaurant-specific promises.
- Menu search, category rail and Veg filter must remain synchronized.
- Item add-ons must follow the backend's active modifier data; total price must update before add.
- Never label items Bestseller/Popular without an explicit backend signal.

### Cart and checkout
- Keep all money in integer paisa internally.
- Server quote is authoritative for final payable amount, discounts, delivery fee, taxes, tip, stock and expiry.
- Show the exact delta and require buyer confirmation if quote values change.
- Cross-store/service cart replacement must require explicit confirmation and show what is replaced.
- Payment retry must be idempotent and distinguish failed from unknown/pending.
- COD restrictions and fees are shown only when returned by backend rules.

### Tracking and recovery
- Timeline state and timestamps come from the order service.
- Distinguish SLA estimate from rider-position ETA.
- Stale location must not look live; missing GPS must not hide the order timeline.
- Terminal orders must not show an active rider marker.
- Cancellation, refund and support actions must be gated by actual eligibility and server outcomes.

## 5. Responsive, accessible and resilient states

Every core screen must be checked for:
- First-load skeleton and refresh feedback.
- True empty state vs failed request.
- Offline and slow-network state with retry.
- Stale data warning where the last confirmed value is retained.
- Permission denied, blocked and timeout states for location/microphone/notifications.
- Disabled, selected, expanded, busy and error semantics for assistive technology.
- 44–48dp interactive targets, readable font scaling, contrast and TalkBack order.
- Safe-area-aware sticky controls and keyboard behavior.
- Small 360dp Android viewport and low-memory/low-end device behavior.
- Reduced motion and no expensive continuous blur/parallax.

## 6. First implementation pass

### Completed in this branch
- Added a tri-state restaurant availability resolver: the active `LocationContext.delivery` value takes precedence over the store snapshot; missing values remain `unknown`. This is the current nearest serviceability hit/city delivery context, not a per-restaurant real-time hours feed.
- Updated Restaurant Detail so it no longer labels missing availability data as “Open now”. Unknown availability uses a neutral status treatment; only confirmed closed blocks menu ADD.
- Updated Home `RestaurantCard` so missing `openNow` is labelled “Availability unconfirmed”; closed cards are visibly marked but remain navigable to the menu; only confirmed closed stores disable menu ADD.
- Made Product Detail food-aware using the loaded store's cuisine: restaurant dishes display backend-supplied serving, spice and meat metadata when present; food variants say “Serving size”; grocery PDPs keep “Pack size”.
- Scoped per-dish add-on fetching to confirmed food stores, avoiding an unnecessary request on every grocery PDP. Selected optional add-ons continue to update the visible total.
- Added tests for resolver precedence, RestaurantCard unknown-state rendering, food Product Detail contract and Checkout address-verification recovery.
- Hardened Checkout address verification: a failed address-book/serviceability read now stays `unknown` (payment remains blocked), displays a retryable error instead of falsely claiming “no pin” or “out of range”, and shows verification progress.
- Refreshed the Food Home and Restaurant Details documentation to match the changed UI and the actual API contract.

### Next ordered work
1. **P0 — Transaction trust:** verify quote/price/stock changes, payment pending/unknown, idempotency and app-restart recovery on real buyer flows.
2. **P1 — Food discovery:** audit first viewport, restaurant card density, cuisine/search transitions and menu navigation on 360dp and larger devices.
3. **P1 — Menu customization:** the current buyer API supports a flat list of active per-dish optional add-ons only; it does not support required groups or min/max selections. Verify optional add-on pricing end-to-end. Treat grouped/required modifier controls as a backend/API project, not a client-only UI task.
4. **P1 — Tracking/support:** verify stale GPS, timeline refresh, cancellation eligibility, issue creation, evidence upload and refund state end-to-end.
5. **P2 — Localization:** review all buyer-visible food, checkout, tracking and support strings in Hindi and Bhojpuri. Hindi speech recognition is a fallback, not proof of native Bhojpuri recognition.
6. **P2 — Visual polish:** align typography, spacing, image aspect ratios, skeletons, sheet motion and touch targets with existing tokens.
7. **P2 — Web parity:** audit the actual web pages and add only the missing account/support routes that are in product scope.

## 7. Acceptance criteria

- No screen claims a rating, availability, discount, ETA, stock or refund state that the backend has not confirmed.
- Buyer can complete guest browse → restaurant → menu → customization → cart → auth continuation → address → quote → payment → tracking.
- Buyer can recover from no serviceability, restaurant closed, unavailable dish, stock/price change, expired quote, payment failure/unknown, stale rider GPS and network loss.
- Cart replacement never silently destroys another restaurant's items.
- All money shown before payment matches the current server quote.
- Search never displays results from a previous query after a newer query is submitted.
- TalkBack, font scale, reduced motion and 360dp layout are checked on a physical Android device.
- Native and web status are reported separately; source-level checks are not presented as device verification.

## 8. Verification commands

Run from repository root:

```bash
pnpm --filter @faltu/buyer-mobile test
pnpm --filter @faltu/buyer-mobile test:tsx
pnpm --filter @faltu/buyer-mobile build
pnpm --filter @faltu/buyer-web test
pnpm --filter @faltu/buyer-web build
pnpm check:hook-order
pnpm check:app-coverage
```


### Current CI blocker

The earlier head commit `ece7770534170d0b772e072a4e8500fff7664117` had failed CI runs in Mobile CI and CI. The GitHub Jobs API reported no steps, and job-log retrieval returned 404. Repository issue [#54](https://github.com/mbaliram00-wq/faltu-project/issues/54) documents the repeated pre-runner-allocation failure; it does not establish a source/test failure. Do not treat the earlier red runs as evidence that the changed tests executed. Recheck Actions/hosted-runner availability and require a green current-head run before merge.

Then execute the existing buyer Maestro suite on a physical Android device. Record device, OS, app build SHA, network conditions, failed flow and screenshot. GitHub connector operations cannot run the local build, emulator or physical-device suite; those checks remain pending until run in the project environment.
