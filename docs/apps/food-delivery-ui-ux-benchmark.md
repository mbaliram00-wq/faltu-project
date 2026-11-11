# Food Delivery UI/UX Benchmark and Implementation Plan

**Status: Partial**

**Scope:** Faltu Buyer Mobile food-delivery experience only. Grocery remains a separate service mode. This document records the current source audit, public Swiggy observations, and the implementation sequence. It is not evidence that the proposed UI changes have shipped.

## Product boundary

- Build a high-quality restaurant-delivery experience for Bihar-first customers.
- Do not add dine-in, table booking, events, travel, or unrelated verticals.
- Preserve Faltu branding, current API contracts, order state machine, payment correctness, integer-paisa pricing, and existing app architecture.
- Do not copy Swiggy source code, assets, brand identity, or private implementation details.

## Evidence and confidence

### Publicly documented Swiggy facts

1. Swiggy's published food journey is address resolution → restaurant discovery → menu browsing → cart → coupon → order placement → order tracking. Its public recipe explicitly checks restaurant availability, menu stock, cart totals and order confirmation. Source: [Swiggy Builders Club — Order food end-to-end](https://mcp.swiggy.com/builders/docs/build/recipes/order-food/).
2. Swiggy's public food menu documentation describes category-based menu browsing, pagination, item variants and add-ons. Source: [Swiggy Builders Club — get_restaurant_menu](https://mcp.swiggy.com/builders/docs/reference/food/get_restaurant_menu/).
3. Swiggy's published food cart guidance treats the cart as restaurant-scoped. Source: [Swiggy Builders Club — Order food end-to-end](https://mcp.swiggy.com/builders/docs/build/recipes/order-food/).
4. Swiggy's iOS team publicly described a phased native rebuild focused first on high-interaction home and search experiences, and reported benefits in loading, scrolling, animation consistency and older-device responsiveness. Source: [Apple Developer, September 1, 2026](https://developer-rno.apple.com/news/?id=o5spbekm).

### Faltu repository facts verified on master

- Buyer mobile is an Expo / React Native app using React Native 0.88.1 and React 19.3.0.
- Food and Grocery are separate service modes in the buyer app.
- Existing food screens include Home, Search, Restaurant Detail, Product Detail, Cart, Checkout, Order Success, Order Tracking, Orders, Order Detail, Offers, Favorites, Help and Profile.
- Existing components include RestaurantCard, ProductCard, CartStepper, StickyCartBar, VegMark, BillSummary, TrackingTimelineView, RiderMap, SkeletonView, EmptyStateView and FiltersSheet.
- Existing Maestro coverage includes a restaurant → menu → add → cart journey and payment → order tracking journey.
- Buyer mobile README labels the app Partial: guest Home/Search/Cart; Orders/Profile require JWT.
- The current food home filters restaurant rows by rating, delivery speed and free delivery. Restaurant Detail has menu search, a veg-only filter, a sticky category rail, restaurant status and an About section.
- Cart, Checkout and Tracking already contain substantial reliability behavior. Their state handling must be preserved during visual work.

These facts are based on repository source and docs inspected on master at commit `e3a01349eedfe3f9c4726a8048fdd265ec808ff9`. A file or test existing in the repository does not prove that it passes on this branch.

## Screen-by-screen target

| Surface | Target experience | Important states and checks |
|---|---|---|
| App entry / location | Clear delivery address, location permission rationale, manual address selection and serviceability context | Permission denied, GPS unavailable, no saved address, outside coverage |
| Food home | Food-first discovery hierarchy, search, cuisine discovery, contextual collections, restaurant cards and honest delivery expectations | Loading skeleton, empty locality, closed restaurants, no filter matches, offline retry |
| Search landing | Recent searches, popular food intents, cuisine/dish/restaurant search and clear filters | Empty query, slow request, no results, stale results, keyboard and voice permission |
| Search results | Distinguish restaurant results from dish results; show price, veg/non-veg, rating and delivery context only when backed by data | Filter/sort persistence, pagination, race conditions, unavailable dishes |
| Restaurant detail | Strong restaurant identity, rating and rating count, open/closed status, ETA/fee, offer context, menu search, category navigation | Closed store, unknown status, unavailable menu, retry, long menu |
| Menu item / customization | Item imagery, description, variant/add-on selection, dietary cues and clear price changes | Required option not selected, incompatible add-ons, out of stock, quantity cap |
| Cart | Restaurant context, editable items, clear price breakdown, minimum order, availability and price-change notices | Restaurant conflict, item unavailable, stale quote, empty cart, network failure |
| Checkout | Address, order items, applied offer, delivery/cooking instructions, tip, payment method, final quote and explicit pay action | Address missing, serviceability loss, quote expiry, payment pending/failure, duplicate submit |
| Order confirmation | Clear placed/failed/pending state and next step | Unknown payment outcome must not create a duplicate order |
| Live tracking | Honest order progress, ETA basis, rider assignment/location when available, support and order details | Polling failure, stale status, rider not assigned, terminal order |
| Order history/detail | Reorder with confirmation, receipt/price details, status and support entry | Empty history, pagination, cancelled/refunded/delivered orders |
| Offers/favorites/help/profile | Discover valid offers, manage saved restaurants/dishes, resolve order issues and account actions | Expired/ineligible offer, no favorites, auth expiry, support unavailable |

## Initial audit findings

### P1 — Food discovery hierarchy needs a deliberate benchmark pass

- Food home currently reuses shared home chrome and has cuisine chips rendered as letter avatars. This is functional but does not yet provide the rich, image-led food discovery hierarchy expected from a leading food app.
- The current food branch exposes a cuisine rail and a Nearby list with sort/filter controls. Review ordering, first-screen density, image quality, offer hierarchy and whether the first viewport helps a user choose a meal quickly.
- The home hero is generated from available restaurant/promo data. Ensure it does not displace high-intent restaurant discovery or repeat the same content later in the feed.

### P1 — Menu ordering must make customization explicit

- Restaurant Detail currently exposes a menu search, veg filter, category rail and ProductCard-based add controls.
- Verify the actual Product Detail route and catalog/API capabilities before adding variant/add-on UI. Do not invent options or imply that a dish is customizable when the API does not provide customization data.
- Preserve the current fast-add path for items that truly need no customization.

### P1 — Checkout must remain a correctness surface, not just a visual screen

- Preserve integer-paisa pricing and server-quoted totals.
- Keep delivery and kitchen instructions distinct.
- Preserve idempotency / unknown-payment recovery, quote expiry, address/serviceability gates, payment failure recovery and explicit user confirmation.
- Never display a fabricated discount, delivery ETA, rider status or free-delivery promise.

### P2 — Consistency and accessibility across the flow

- Reconcile card radii, image ratios, section spacing, typography, button heights, icon weight and sticky action bars across Home, Restaurant, Cart, Checkout and Tracking.
- Keep minimum tap targets, readable Devanagari line height, screen-reader labels, focus/keyboard behavior and dark-mode contrast.
- Use the existing theme tokens and shared components; avoid another parallel design system.

### P2 — Performance on low-end Android

- Prioritize Home and Search interaction latency, image sizing/caching, list virtualization, stable keys, memoization and avoiding unnecessary rerenders.
- Keep large lists virtualized; avoid nested non-virtualized scroll containers for long result sets.
- Use native platform capabilities only where they improve measured performance or accessibility. Do not add heavy animation or media dependencies without evidence.

## Implementation sequence

1. **Baseline and contract review:** inspect HomeContext, SearchContext, navigation, product/menu types, API client, cart/checkout state, order state machine, theme tokens and existing tests.
2. **Food Home + Search:** improve food-specific discovery hierarchy and result cards using only real API fields; preserve grocery mode unchanged.
3. **Restaurant + Menu:** improve restaurant identity, menu navigation, item cards and customization only where supported by current contracts.
4. **Cart + Checkout:** improve information hierarchy and sticky actions without changing pricing/payment semantics.
5. **Confirmation + Tracking + History:** improve progress clarity, rider/support visibility, terminal states and reorder flow.
6. **Visual/accessibility verification:** light/dark, small and large Android screens, font scaling, TalkBack labels, keyboard, offline, loading, empty, error, closed and out-of-stock states.
7. **Automated/device verification:** buyer-mobile TypeScript build, relevant Vitest suites, Maestro food journey, cart, checkout/payment and tracking flows; record exact commands and results.

## Acceptance criteria

- Food and Grocery modes remain isolated and existing grocery journeys do not regress.
- Every visible claim (rating, ETA, fee, offer, stock, customization and status) is grounded in current data.
- Restaurant changes cannot silently merge incompatible carts.
- Menu item customizations preserve exact server-provided identifiers and constraints.
- Checkout displays the authoritative quote and cannot submit when blocked or expired.
- Unknown payment outcomes are reconciled before any retry that could duplicate an order.
- Tracking never fabricates rider assignment or location and never shows a live rider card for terminal orders.
- Every screen has loading, empty, error, offline/retry and unavailable states where applicable.
- UI meets accessibility and low-end Android performance checks.
- Existing API contracts, domain ownership and canonical order state machine remain unchanged unless separately reviewed.

## Verification limitations

This audit used the connected GitHub repository API. No local checkout, emulator, physical device, local test command or build was run as part of this audit. Source inspection is not a substitute for executing the acceptance suite.
