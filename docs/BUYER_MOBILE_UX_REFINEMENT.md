# BUYER MOBILE APP — UI/UX REFINEMENT, COMPLETION & PRODUCTION-QUALITY PLAN

**Last Updated:** 2026-11-09 (historical baseline notice)
**Status:** Historical snapshot — superseded by the current implementation and the screen-by-screen review linked below.

> **Do not execute the old gap lists as current tasks.** This document captures a 2026-09-08 baseline (Expo 52 / React Native 0.76-era inventory). Several sections below — especially “Screens (6)”, “Missing Screens”, component defects and package/runtime versions — are now historical and demonstrably stale. Current navigation registers restaurant detail, store detail, category grid, product detail, address picker, order detail, notifications, checkout, tracking and other buyer flows. Verify current files before proposing work.
>
> Current evidence: [`docs/buyer-app-visual-review.md`](./buyer-app-visual-review.md), [`apps/buyer-mobile/src/nav/stacks.tsx`](../apps/buyer-mobile/src/nav/stacks.tsx), [`apps/buyer-mobile/package.json`](../apps/buyer-mobile/package.json), and [`docs/UI_UX_SYSTEM.md`](./UI_UX_SYSTEM.md). The live source and tests take precedence over this historical plan.

> This document is the master prompt for taking the existing buyer-mobile from
> FUNCTIONAL → POLISHED → PRODUCTION-READY. It is grounded in what actually exists.

---

## GROUND TRUTH — WHAT EXISTS

### App Stack

| Aspect | Value |
|--------|-------|
| Package | `@faltu/buyer-mobile` |
| Framework | Expo ~52, React Native 0.76.9, React 18.3.1 |
| Navigation | `@react-navigation/native` v7 + bottom-tabs v7 (5 tabs, custom TabBar) |
| State | React Context + useState/useCallback (12 providers deep) |
| API | `@faltu/api-client` via lazy singleton, retry wrapper, 30s AbortController |
| Theme | `@faltu/web-tokens/rn` — 32 semantic color tokens, 4px spacing grid, radius scale |
| Auth | JWT paste (dev) — SecureStore persistence + auto-refresh 5min before expiry |
| Offline | AsyncStorage cart cache + mutation queue replay on reconnect |
| Observability | Sentry crash reporting, `logEvent`/`logError` with PII redaction |
| Tests | 14 test files (vitest) |

### Screens (6)

| Screen | Status | Key Gaps |
|--------|--------|----------|
| `HomeScreen` | Functional | No error/offline state, Array.map not FlatList, duplicate buttons, no food discovery, hardcoded city |
| `SearchScreen` | Functional | No autocomplete, no voice, category filters lack selected state, loading-more is text not spinner |
| `CartScreen` | Functional but monolithic | Cart + checkout + tracking + rider in one 400+ line file, no inline quantity stepper, dead favorites/address state |
| `OrdersScreen` | Functional | No dedicated order detail screen, small rating stars (paddingVertical 4), no product images in order items |
| `ProfileScreen` | Minimal | No avatar, no edit profile, no logout, no settings link, truncated user ID display, no address picker |
| `SettingsScreen` | Dev-oriented | JWT paste for auth, notification toggles, passkeys, sessions — not consumer-ready |

### Components (16)

| Component | Quality | Issues |
|-----------|---------|--------|
| `BottomSheet` | Decent | No drag-to-dismiss, hardcoded 55% height (`SCREEN_H * 0.55`), `as any` cast, spring open + timing close animations |
| `CartStepper` | Good | 44px touch targets, trash icon at qty 1, disabled at stock limit, but no long-press rapid increment |
| `DialogModal` | Basic | Hardcoded colors (`#3b82f6` primary, `#ef4444` destructive), no loading state for async actions, button paddingVertical 9 (< 44px) |
| `EmptyStateView` | Good | 5 kinds (orders/cart/address/offline/search), icon+title+body+CTA pattern, but "offline" kind unused in screens |
| `ErrorBoundary` | Basic | No retry/reset, hardcoded `#fff` background, no "Go Home" action, raw error message shown |
| `NetworkBanner` | Decent | Three states (online/slow/offline), 30s polling, but hardcoded Google ping URL, no `expo-netinfo` |
| `PriceText` | Minimal | Pure function `formatPaisa()`, no Indian number formatting (₹100000 not ₹1,00,000), no negative handling |
| `ProductCard` | Good | React.memo, image fallback, name/weight/price/unit price/savings/stock, CartStepper, favorite heart — but no card `onPress`, favorite uses color-only state |
| `RestaurantCard` | Basic | Fixed 180px width, no skeleton, no offer badge, rating+ETA+min order+delivery fee |
| `ServiceSwitcher` | Good | Pill tabs (Food/Grocery), theme-aware accent, but paddingVertical 6 (36px < 44px minimum) |
| `SkeletonView` | Good | Shimmer animation (opacity 0.3→0.7), configurable blocks, but no accessibility announcement |
| `StickyCartBar` | Basic | `position: absolute, bottom: 56`, hardcoded `#fff` text, accent background, safe-area bottom padding, shows count+subtotal+"View Cart" |
| `StockBadge` | Good | Delegates to `stockBadge()` pure function, 4 tones (success/warning/danger/info), but no accessibility label |
| `ToastContainer` | Basic | 4 kinds, spring slide-in, auto-dismiss, but hardcoded colors (`#22c55e` etc), `top: 60` magic number, `pointerEvents="none"` |
| `TrackingTimelineView` | Good | Step indicators (done/current/pending), works for order tracking |

### Navigation Structure

| Tab | Label | Icon | Badge |
|-----|-------|------|-------|
| `home` | Home | `home` | — |
| `search` | Search | `search` | — |
| `cart` | Cart | `shopping-cart` | cart count |
| `orders` | Orders | `package` | unread notification count |
| `profile` | Profile | `user` | — |

TabBar: 56px height, Feather icons (20px), labels fontSize 10, badge red (`colors.danger`) with 99+ cap. Custom TabBar replaces native tab bar (all native tabs have `tabButton: () => null`).

### State Management (12 Providers)

```
SafeAreaProvider → ThemeProvider → AuthProvider → SecureAuthProvider →
ConfigProvider → CartProvider → ToastProvider → InboxProvider →
FavoritesProvider → SearchProvider → CatalogProvider → HomeProvider
```

Key context values:
- **CartProvider:** `cart`, `cartCount`, `cartItems` (Record<productId, qty>), `cartSubtotalPaisa`, `checkoutState` (IDLE→CHECKING_OUT→PAYMENT_PENDING→CONFIRMING→SUCCESS/FAILED/UNKNOWN), offline queue, AsyncStorage cache, pending order recovery
- **SearchContext:** `query`, `category`, `products`, `categories`, 250ms debounce, PAGE_SIZE=20, `recentSearches` (AsyncStorage, max 10)
- **FavoritesContext:** `favorites` (Set<string> of product IDs), optimistic toggle with rollback
- **HomeContext:** `serviceMode` (food/grocery), `feed`, `cities`, `recentOrders`, `lastOrder`, callbacks for add/qty/remove/clear/reorder/buy/toggleFavorite

### API Methods Available

| Domain | Methods |
|--------|---------|
| Cart | `loadCart`, `addToCart`, `setQty`, `removeFromCart`, `clearCart` |
| Orders | `loadOrders`, `track`, `cancelOrder`, `reorder`, `reorderBest`, `rateOrder`, `addTip`, `addOrderItems`, `getDispatchAssignment`, `getDispatchLocation` |
| Catalog | `searchCatalog` (storeId, {q, category, limit, offset}), `listStores`, `getStore`, `listCities` |
| Favorites | `listFavorites`, `addFavorite`, `removeFavorite`, `favsToCart` |
| Address | `listDeliveryPins`, `addDeliveryPin`, `removeDeliveryPin` |
| Payments | `createPaymentCheckout`, `confirmPayment`, `getOrderById` |
| Notifications | `loadInbox`, `markRead`, `deleteNotification`, `markAllRead` |
| Home | `getHomeFeed` |

### Missing Screens (required for core flows)

| Screen | Why It's Needed |
|--------|-----------------|
| Restaurant Detail / Menu | Food flow is broken — RestaurantCard renders but no restaurant detail/menu browsing |
| Grocery Category Grid | Grocery mode has no category browsing experience |
| Product Detail | No PDP — only inline card views |
| Address Picker | Checkout references addresses but no picker/map UI |
| Order Detail | Cramped into OrdersScreen expandable list — no images, no proper layout |
| Notification Inbox | InboxProvider exists but no screen |

### Missing Infrastructure

| Gap | Impact |
|-----|--------|
| No shared RN component package | Every mobile app rebuilds similar UI independently |
| No typography tokens in RN | Font sizes hardcoded per-component |
| No shadow/elevation tokens in RN | No consistent elevation system |
| CartScreen is monolithic | Cart + checkout + tracking + rider in one 400+ line file |
| Many `as any` type casts | Lost type safety throughout |
| Two competing token systems | `@faltu/web-tokens` (slate+teal) vs `@faltu/ui-design-system` (orange+blue) |

---

## NON-NEGOTIABLE RULES

### NEVER

- Rebuild the application or rewrite architecture without evidence
- Replace working systems unnecessarily
- Create duplicate components or a second design system
- Add unrelated services (ride-hailing, payments PSP, social)
- Add features merely because they are trending
- Fake AI, personalization, ETA, stock, discounts, scarcity, recommendation reasons
- Introduce unnecessary complexity
- Sacrifice usability for visual effects
- Turn the web UI into a mobile UI

### ALWAYS

- Inspect first, understand existing behavior
- Preserve working functionality
- Reuse existing components (`@faltu/web-tokens`, `@faltu/utils`, existing screens)
- Fix systemic problems centrally (tokens, not per-screen patches)
- Prioritize user-visible impact
- Verify changes in the running application
- Keep the implementation maintainable
- Run `pnpm verify` after changes

---

## CLASSIFYING FINDINGS

For every finding from the audit, classify using:

| Classification | Meaning |
|----------------|---------|
| **KEEP** | Already strong. No change needed. |
| **IMPROVE** | Good foundation, weak execution. Enhance in place. |
| **SIMPLIFY** | Too complicated. Reduce complexity. |
| **REMOVE** | Low value or distracting. Delete it. |
| **REFACTOR** | Systemic issue affecting multiple screens. Fix centrally. |
| **FILL GAP** | Missing experience or state. Build it. |
| **NEW OPPORTUNITY** | Potential high-value capability. Evaluate and decide. |

### Priority Levels

| Priority | Meaning | Examples |
|----------|---------|----------|
| **P0** | Broken / blocking | Navigation fails, cart empty, payment ambiguous |
| **P1** | Major UX friction / high impact | No restaurant detail, no address picker, search broken |
| **P2** | Meaningful improvement | Dark mode completion, accessibility pass, performance |
| **P3** | Visual or interaction polish | Typography consistency, motion, haptics, imagery |
| **P4** | Experimental | Voice, visual search, advanced AI |

**Execution order:** P0 → P1 → P2 → P3 → P4

Do not skip ahead. P0 must be resolved before P1 begins.

---

## PRODUCT SCOPE

**FOOD DELIVERY + GROCERY / QUICK COMMERCE** only.

No unrelated services. The app is judged by how effortlessly users accomplish their goal, not by feature count.

---

## CORE PRODUCT RULE

Every change must improve at least one of: **SPEED · DISCOVERY · RELEVANCE · CONVERSION · RETENTION · TRUST · ACCESSIBILITY**

If it doesn't touch any of these, it doesn't ship.

---

## TWO-SECOND TEST

Every major screen must answer within roughly two seconds:

**WHERE AM I? · WHAT CAN I DO? · WHAT MATTERS? · WHAT SHOULD I TAP?**

If not: **FIX THE HIERARCHY.**

---

## MOBILE COMMERCE TEST

Design for: **PHONE + ONE HAND + SHORT ATTENTION + VARIABLE NETWORK**

The primary user should be able to:

**OPEN → DISCOVER → ADD → PAY → TRACK**

without unnecessary thinking.

Minimize: navigation, typing, scrolling, waiting, repeated decisions, repeated data entry, ambiguity.
Maximize: relevance, immediate feedback, confidence, convenience.

---

## FIRST VIEWPORT

Optimize the first viewport before polishing lower content.

The first viewport should prioritize the user's current intent.

Avoid: giant banners, oversized headings, unnecessary whitespace, multiple competing CTAs, promotional overload, decorative content before useful content.

The interface should feel: **CURATED, NOT DUMPED.**

---

## FOOD VS GROCERY PERSONALITY

Both share brand, design language, account, address, checkout, order infrastructure, core components.

| FOOD | GROCERY |
|------|---------|
| CRAVEABLE, VISUAL, DISCOVERY-HEAVY, EMOTIONAL, FAST | PRACTICAL, DENSE, UTILITY-FOCUSED, REPEATABLE, FAST |

Users should immediately know which service they are using.

---

# DESIGN SYSTEM REFERENCE

### Typography Scale (Current — Hardcoded Per Component)

No RN typography tokens exist. `@faltu/web-tokens` defines `--text-xs` through `--text-display` but RN consumers hardcode.

| Role | Current Size | Weight | Usage |
|------|-------------|--------|-------|
| Screen title | 20 | 700 | Screen headers |
| Section title | 16 | 700 | Section headings |
| Product name | 14 | 600 | ProductCard, CartScreen |
| Restaurant name | 14 | 600 | RestaurantCard |
| Price | 16 | 700 | All price displays |
| Unit price | 12 | 400 | Per-unit price in cards |
| Metadata | 12 | 400 | Weight, cuisine, ETA |
| CTA | 14 | 600 | Buttons |
| Caption | 10-12 | 400 | Stock badges, warnings |
| Nav label | 10 | 500 | Tab bar labels |
| Toast body | 14 | 400 | Toast messages |

**Action:** Standardize to a shared typography scale. Use `@faltu/web-tokens` `text-*` values or define RN-specific tokens.

### Spacing System

`@faltu/web-tokens` defines 4px base grid:

| Token | Value |
|-------|-------|
| `2xs` | 4px |
| `xs` | 8px |
| `sm` | 12px |
| `md` | 16px |
| `lg` | 24px |
| `xl` | 32px |
| `2xl` | 48px |
| `3xl` | 64px |

**Current usage:** Inconsistent. Some screens use `gap: 12`, others `gap: 8` or `gap: 16`. Screen margins vary (16px most common). Section spacing is ad-hoc.

**Action:** Use `space` from theme consistently. Screen margin = `space.md` (16px). Section gap = `space.lg` (24px). Card gap = `space.sm` (12px). Element gap = `space.xs` (8px).

### Color Semantic Roles

32 tokens via `@faltu/web-tokens/rn`:

| Role | Tokens |
|------|--------|
| Primary | `accent` (#0f766e light / #2dd4bf dark), `accentStrong`, `accentSoft`, `accentDeep`, `accentPale` |
| Text | `text`, `textStrong`, `textSecondary`, `textTertiary`, `textMuted` |
| Surface | `bg`, `bgRaised`, `surface`, `cardOverlay` |
| Border | `border`, `borderStrong` |
| Success | `statusSuccess`, `statusSuccessSurface` |
| Warning | `statusWarning`, `statusWarningSurface` |
| Error | `danger`, `dangerHover`, `statusError`, `statusErrorSurface` |
| Info | `statusInfo`, `statusInfoSurface` |
| Rating | `rating`, `ratingSurface` |
| Skeleton | `skeletonBase`, `skeletonGlow` |
| Grocery accent | `grocery-accent` (#2563eb blue) |
| Restaurant accent | `restaurant-accent` (#ea580c orange) |

**Hardcoded colors bypassing tokens:** `ToastContainer` (#22c55e, #3b82f6, #f59e0b, #ef4444), `DialogModal` (#3b82f6, #6b7280, #ef4444), `StickyCartBar` (#fff), `ErrorBoundary` (#fff).

### Radius Scale

| Token | Value | Usage |
|-------|-------|-------|
| `none` | 0 | — |
| `xs` | 4px | Small elements |
| `sm` | 6px | Badges |
| `md` | 10px | Cards, input fields |
| `lg` | 14px | Dialog panels |
| `xl` | 16px | Bottom sheet tops |
| `full` | 9999px | Pills, avatars, badges |

### Elevation / Shadows

No shared RN shadow tokens. Current ad-hoc shadows:
- `StickyCartBar`: `shadowColor: '#000', shadowOffset: {0, -2}, shadowOpacity: 0.1, shadowRadius: 4, elevation: 8`
- `ToastContainer`: `shadowColor: '#000', shadowOffset: {0, 2}, shadowOpacity: 0.15, shadowRadius: 8, elevation: 10`
- `BottomSheet`: none (relies on backdrop)

**Action:** Define shared elevation tokens (xs/sm/md/lg) in theme.

### Imagery

| Element | Size | Aspect Ratio |
|---------|------|-------------|
| Product thumbnail | 72×72 | 1:1 |
| Restaurant image | 180×100 | 1.8:1 |
| Empty state icon | 72×72 circle | 1:1 |

No consistent placeholder pattern. `ProductCard` and `RestaurantCard` use `Image` with `onError` fallback to a colored background. No `expo-image` with priority loading (ADR-009 recommends it but not implemented).

### Motion

| Component | Animation | Type |
|-----------|-----------|------|
| `BottomSheet` | Slide up/down | Spring (open: tension 65, friction 11) + Timing (close: 250ms) |
| `SkeletonView` | Shimmer | Animated loop, opacity 0.3→0.7 |
| `ToastContainer` | Slide in from top | Spring |

No shared motion system. No `react-native-reanimated` usage (ADR-009 recommends it). No reduced-motion support.

### Haptics

Not implemented anywhere. No `expo-haptics` import found.

---

# UX PATTERNS

### Empty States

5 kinds in `EmptyStateView`:

| Kind | Icon | Title | Body | CTA |
|------|------|-------|------|-----|
| `orders` | `package` | "No orders yet" | "Your past orders will show up here." | "Browse stores" |
| `cart` | `shopping-cart` | "Your cart is empty" | "Add items from any store to start an order." | "Start shopping" |
| `address` | `map-pin` | "No saved addresses" | "Add a delivery address to checkout faster." | "Add address" |
| `offline` | `wifi-off` | "You're offline" | "Check your connection. We saved your cart." | "Retry" |
| `search` | `search` | "Nothing matched that" | "Try a different spelling or browse categories." | "Browse categories" |

**Missing kinds:** restaurant empty, grocery category empty, notification empty, favorites empty.

**Pattern:** Icon (72×72 circle) → Title (18/700) → Body (14/400) → CTA button (accent bg, white text).

### Error States

Current approach: toast messages + status text strings. No structured error UI per screen.

**Required pattern:**
```
WHAT HAPPENED → WHAT WAS PRESERVED → RECOVERY ACTION
```

Examples:
- "Payment failed. Your cart is safe. TRY AGAIN"
- "Couldn't load restaurants. RETRY"
- "Order not found. CONTINUE SHOPPING"

Never: "Something went wrong."

### Loading States

`SkeletonView` covers most cases with shimmer blocks. Gap: loading-more indicator in SearchScreen is plain `<Text>` not spinner.

**Pattern:**
- Screen mount → full skeleton matching layout
- Pagination → inline `ActivityIndicator` at list bottom
- Action (add/checkout) → button loading state, not screen overlay
- Never: full-screen blocking spinner for data that can skeleton-load

### Offline / Poor Network

`NetworkBanner` shows online/slow/offline states. Cart offline queue (`cartQueue.ts`) persists mutations to AsyncStorage and replays on reconnect.

**Missing:** Screen-level offline states (show cached data + "Last updated X min ago"). `EmptyStateView` has `offline` kind but no screen uses it.

**Pattern:**
- Cached catalog remains visible offline
- Cart mutations queued optimistically
- Checkout blocked: "You need internet to place this order"
- Banner communicates connectivity minimally

### Payment Trust

Checkout state machine in `CartProvider`:

```
IDLE → CHECKING_OUT → PAYMENT_PENDING → CONFIRMING → SUCCESS
                                                  → FAILED
                                                  → UNKNOWN (network/abort)
```

`runCheckoutCart` in `domain/checkout.ts`: checkout → createPayment → confirmPayment. 30s AbortController timeout. Price change detection before checkout.

**Required payment states:**
- IDLE: "Checkout & pay" button enabled
- PROCESSING: Button shows spinner, disabled
- SUCCESS: Toast + navigate to tracking
- FAILED: "Payment failed. Your cart is safe. TRY AGAIN"
- PENDING: "Payment being processed. We'll update you."
- TIMEOUT: "Payment timed out. Check orders to see if it went through."

User must never wonder: Did I pay? Was I charged? Was my order created?

### Reorder

`api.reorder(orderId)` returns `{ cart, sourceOrderId }`. `CartProvider.reorder()` calls this and loads the cart. `api.reorderBest()` exists for best reorder.

**Current UI:** "Reorder" button in OrdersScreen expanded view.

**Missing:** Buy-again section on home, one-tap reorder from order list, repeat basket for grocery.

### Price Transparency

`formatPaisa(paisa)` converts integer paisa to `₹X.XX`. No Indian number formatting (no commas). No unit price display in cart. Savings shown in ProductCard but not calculated in cart total.

**Required:**
- Current price, discount, savings, final price always visible
- Unit price (`₹120/kg`) where applicable
- Never fabricate price reductions or urgency

### Delivery Intelligence

RestaurantCard shows ETA from store data. No dynamic ETA updates. No delivery promise on home.

**Required:**
- Show only real information: "Arrives in 18–22 min"
- If ETA changes, explain clearly
- Never fake precision

---

# PER-SCREEN AUDITS

### HomeScreen

| Dimension | Assessment |
|-----------|------------|
| **Context** | Main landing. Service mode (food/grocery) determines content. |
| **User Intent** | Find food/grocery quickly, reorder, discover new options. |
| **Priority** | Search bar, relevant products, quick reorder. |
| **Primary Action** | Search or tap product/store. |
| **Feedback** | Product loads, cart updates, toast on add-to-cart. |
| **Friction** | Duplicate buttons ("Load/search" + "Refresh" do same thing). Array.map for products (no virtualization). Hardcoded `citySlug: 'gurgaon'`. No error state UI (just text string). No offline handling. |
| **Gap** | No food discovery (cuisine sections, popular nearby). No contextual sections (time-based, reorder). No buy-again. No personalized content. |
| **Trust** | Prices and stock shown correctly. |
| **Recovery** | Pull-to-refresh exists but no error recovery UI. |

### SearchScreen

| Dimension | Assessment |
|-----------|------------|
| **Context** | Active search with category filter. |
| **User Intent** | Find specific product or browse by category. |
| **Priority** | Results, filters, quick add-to-cart. |
| **Primary Action** | Type query, tap result, add to cart. |
| **Feedback** | 250ms debounced results, cart stepper appears, favorite toggle with toast. |
| **Friction** | No autocomplete/suggestions. Category filters lack selected state. Loading-more is `<Text>` not spinner. FlatList maxHeight clamps at 600. |
| **Gap** | No voice search. No barcode scan. No intent understanding. No trending searches. No search suggestions. |
| **Trust** | Results from real catalog via `searchCatalog`. |
| **Recovery** | Empty state works for "no results". |

### CartScreen

| Dimension | Assessment |
|-----------|------------|
| **Context** | Reviewing items before checkout. |
| **User Intent** | Verify items, adjust quantities, proceed to checkout. |
| **Priority** | Items, total, checkout button. |
| **Primary Action** | Adjust quantity, checkout. |
| **Feedback** | Price snapshot detection, biometric gate, price change toast, checkout state machine. |
| **Friction** | Monolithic 400+ line file (cart + checkout + tracking + rider). No inline quantity stepper (uses ProductCard). Hardcoded `citySlug: 'gurgaon'`. Dead `favorites` local Set (always empty). `addresses` state always `[]`. FlatList `scrollEnabled={false}` inside ScrollView. |
| **Gap** | No restaurant context in food mode. No availability warnings. No substitution flow. No fee breakdown visualization. |
| **Trust** | Price change detection works. Stock cap at 99. |
| **Recovery** | Checkout retry for UNKNOWN state. |

### OrdersScreen

| Dimension | Assessment |
|-----------|------------|
| **Context** | Order history list. |
| **User Intent** | Track active orders, reorder, rate, return. |
| **Priority** | Active orders, reorder, tracking. |
| **Primary Action** | Expand order, reorder, track, rate. |
| **Feedback** | Timeline loads on expand, rating submits, tip processes, cancel dialog. |
| **Friction** | Rating stars too small (paddingVertical 4). No "already rated" check. No product images in order items. Everything crammed into expandable list items. |
| **Gap** | No dedicated order detail screen. No return flow UI (uses Alert with reason codes). |
| **Trust** | Real order data. `useFocusEffect` reloads on focus. |
| **Recovery** | Pull-to-refresh. |

### ProfileScreen

| Dimension | Assessment |
|-----------|------------|
| **Context** | Account management. |
| **User Intent** | Manage profile, addresses, favorites. |
| **Priority** | Addresses, favorites, membership. |
| **Primary Action** | Add address, fav-to-cart, claim invite. |
| **Feedback** | Optimistic favorites toggle, skeleton loading. |
| **Friction** | No logout button. No navigation to SettingsScreen. Shows truncated `me.sub` (user ID) instead of name/phone/email. No avatar. Input minHeight 36-40 (< 44px). |
| **Gap** | No edit profile. No address picker with map. No empty states for addresses/favorites lists. |
| **Trust** | Real user data from `api.me()`. |
| **Recovery** | Pull-to-refresh. |

### SettingsScreen

| Dimension | Assessment |
|-----------|------------|
| **Context** | Dev/security settings. |
| **User Intent** | N/A (not consumer-ready). |
| **Priority** | N/A. |
| **Primary Action** | N/A. |
| **Feedback** | Toggle states, passkey list, session list. |
| **Friction** | JWT paste is not real auth. Not linked from ProfileScreen. |
| **Gap** | Not consumer-ready. |
| **Trust** | N/A. |
| **Recovery** | N/A. |

---

# SCREEN SPECIFICATIONS

### Home (§11-12)

**Hierarchy (context-dependent, not rigid):**
1. Location (city/area)
2. Service mode (Food / Grocery)
3. Search bar (always prominent)
4. Most relevant content (based on time, history, location)
5. Personalized discovery (buy again, your usuals)
6. Secondary content (collections, offers)

**Module discipline:** Every module must justify: Why here? Why now? Why this user? What action? Remove modules that can't answer.

**Avoid:** Endless horizontal rails, repeated "Popular" sections, banner stacking, duplicate recommendations, promotional clutter.

### Search (§13-14)

**Search entry:** Always visible, auto-focus on screen enter, keyboard appears, recent searches shown below.

**Autocomplete:** As user types, show suggestions from product names, categories, cuisine. 250ms debounce exists.

**Recent searches:** AsyncStorage-persisted, max 10, tappable chips, clear all option.

**Filters:** Category pills with clear selected state (accent border/background). Reset button.

**Result hierarchy:** Clearly distinguish Restaurants, Products, Categories. Don't create visually confusing mixed results.

**No-result recovery:** "Nothing matched that. Try different spelling or browse categories." + CTA.

### Food Discovery (§15)

**Optimize for craveable, visual, discovery-heavy, emotional, fast.**

Sections to consider (each must justify existence):

| Section | Signal | Example |
|---------|--------|---------|
| Quick Lunch | Time (11am-2pm) | "Lunch picks near you" |
| Under ₹300 | Price | Budget-friendly options |
| Popular Nearby | Location + orders | "Trending in your area" |
| Your Usuals | Order history | "Your go-to orders" |
| Try Something New | Exclude history | "Something different tonight" |
| Late Night | Time (10pm+) | "Open late near you" |
| Fast Delivery | ETA | "Ready in 15 min" |
| Favorite Dishes | Favorites | Quick reorder from favorites |

**Rules:**
- Do not create sections simply to fill the screen
- Each section must have a clear action (tap to restaurant, tap to add)
- Limit to 3-5 sections max. Quality over quantity.
- Use real signals only (time, location, history). Never fabricate.

### Grocery Discovery (§16)

**Optimize for practical, dense, utility-focused, repeatable, fast.**

The grocery journey should generally require: **LESS BROWSING + MORE DIRECT PURCHASING.**

Sections to consider:

| Section | Signal | Example |
|---------|--------|---------|
| Buy Again | Order history | "Reorder your usuals" |
| Frequently Bought | Order frequency | "Your weekly picks" |
| Essentials | Category | Milk, bread, eggs, rice |
| Deals | Price/discount | "Today's offers" |
| Fresh | Category | Fruits, vegetables, dairy |
| Household | Category | Cleaning, kitchen, laundry |
| Personal Care | Category | Toiletries, hygiene |

**Rules:**
- Prioritize search + quick-add over browsing
- Show quantity and pack size prominently
- Buy Again should be one-tap reorder
- Category grid for browsing, not horizontal rails

### Restaurant Cards (§17)

**Prioritize:** Image → Restaurant name → Rating (star + count) → Cuisine → ETA → Price range → Offer badge.

**Support states:** Closed (grayed, "Closed" badge), Busy (if data available), Unavailable, Poor image (placeholder), Missing offer, Long name (2-line truncation).

**Current:** Fixed 180px width. **Target:** Responsive width, skeleton loading, offer badge.

### Product Cards (§18)

**Prioritize:** Image (72×72) → Product name (2 lines) → Pack/weight → Price → Unit price → Savings badge → Stock badge → ADD button.

**Primary interaction:** ADD → − 1 + stepper (CartStepper).

**Do not** force routine purchases through unnecessary detail screens.

### Sticky Cart (§20)

**When cart has items:** Show compact persistent bar above tab bar.

**Content:** `[cart icon] 3 items · ₹438 [View Cart →]`

**Requirements:** Respect safe areas, never cover primary content, update immediately, accessible, restrained animation, disappear when cart empty.

**Current:** `position: absolute, bottom: 56`, hardcoded white text. **Target:** Theme-aware, animated appear/disappear.

### Cart (§21-23)

**Hierarchy:** Items → Savings → Fees → Total → Checkout.

**Food cart:** Communicate restaurant context (which restaurant, delivery fee, ETA).

**Grocery cart:** Communicate quantity, availability, substitution, price changes. Never silently alter the basket.

**Food cart conflict:** When adding from different restaurant → "Your cart has items from [Restaurant]. Clear cart and add from [New Restaurant]?" → KEEP CURRENT / CLEAR CART.

**Grocery availability:** Handle out of stock, low stock, changed price, quantity limits, unavailable variants. Prefer ORIGINAL → ALTERNATIVE with REPLACE / REMOVE. Never silently substitute.

### Checkout (§24)

**Flow:** ADDRESS → DELIVERY → OFFERS → PAYMENT → TOTAL → PLACE ORDER.

**Keep short.** Reuse existing information. Don't repeatedly ask for data already known.

### Payment (§25)

**States:** IDLE → PROCESSING → SUCCESS / FAILED / PENDING / TIMEOUT.

**Failure communication:** WHAT HAPPENED + WHAT WAS PRESERVED + WHAT TO DO NEXT.

Example: "Payment failed. Your cart is safe. TRY AGAIN"

### Tracking (§26)

**Priority:** ETA → Current status → Map → Delivery details.

**Food states:** CONFIRMED → PREPARING → PICKED UP → ON THE WAY → DELIVERED.

**Grocery states:** CONFIRMED → PICKING → PACKED → OUT FOR DELIVERY → ARRIVING → DELIVERED.

Don't turn tracking into a dashboard full of noise.

### Reorder (§27)

**Food:** ORDER AGAIN, REPEAT MEAL, FAVORITE DISHES.

**Grocery:** BUY AGAIN, REPEAT BASKET, FREQUENTLY BOUGHT.

**Target:** OPEN → REPEAT → PAY in minimal interaction.

---

# INTERACTION PATTERNS

### Instant Interaction (§19)

For commerce actions: **TAP → IMMEDIATE FEEDBACK.**

- Add to cart: CartStepper morphs immediately, sticky cart bar updates, toast confirms
- Remove: Item visually removes, cart count decrements
- Quantity change: Number updates, subtotal recalculates
- Favorite: Heart toggles with optimistic update + rollback on error

Where safe, use optimistic UI. Never sacrifice correctness.

### Bottom Sheets (§42)

**Good candidates:** Filters, sorting, product options, address selection, cart conflict, contextual actions.

**Requirements:** Dismiss predictably (backdrop tap, swipe down, X button), respect safe areas, manage focus, keep primary actions accessible, avoid deep nesting.

**Current:** 55% height, spring animation, backdrop tap to close. **Missing:** Drag-to-dismiss gesture.

### Dialogs (§43)

**Use for:** Destructive actions (cancel order, remove address), irreversible decisions, cart conflicts, important failures.

**Avoid:** Dialog spam. Don't interrupt for non-critical information.

**Current:** DialogModal with primary/secondary/destructive actions. **Missing:** Loading state for async actions.

### Gestures (§44)

**Standard:** Back (iOS swipe, Android button/gesture), pull-to-refresh, bottom sheet drag, keyboard dismissal.

**Critical functionality must never depend on hidden gestures.**

### Touch Design (§45)

**Minimum:** 44×44px touch targets. 48×48px for close/dismiss.

**Current gaps:** ServiceSwitcher (36px), DialogModal buttons (32px), rating stars (paddingVertical 4).

**Primary actions should not require precision tapping.** Bottom-anchored for thumb reach.

### Navigation (§41)

**Structure:** HOME | SEARCH | CART | ORDERS | PROFILE (5 tabs).

**Audit:** Labels (fontSize 10), icons (Feather 20px), active state (accent color), badges (red, 99+ cap), safe areas, touch size (paddingVertical 6), transitions.

Cart badge shows count. Orders badge shows unread notification count.

### Motion (§46-47)

**Purpose:** STATE + FEEDBACK + CONTINUITY.

**Use for:** Add-to-cart (stepper morph), quantity change, favorite toggle, service switching, sheet open/close, success feedback, tracking updates, loading shimmer.

**Avoid:** Excessive bounce, long transitions (> 300ms), decorative animation, parallax, constant motion.

**Performance:** Animations must remain smooth on lower-end devices. Avoid layout animations, large surfaces, animation chains. Support reduced-motion.

### Haptics (§48)

**Use for:** Add to cart, remove from cart, favorite toggle, payment success, confirmation.

**Never overuse.** Subtle impact feedback only.

**Current:** Not implemented.

---

# TRACK A — REFINE WHAT EXISTS

Fix quality, consistency, and UX gaps in the 6 screens + 16 components.

## A1: Component Quality Fixes (P0)

### A1.1 `BottomSheet` — Add drag-to-dismiss
- Add `PanGestureHandler` for swipe-down to dismiss
- Dynamic height based on content (min 40%, max 90%) instead of hardcoded 55%
- Remove `as any` cast on Animated
- Add `accessibilityViewIsModal` to Modal

### A1.2 `ToastContainer` — Theme-aware, accessible
- Replace hardcoded colors (`#22c55e` etc) with theme tokens (`statusSuccess`, `statusInfo`, etc)
- Add safe-area-aware positioning (replace `top: 60` with `insets.top + 12`)
- Add `accessibilityRole="alert"` and `accessibilityLiveRegion="assertive"`
- Cap at 3 visible toasts

### A1.3 `DialogModal` — Theme-aware, async support
- Replace hardcoded colors with theme tokens
- Add `loading` prop for async actions (show `ActivityIndicator`, disable buttons)
- Increase button paddingVertical from 9 to 12 (44px touch target)
- Add `accessibilityViewIsModal` to Modal

### A1.4 `ErrorBoundary` — Retry, dark mode
- Add "Try Again" / "Go Home" actions
- Use theme tokens for background/text (replace hardcoded `#fff`)
- Add `accessibilityRole="alert"`

### A1.5 `StickyCartBar` — Theme-aware
- Replace hardcoded `#fff` text with theme tokens (white on accent is fine, but use `colors.textInverse` or similar)
- Use safe-area-aware bottom positioning (not magic `bottom: 56`)
- Add appear/disappear animation (fade + slide)

### A1.6 `PriceText` — Indian number formatting
- Add thousands separator: `₹1,00,000` not `₹100000`
- Handle negative prices
- Move from `components/` to `utils/` (it's a pure function, not a component)

### A1.7 `SkeletonView` — Accessibility
- Add `accessibilityLabel="Loading"` and `accessibilityRole="progressbar"`

### A1.8 `NetworkBanner` — Configurable endpoint
- Make ping URL configurable via env var or config
- Add `expo-netinfo` as primary detection (polling as fallback)

### A1.9 `ServiceSwitcher` — Touch target
- Increase paddingVertical from 6 to 10 (44px minimum touch area)

### A1.10 `StockBadge` — Accessibility
- Add `accessibilityLabel` announcing stock status (e.g. "In stock", "Low stock", "Out of stock")

### A1.11 `ProductCard` — Card press, favorite state
- Add `onPress` handler to open product detail
- Use `'heart'` vs `'hearto'` icon names for favorite state (not color-only indication)

### A1.12 `RestaurantCard` — Responsive width, skeleton
- Use `flex: 1` or percentage width instead of fixed 180px
- Add skeleton loading state
- Add offer badge when available

## A2: Screen Fixes (P0)

### A2.1 `HomeScreen`
- Replace `Array.map` with `FlatList` for product virtualization
- Remove duplicate "Load / search" + "Refresh" buttons (keep one)
- Add error state UI (currently just a text string in accent color)
- Add offline state handling (use `EmptyStateView` offline kind)
- Fix `navigation.navigate('cart')` type cast (`as any`)

### A2.2 `SearchScreen`
- Replace loading-more `<Text>` with `ActivityIndicator`
- Add category filter selected-state visual (accent border/background) + accessibility announcement
- Fix FlatList maxHeight to use responsive calculation (not hardcoded 600)

### A2.3 `CartScreen` — Split into focused screens
- Extract: `CartItems`, `CartSummary`, `CheckoutForm`, `OrderTimeline` into separate components
- Remove dead `favorites` local `Set<string>` (always empty)
- Remove hardcoded `citySlug: 'gurgaon'` (use from HomeContext)
- Populate `addresses` state (currently always `[]` — call `listDeliveryPins`)
- Add inline quantity stepper in cart items (not via ProductCard)

### A2.4 `OrdersScreen`
- Increase rating star touch targets (paddingVertical 4 → 10)
- Add "already rated" check to hide rating UI after submission
- Add product images to order item display

### A2.5 `ProfileScreen`
- Add logout / sign-out button
- Add navigation to SettingsScreen
- Show user name/phone/email instead of truncated `me.sub`
- Add empty states for addresses and favorites lists (`EmptyStateView`)
- Increase input minHeight from 36-40 to 44

## A3: Dark Mode Completion (P1)

Audit every component for dark mode:
- `ErrorBoundary` — hardcoded `#fff` background
- `ToastContainer` — hardcoded status colors
- `DialogModal` — hardcoded action colors
- `StickyCartBar` — hardcoded `#fff` text
- All screens — verify every `makeStyles(colors)` call uses theme tokens consistently

## A4: Accessibility Pass (P1)

- Add `accessibilityRole="header"` to all section headings
- Add `accessibilityRole="search"` to search areas
- Add `accessibilityRole="button"` to all pressable elements missing it
- Verify all touch targets ≥ 44px
- Add `accessibilityLiveRegion` to dynamic content (cart count, order status)
- Verify contrast ratios in both light and dark mode (4.5:1 text, 3:1 large text)

## A5: Performance (P1)

- Replace all `Array.map` in list contexts with `FlatList` or `FlashList`
- Remove inline style objects (extract to `StyleSheet.create`)
- Add `getItemLayout` where item height is fixed
- Verify `React.memo` on all card components
- Consider `expo-image` over `react-native` `Image` (per ADR-009)

---

# TRACK B — BUILD MISSING PIECES

Build what's required for the core user journeys to work end-to-end.

## B1: Restaurant Detail Screen (P0 — Food flow is broken without this)

**Route:** `Restaurant/:storeId`

**Required:**
- Store header (image, name, cuisine, rating, ETA, delivery fee)
- Menu categories (horizontal scroll tabs)
- Menu items (product cards with add-to-cart)
- Search within menu
- Cart conflict detection (cross-store add)
- Loading skeleton
- Error state
- Empty state ("No menu items available")

**API:** `api.getStore(storeId)` for header, `api.searchCatalog(storeId, {q, category})` for menu.

**Reuses:** `ProductCard`, `CartStepper`, `SkeletonView`, `EmptyStateView`, `BottomSheet`, `StickyCartBar`

## B2: Grocery Category Grid (P0 — Grocery mode has no browsing)

**Route:** `Category/:categoryId` or modal

**Required:**
- Category grid (2-column)
- Subcategory navigation
- Product list within category
- Loading skeleton
- Empty state

**API:** `api.searchCatalog(storeId, {category})` for products.

**Reuses:** `ProductCard`, `SkeletonView`, `EmptyStateView`

## B3: Product Detail Screen (P1)

**Route:** `Product/:productId`

**Required:**
- Product image (hero, larger than card)
- Name, weight, brand
- Price + unit price + savings
- Stock status (`StockBadge`)
- Quantity selector (`CartStepper`)
- Add to cart CTA (full-width, prominent)
- Related products / frequently bought together
- Loading skeleton
- Error state

**Reuses:** `CartStepper`, `PriceText`, `StockBadge`, `SkeletonView`

## B4: Address Picker (P1 — Checkout depends on this)

**Required:**
- List saved addresses (`api.listDeliveryPins()`)
- Add new address (label, flat/house, area, landmark, city)
- GPS-based location detection (`expo-location`)
- Search for location
- Set default address
- Delete address (`api.removeDeliveryPin(id)`)

**Reuses:** `BottomSheet`, `DialogModal`, `SkeletonView`, `EmptyStateView`

## B5: Order Detail Screen (P1)

**Route:** `Order/:orderId`

**Required:**
- Order status header with timeline (`TrackingTimelineView`)
- Item list with images
- Price breakdown (`PriceText`)
- Delivery address
- Payment info
- Cancel / Return actions (`DialogModal`)
- Rating (if delivered, 1-5 stars)
- Tip rider (if delivered, preset amounts)
- Rider tracking (if in transit: `getDispatchAssignment` + `getDispatchLocation`)
- Loading skeleton
- Error state

**API:** `api.getOrderById(orderId)`, `api.track(orderId)`, `api.getPaymentByOrder(orderId)`.

**Reuses:** `TrackingTimelineView`, `PriceText`, `SkeletonView`, `DialogModal`

## B6: Notification Inbox Screen (P2)

**Route:** `Notifications`

**Required:**
- Notification list with read/unread state
- Tap to navigate (deep link support exists in `DeepLinkProvider`)
- Mark all read (`api.markAllRead()`)
- Empty state
- Loading skeleton

**API:** `api.loadInbox()`, `api.markRead(id)`, `api.deleteNotification(id)`.

**Reuses:** `SkeletonView`, `EmptyStateView`

## B7: Onboarding / Auth Flow (P1 — JWT paste is not consumer-ready)

**Required:**
- Phone number input
- OTP verification (Firebase Auth)
- Location permission prompt
- First-time user guidance (optional)

**Note:** ADR-009 defines Firebase Auth phone OTP. The current JWT paste in SettingsScreen is dev-only.

---

# TRACK C — FUTURE (Not Now)

These sections from the original prompt are aspirational. Reclassify as future work:

| Section | Status | When |
|---------|--------|------|
| §28 Personalization | No infrastructure | Stage 2 — when recommendation service is live |
| §32 AI/Conversational Commerce | `useAI` returns empty | Stage 2 — when AI gateway is functional |
| §33 Voice | No voice UI | Stage 2.5 — when Whisper STT is integrated |
| §34 Visual Search | Nothing built | Stage 3 |
| §31 Trending Feature Filter | Aspirational | Stage 2+ |
| Map-based tracking | Lat/lng text only | When maps SDK is integrated |
| §29 Recommendation Rule | No recommendation infra | Stage 2 |
| §30 Contextual Collections | No feed personalization | Stage 2 |

---

# DECISION MATRIX

Before implementing, produce:

| Item | Type | User Problem | Existing Support | Value | Frequency | Complexity | Priority | Decision |
|------|------|--------------|------------------|-------|-----------|------------|----------|----------|
| BottomSheet drag | IMPROVE | Swipe dismiss missing | BottomSheet exists | High | Every sheet use | Low | P0 | BUILD |
| Indian price format | IMPROVE | ₹100000 unreadable | PriceText exists | High | Every price | Low | P0 | BUILD |
| Toast dark mode | IMPROVE | Hardcoded colors | ToastContainer exists | Medium | Every toast | Low | P0 | BUILD |
| DialogModal theme | IMPROVE | Hardcoded colors | DialogModal exists | Medium | Every dialog | Low | P0 | BUILD |
| Restaurant detail | BUILD | Food flow broken | RestaurantCard exists | Critical | Every food order | Medium | P0 | BUILD |
| Grocery categories | BUILD | No grocery browsing | ProductCard exists | Critical | Every grocery order | Medium | P0 | BUILD |
| Address picker | BUILD | Can't select address | Address CRUD exists | Critical | Every checkout | Medium | P1 | BUILD |
| Product detail | BUILD | No PDP | ProductCard exists | High | Product discovery | Medium | P1 | BUILD |
| Order detail | BUILD | Cramped in list | OrdersScreen exists | High | Every order | Medium | P1 | BUILD |
| Auth flow | BUILD | JWT paste only | SecureAuthProvider exists | Critical | First use | High | P1 | BUILD |
| Haptics | NEW | No tactile feedback | Nothing built | Medium | Every add/fav | Low | P2 | BUILD |
| expo-image | IMPROVE | No image caching | Image component exists | Medium | Every image | Low | P2 | BUILD |
| Voice search | DEFER | No voice UI | Nothing built | Medium | Future | High | Future | DEFER |
| AI assistant | DEFER | useAI empty | Hook exists | Medium | Future | High | Future | DEFER |
| Visual search | DEFER | Nothing built | Nothing built | Low | Future | High | Future | DEFER |

### Trending Feature Filter (§31)

Score each potential feature by these criteria before building:

| Criterion | Weight | Question |
|-----------|--------|----------|
| User Value | High | Does this solve a real user problem? |
| Frequency | High | Will users encounter this often? |
| Friction Reduction | High | Does this remove a meaningful step? |
| Conversion | Medium | Does this help users complete purchases? |
| Retention | Medium | Does this bring users back? |
| Feasibility | Medium | Can we build this with current infrastructure? |
| Trust | High | Does this increase or decrease user trust? |
| Maintainability | Medium | Can we sustain this long-term? |

**Only build features that score strongly on User Value + Trust + Feasibility.**

Features that score high on only one criterion are speculative. Features that score low on Trust are dangerous regardless of other scores.

---

# QUALITY GATES

### Device Test Matrix (§56)

Test at: 320px, 360px, 390px, 430px. Also test supported larger layouts.

Check: clipping, wrapping, overflow, keyboard, sheets, dialogs, sticky cart, bottom navigation, system bars, safe areas, gesture navigation.

### Android Quality (§57)

Verify: predictable Back, gesture navigation, system-bar handling, keyboard behavior, safe areas, touch feedback, stable transitions, state preservation, no clipped content.

### State Completeness (§59)

No major component is complete until:

| State | Required |
|-------|----------|
| DEFAULT | Normal display |
| LOADING | Skeleton or spinner |
| SUCCESS | Data loaded |
| EMPTY | No data + action |
| ERROR | Failure + recovery |
| DISABLED | Interaction blocked |
| UNAVAILABLE | Stock/feature unavailable |
| PARTIAL | Some data loaded |
| RETRY | Error with retry option |

Where applicable: OFFLINE, PENDING, TIMEOUT.

Do not design only the happy path.

### Data Truthfulness (§60)

The UI must never imply facts the system does not know.

Never invent: stock, ETA, discounts, recommendations, personalized reasons, delivery status, AI capability.

When uncertain: **SHOW LESS INFORMATION, BUT SHOW THE TRUTH.**

### Component Discipline (§61)

Before creating a component:

1. CHECK EXISTING
2. REUSE
3. EXTEND
4. CREATE ONLY IF REQUIRED

If multiple components solve the same problem: CONSOLIDATE.
If a design problem appears across multiple screens: FIX IT CENTRALLY.

### Real User Simulation (§62)

Test as each persona:

| Persona | Question |
|---------|----------|
| New user | Can I understand the app immediately? |
| Returning user | Can I reorder almost instantly? |
| Food user | Can I find something desirable quickly? |
| Grocery user | Can I build a basket rapidly? |
| Price-sensitive | Can I understand the final cost? |
| Speed-sensitive | Can I find the fastest option? |
| One-hand user | Can I use primary actions comfortably? |
| Poor-network user | Can I continue or recover? |
| Failed-payment user | Do I understand exactly what happened? |
| Out-of-stock user | Can I recover without rebuilding my cart? |
| Delayed-order user | Do I understand status and next steps? |

### Visual QA (§68)

Ruthless final review:
- 1–4px alignment
- Spacing rhythm (4px grid)
- Typography consistency
- Icon alignment
- Image crops
- Card consistency
- CTA hierarchy
- Badges
- Shadows
- Radius
- Loading states
- Empty states
- Error states
- Animation timing
- Visual noise
- Generic AI-generated UI patterns

Fix anything that makes the application look unfinished.

### Code Quality (§69)

After implementation:
- Remove obsolete code
- Remove duplicate styles
- Remove unused components
- Consolidate repeated logic
- Preserve typing
- Preserve error handling
- Keep naming consistent
- Keep components maintainable
- Avoid one-off hacks

Do not "fix" UI by introducing technical debt everywhere.

### Stop Condition (§70)

Stop when:
- P0 is resolved
- P1 is resolved
- Core journeys are smooth
- Food feels polished
- Grocery feels efficient
- Search is strong
- Reorder is fast
- Cart is trustworthy
- Checkout is clear
- Payment is understandable
- Tracking is useful
- Edge cases are handled
- Accessibility is improved
- Performance is acceptable
- Design system is consistent
- Responsive behavior is stable
- Final QA passes

If another feature does not create meaningful additional value: **DO NOT BUILD IT.**

---

# IMPLEMENTATION PHASES

## Phase 0 — Audit (This document)
Inspect. Document. Prioritize. Done.

## Phase 1 — P0 (Track A1 + A2 + B1 + B2)
Fix broken things, build missing critical screens.

## Phase 2 — P1 (Track A3 + A4 + A5 + B3 + B4 + B5 + B7)
Dark mode, accessibility, performance, remaining screens.

## Phase 3 — P2 (Track B6 + haptics + expo-image)
Notifications, polish, performance wins.

## Phase 4 — Future (Track C)
Only when infrastructure supports it.

---

# SAFE EXECUTION LOOP

Work in controlled batches:

**BUILD → RUN → TEST → INSPECT → FIX → VERIFY**

Test after each batch:
- Food mode
- Grocery mode
- Light mode
- Dark mode
- Small screen (360px)
- Large screen (430px)
- Success states
- Error states
- Empty states
- Poor network

Never make a large blind batch and test only at the end.

---

# REGRESSION TEST

After major changes verify:

```
HOME → SEARCH → LISTING → DETAIL → ADD → CART → CHECKOUT → PAYMENT → ORDER → TRACKING
```

Run for both FOOD + GROCERY.

---

# FINAL ACCEPTANCE CHECKLIST

## PRODUCT
- [ ] Existing app preserved — no unnecessary rebuild
- [ ] No unnecessary architecture rewrite
- [ ] Food remains in scope
- [ ] Grocery remains in scope
- [ ] No unrelated services
- [ ] No feature creep

## DISCOVERY
- [ ] Home hierarchy is strong
- [ ] Search is prominent and useful
- [ ] Discovery is relevant
- [ ] Reorder is fast

## FOOD
- [ ] Restaurant detail screen exists and works
- [ ] Menu browsing is fast
- [ ] Restaurant cards are scannable
- [ ] Food-specific states are handled
- [ ] Restaurant cart conflicts are clear

## GROCERY
- [ ] Grocery category grid works
- [ ] Product grid is efficient
- [ ] Quick add works
- [ ] Stock states are explicit
- [ ] Quantity changes are fast
- [ ] Buy Again works

## PURCHASE
- [ ] Cart updates immediately
- [ ] Final price is obvious (with Indian formatting)
- [ ] Checkout is short
- [ ] Address picker works
- [ ] Payment states are explicit
- [ ] Payment failure is recoverable
- [ ] Tracking is understandable

## MOBILE UX
- [ ] One-hand use considered
- [ ] Touch targets ≥ 44px everywhere
- [ ] Bottom navigation is clear
- [ ] Sticky cart works with theme
- [ ] Sheets have drag-to-dismiss
- [ ] Dialogs are purposeful with loading states
- [ ] Gestures are predictable
- [ ] Safe areas work
- [ ] Back navigation works

## VISUAL
- [ ] Typography consistent (tokens, not hardcoded)
- [ ] Spacing consistent (4px grid)
- [ ] Cards consistent
- [ ] Buttons consistent
- [ ] Icons consistent
- [ ] Light mode polished
- [ ] Dark mode polished (all components)
- [ ] Motion restrained
- [ ] Indian number formatting on all prices

## QUALITY
- [ ] Loading states complete (skeletons, not spinners)
- [ ] Empty states useful with actions
- [ ] Errors actionable with recovery
- [ ] Offline/poor network considered
- [ ] Accessibility improved (roles, labels, live regions)
- [ ] No `as any` type casts remaining
- [ ] No hardcoded colors (all theme tokens)
- [ ] No fake AI, fake ETA, fake stock, fake scarcity
- [ ] No deceptive pricing
- [ ] No competitor clone
- [ ] Final regression completed
- [ ] `pnpm verify` passes

---

# FINAL PRODUCT QUESTIONS

Before declaring complete:

1. Can a new user understand the app immediately?
2. Can a returning user reorder in seconds?
3. Can a food user discover and order without friction?
4. Can a grocery user build a basket quickly?
5. Can users understand the true cost before paying?
6. Can users recover from payment failure?
7. Can users recover from unavailable products?
8. Does the app remain usable on poor networks?
9. Can critical actions be comfortably used one-handed?
10. Does the experience feel coherent from Home → Order → Delivery?
11. Does the app feel fast?
12. Does it feel trustworthy?
13. Does it feel intentionally designed?

If any answer is **NO** — the work is not finished.

---

# FINAL DESIGN PRINCIPLE

Do not optimize for **MORE FEATURES**.

Optimize for **LESS FRICTION + BETTER DECISIONS**.

The user should feel:

> "This app understands what I need, shows me the right options, and makes ordering effortless."

The ideal experience is:

**OPEN → DISCOVER → ADD → PAY → TRACK**

with minimal unnecessary interaction.
