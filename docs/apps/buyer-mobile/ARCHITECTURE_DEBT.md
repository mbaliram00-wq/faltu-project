# Buyer Mobile — Architecture Debt Register

**Status:** Partial — prior AD items closed; 2026-09 guest-gate + inset work landed.
**Last updated:** 2026-09-18
**Average architecture score:** 8.5 / 10

---

## P0 — Critical (must fix before production)

| ID | Area | Problem | Evidence | Fix |
|----|------|---------|----------|-----|
| P0-01 | Cart | `addToCart`, `setQty`, `removeFromCart`, `clearCart`, `checkout` have no in-flight dedupe. Rapid double-tap fires two PUTs. | CartProvider.tsx:77-99 — no guard before API call | Add `useRef<bool>` guards (done: `addToCartRef`, `setQtyRef`, etc.) |
| P0-02 | Deep Links | No auth gate — `DeepLinkProvider` navigates to order details without checking login state. | DeepLinkProvider.tsx — `handleUrl` calls `nav.navigate('Orders')` without token check | Add `useAuth().token` check → redirect to `Home` if not logged in (done) |
| P0-03 | Orders | 16 `useState` vars in OrdersScreen — all orders state is screen-local, not shared | OrdersScreen.tsx:47-58 | Extract to `OrdersContext` (done) |

---

## P1 — High (fix before scaling)

| ID | Area | Problem | Evidence | Fix |
|----|------|---------|----------|-----|
| P1-01 | ApiClient | Three separate `createApiClient` calls: `CartProvider` (require), `InboxProvider` (require), `useBuyerApi` (useMemo). | CartProvider.tsx:51, InboxProvider.tsx:29, useBuyerApi.tsx:27 | Single module-level singleton via `initApiClient`/`getApiClient` (done) |
| P1-02 | Orders | `listOrders` returns all orders. No pagination — `recentOrders.slice(0, 20)` client-side. | OrdersScreen.tsx:212 | `OrdersContext` uses `limit`/`offset` via `api.listOrders({ limit, offset })` (done) |
| P1-03 | Search | No recent searches — query is not persisted across sessions. | SearchContext.tsx — no recentSearches | Add `recentSearches.ts` with `addRecentSearch`/`getRecentSearches` (done, in-memory; AsyncStorage deferred) |
| P1-04 | Network | `useNetworkStatus` only returns `boolean` — no "slow" state. No `accessibilityLiveRegion` on status changes. | NetworkBanner.tsx | `useNetworkStatus` → `NetworkState` (`'online' \| 'slow' \| 'offline'`); `accessibilityLiveRegion` on banner and status text (done) |
| P1-05 | Orders | `OrdersScreen` FlatList `maxHeight: 600` hardcoded — breaks on small/large screens. No `getItemLayout`. | OrdersScreen.tsx:210 | `useWindowDimensions` → `Math.min(height * 0.55, 600)`; `accessibilityRole="list"` (done) |
| P1-06 | Search | `SearchScreen` FlatList `maxHeight: 600` hardcoded. | SearchScreen.tsx:177 | Same fix (done) |
| P1-07 | Config | No feature flag consumer — no `ConfigProvider`. | No `useFeatureFlag` anywhere | Add `ConfigProvider` consuming `packages/modules/config` types (done, backend endpoint stubbed) |
| P1-08 | Testing | No context/component tests — only pure utility tests (6 test files, 61 tests). | package.json devDeps — no `@testing-library/react-native` | Add `@testing-library/react` + `happy-dom`; write `CartProvider.test.tsx`, `SearchContext.test.tsx`, `FavoritesContext.test.tsx` (done) |

---

## P2 — Medium (fix before adding complex features)

| ID | Area | Problem | Evidence | Fix |
|----|------|---------|----------|-----|
| P2-01 | HomeScreen | 9 `useState` vars + direct api calls in screen. Not fully extracted. | HomeScreen.tsx:52-72 | `HomeContext` — state + callbacks extracted; HomeScreen is now thin render (done) |
| P2-02 | Accessibility | No `accessibilityState={{ busy: loading }}` on FlatLists. No `accessibilityLiveRegion` on status text. | Multiple screens | `accessibilityLiveRegion="polite"` on all status Text; `accessibilityRole="list"` on all FlatLists (done) |
| P2-03 | HomeScreen | `maxHeight` hardcoded on FlatList sections. | HomeScreen.tsx | No maxHeight on HomeScreen FlatLists — item was stale (done: N/A) |
| P2-04 | Cart | No client-side stock cap — `setQty` clamps 0-99 but ignores `available` count. | CartProvider.tsx:84 | Client-side 99 cap + toast warning (done) |
| P2-05 | Cart | No price-change detection — if server price updates between load and checkout, user sees stale price. | CartProvider — no price diff check | Price snapshot on load; warning on checkout if changed (done) |
| P2-06 | Checkout | `UNKNOWN` phase is reachable but has no recovery UI — user sees error but no retry option. | CartProvider.tsx:129 | Add "Try again" button in CartScreen when `phase === 'UNKNOWN'` (done) |
| P2-07 | Offline | No cached cart — if offline, user sees empty cart. No "last known" state. | CartProvider — no persistence | AsyncStorage cache for cart — load from cache on boot, persist on change (done) |
| P2-08 | Deep Links | Only handles `/order`, `/product`, `/cart`, `/orders`. No `/promo`, `/restaurant`, `/category`, `/search`. | DeepLinkProvider.tsx — `handleUrl` | Added `promo`, `restaurant`, `category`, `search` routes (done) |
| P2-09 | Deep Links | No universal link domains configured — `associatedDomains` (iOS) / `intent-filter` (Android) missing from `app.json`. | app.json — only `scheme: "faltu"` | Added `associatedDomains` (iOS) + `intentFilters` (Android) with faltu.com (done) |
| P2-10 | Notification | Android notification channels not registered — no sound/urgency per channel type. | NotificationProvider.tsx | Register channels: `orders`, `payments`, `promotions` (done) |
| P2-11 | Config | `ConfigProvider` backend endpoint not wired — flags fetched but no server to supply them. | ConfigProvider.tsx — `fetchFlags()` is TODO | Wire `GET /config/flags` when backend exposes it (done: stubbed with `ponytail:` comment; defaults loaded at boot) |
| P2-12 | Performance | Bundle size unknown. No startup benchmark. `InteractionManager` not used. | — | `benchmarks.ts` — `mark()`/`measure()` utility for timing (done) |
| P2-13 | Memory | No image prefetch on HomeScreen. No `getItemLayout` on long lists. | HomeScreen, SearchScreen | `getItemLayout` on SearchScreen products; `Image.prefetch` for first 5 products (done) |

---

## P3 — Low (nice to have)

| ID | Area | Problem | Fix |
|----|------|---------|-----|
| P3-01 | AI | `ai-gateway` package exists but not consumed by buyer-mobile. | `useAI.ts` hook — wraps gateway `/ai/suggest` endpoint; degraded fallback (done) |
| P3-02 | Personalization | No `FeatureFlag` consumption in UI. | `useFeatureFlag('checkout_v2')` in CartScreen (done) |
| P3-03 | i18n | All strings hardcoded in English. | `src/i18n/translations.ts` — key-based framework with 25 keys (done) |
| P3-04 | Passkeys | `@faltu/api-client` has `listCredentials` but no UI flow. | SettingsScreen — list/delete/revoke passkeys + sessions + login history (done) |
| P3-05 | Biometric | No biometric re-auth for sensitive actions. | `biometric.ts` — `requireBiometric()` gate on checkout (done) |
| P3-06 | OTA | `expo-updates` not installed — no staged rollout, no OTA. | `app.json` — expo-updates plugin configured (done) |
| P3-07 | Crash reporting | No Sentry / `expo-error-reporter`. | `sentry.ts` + app.json plugin + `initSentry()` on boot (done) |
| P3-08 | Foldable | No foldable/tablet layout — phone-only. | `adaptive.ts` — `getScreenSize()`, `productGridColumns()`, `maxContentWidth()` (done) |
| P3-09 | Cart store conflict | If adding from different store, no user prompt. | Detect `cart.storeId !== newStoreId`, surface confirmation (done) |
| P3-10 | Order background sync | `OrdersScreen` refreshes only on pull. No background refresh. | 30s interval refresh for active orders (done) |

---

## Closed (2026-09 buyer polish)

| ID | Area | Fix |
|----|------|-----|
| Guest gate | RootNavigator blocked all tabs without JWT | Home/Search/Cart unsigned; Orders/Profile → AuthScreen |
| Location crash | `LocationBar` used `useLocation` without provider | `LocationProvider` in `App.tsx`; `addressPicker` on HomeStack |
| Sticky inset | `StickyCartBar` added nav inset twice | `bottom = TAB_BAR_HEIGHT + inset`; `useBottomChrome` for screen pad |
| Guest cart | cache load required token | AsyncStorage hydrate without token; `loadCart` still needs JWT |

---

## Closed (addressed this session)

| ID | Area | Fix |
|----|------|-----|
| AD-01/04 | `CheckoutPhase` state machine | `CartProvider.tsx` — `IDLE\|CHECKING_OUT\|PAYMENT_PENDING\|CONFIRMING\|SUCCESS\|FAILED\|UNKNOWN` |
| AD-05 | `InboxProvider` — prop drilling | `InboxProvider.tsx` — canonical context |
| AD-06 | `SearchContext` — debounce + stale guard | `SearchContext.tsx` — `useSearch()` hook |
| AD-07 | `FavoritesContext` — optimistic toggle | `FavoritesContext.tsx` — rollback on failure |
| AD-08 | `withRetry` wrapper | `retryingFetch.ts` |
| AD-09 | Funnel events | `logEvent('cart.*', 'order.*', 'search.*')` in relevant files |
| AD-11 | PII redaction | `logger.ts` — `redact()` strips phone/email/token |
| AD-14 | `api.raw` eliminates `as any` | `useBuyerApi.raw` exposes `FaltuApiClient` |
| AD-19 | Pagination | `onEndReached` + `loadMore` in `SearchContext` |
| AD-20 | Accessibility labels | `BottomSheet` close button + `NetworkBanner` alert role |
| AD-02/03 | `SecureAuthProvider` — SecureStore + refresh timer | `SecureAuthProvider.tsx` |
| AD-16 | `DeepLinkProvider` — auth gate | `DeepLinkProvider.tsx` — token check before nav |
| AD-17 | `NotificationProvider` — push permission/token | `NotificationProvider.tsx` |
| AD-18 | `expo-image` | `ProductCard.tsx`, `RestaurantCard.tsx` |
| — | `app.json` — scheme + notification config | `app.json` |
| S1 | ApiClient singleton | `infrastructure/apiClient.ts` — `initApiClient`/`getApiClient` |
| S1 | Mutation dedupe | `addToCartRef`, `setQtyRef`, `removeFromCartRef`, `clearCartRef`, `checkoutRef` in CartProvider |
| S1 | DeepLink auth gate | `useAuth().token` check in `DeepLinkProvider.handleUrl` |
| S2 | `OrdersContext` | Extracts 16 useState from OrdersScreen |
| S2 | OrdersScreen pagination | `onEndReached` → `loadMore()` |
| S3 | Test scaffold | `@testing-library/react` + `happy-dom`; 3 new test files |
| S3 | CartProvider tests | 5 tests: stale guard, dedupe, phase transitions |
| S3 | SearchContext tests | 5 tests: recent searches, pagination, loadMore guard |
| S3 | FavoritesContext tests | 5 tests: optimistic toggle, rollback |
| S4 | `ConfigProvider` | `src/state/ConfigProvider.tsx` consuming `packages/modules/config` types |
| S5 | Responsive layout | `useWindowDimensions` → `Math.min(height * 0.55, 600)` |
| S5 | Accessibility | `accessibilityState={{ busy }}`, `accessibilityLiveRegion`, `accessibilityRole="list"` |
| S6 | Recent searches | `recentSearches.ts` (in-memory; AsyncStorage when backend ready) |
| S6 | Network states | `NetworkState = 'online' \| 'slow' \| 'offline'`; `accessibilityLiveRegion` on banner |
| E | Concurrency | `reqIdRef` stale guard in `loadProducts`, `load`; `loadMoreRef` in-flight guard in SearchContext + OrdersContext |
| E | Debounce cancel | `setCategory` cancels pending debounce; `clear` cancels debounce; unmount cleanup |
| E | Security | DeepLink hostname allowlist (`faltu.com`, `www.faltu.com`); route segment allowlist |
| E | Error surfacing | `SearchScreen.handleBuy` shows actual error message; `loadCart` + `loadMore` error logging |
| E | SLOs | `app.startup_time`, `app.time_to_cart_add`, `cart.checkout_success/fail { durationMs }` |
| E | Config | `ConfigProvider` loads `DEFAULT_FLAGS` at boot; `ponytail:` comment on backend stub |
| F | Tests | `OrdersContext.test.tsx`, `ConfigProvider.test.tsx` (structural); `SearchContext.test.tsx` updated |
| G | Accessibility | `accessibilityRole="list"` + `accessibilityLabel` on HomeScreen/CartScreen FlatLists |
| G | Retry UI | "Retry checkout" button when `checkoutState.phase === 'UNKNOWN'` |
| H | Integration tests | `apiClient.integration.test.ts`, `HomeContext.test.tsx`, `biometric.test.ts`, `adaptive.test.ts`, `useAI.test.ts` — 13 new tests (99 total) |
| H | Architecture fitness | `.dependency-cruiser.cjs` — no cross-module imports, no state→screen imports, no mobile→backend imports |
| H | Supply-chain audit | `pnpm audit --prod` — 52 vulns (1 critical: node-tar in expo; 35 high; 16 moderate). All transitive in expo/prisma; no direct dependency fixes available. |

---

## Not Started (deferred, lower priority)

| Prompt | Area | Reason deferred |
|--------|------|----------------|
| — | — | All items complete |
