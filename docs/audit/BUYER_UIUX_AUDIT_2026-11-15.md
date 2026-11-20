# Buyer UI/UX Audit — 2026-11-15

**Status:** Historical — point-in-time read-only audit of revision `5bed8ab1` (branch `fix/opencode-agent-index-discovery-20261115`).
**Scope:** static code audit of the two live buyer surfaces — `apps/buyer-mobile` (Expo) and `apps/buyer-web` (Vite). No builds, no device/browser runs, no tests executed. `apps/buyer-app` is TS domain logic only (no UI).

**Verdict:** Both surfaces are partial but disciplined on money and stock honesty — no fabricated price/stock/rating/payment state found, integer paisa throughout. The recurring failure mode is **delivery-promise honesty**: both surfaces invent or overstate ETAs. `buyer-web` additionally has trust fabrications (random recommendations, wrong dietary badge) and a checkout that confirms against an estimate the buyer never sees verified. `buyer-mobile` is the stronger surface: one hard-rule violation vs the web's three P0s.

Severity: **P0** = violates hard repo rule / misleads on money·ETA·trust · **P1** = material gap in normal flows · **P2** = edge cases/polish.

---

## Cross-cutting (both surfaces)

| # | Finding | Sev | Evidence |
|---|---------|-----|----------|
| X-1 | Delivery promise fabricated/overstated: mobile falls back to literal `~30 min` when server sends no ETA; web hardcodes "10 min" tag on Grocery tab + meta description "10-minute delivery" | **P0** | mobile `OrderTrackingScreen.tsx:226`, `utils/trackingTimeline.ts:50`; web `ServiceModeToggle.tsx` (Grocery tag), `main.ts:2509`, `index.html:10` |
| X-2 | i18n largely absent: web has zero (all hardcoded English, `lang="en"` fixed, 13-locale doc target untouched); mobile declares en/hi/bho but trending chips, cart CTAs, empty states, toasts, errors are hardcoded English; Bhojpuri voice silently falls back to `hi-IN` | P1 | web: every string file, e.g. `main.ts`; mobile `HomeScreen.tsx:92-96`, `RestaurantDetailScreen.tsx:501-503`, `SearchScreen.tsx:144-145` |
| X-3 | Return-reason enums shown raw to buyer: web `<select>` shows lowercased codes; mobile Alert buttons show `DAMAGED/WRONG_ITEM/...` | P2 | web `OrderTrackingPage.tsx:211-214`; mobile `OrdersScreen.tsx:42,129-147` |
| X-4 | No runtime verification performed (no device/emulator, no browser session, no contrast measurement, no test execution) — everything above is static-inferred | — | see "Not verified" |

## `apps/buyer-mobile` — P0

- **P0-1 — Invented "~30 min" ETA when server sends none.** Tracking renders a literal fallback the backend never made, embedded into status text (`eta != null ? `${eta} min` : '~30 min'`). Fix: render "ETA not confirmed yet" or omit the row; add a test asserting no literal fallback. Evidence: `apps/buyer-mobile/src/screens/OrderTrackingScreen.tsx:226`, `apps/buyer-mobile/src/utils/trackingTimeline.ts:50`.

## `apps/buyer-mobile` — P1

- **P1-1 — AI suggestion rendered without AI disclosure.** Empty-search suggestion from `POST /ai/suggest` renders bare, no "AI-generated" marker (repo AI-disclosure rule). Fix: localized "AI suggestion — may be wrong" label; never let it assert price/stock/serviceability. Evidence: `SearchScreen.tsx:239-260,658-660`, `hooks/useAI.ts:24`.
- **P1-2 — Localization declared but unused.** See X-2. Fix: string-sweep in traffic order: Home → Cart/Checkout CTAs → errors/toasts/empty states.
- **P1-3 — Touch targets below the 48dp floor.** `MIN_TAP_TARGET = 48` exists (`theme/type.ts:17`) but bypassed: 36dp voice buttons `SearchScreen.tsx:781,789`, 36dp chip `ProductDetailScreen.tsx:698`, 40dp chips/inputs/retry `CheckoutScreen.tsx:698`, `CartScreen.tsx:611`, `SearchScreen.tsx:562`, 32dp reorder `HomeScreen.tsx:1154`. Fix: route stragglers through the constant.

## `apps/buyer-mobile` — P2

1. Notification tap drops order id — always goes to orders tab; documented `faltu://order/{orderId}` deep link unimplemented (`state/NotificationProvider.tsx:150-161`).
2. NetworkBanner is ping-only: 30s `GET /health`, `>3000ms` → "slow" conflates server load with user network; no NetInfo. Positive: skips fetch when backgrounded (`components/NetworkBanner.tsx:13-46`).
3. SecureAuth 1.5s hang guard permanently signs out despite valid session (`state/SecureAuthProvider.tsx:212-213`).
4. Auth legal line unlinked; `faltu.com` vs docs `faltu.app` domain mismatch (`AuthScreen.tsx:203-205`).
5. Background polling battery: 30s orders refresh on any tab with active orders (`state/OrdersContext.tsx:108-118`).
6. Hygiene: unused `qty` in `onDec`; `ProductTile` unmemoized vs memoized `RestaurantCard` (`SearchScreen.tsx:699-704`).

## `apps/buyer-web` — P0

1. **Hardcoded "10 min" delivery promise** on Grocery tab (duplicated vanilla `main.ts:2509`) + meta description. Fix: remove tag or render server SLA with "up to" wording, hide when unknown. Evidence: `ServiceModeToggle.tsx`, `main.ts:2509`, `index.html:10`.
2. **Fabricated recommendation signal.** "Frequently bought together" uses `coOccurrence: Math.floor(Math.random()*12)` presented as a co-purchase reason. Fix: require real server field or drop the rail (`main.ts:5989`).
3. **Food attribute fabrication.** "Non-vegetarian" badge rendered whenever `veg` is not true — unknown asserted as non-veg. React `ProductCard.tsx:53` does it correctly (positive-veg only). Fix: show nothing when unknown (`main.ts:5976`).

## `apps/buyer-web` — P1

1. **Checkout confirms against unverified client estimate.** `checkoutCartAndPay` itself is solid (two-tap quote→pay, expiry, recovery, idempotency) but `CheckoutPage.tsx` ConfirmStep/footer show `cartTotals()` — the local estimate — never the fetched quote's itemized bill; promo discount invisible. Buyer places an order against an amount they can't see verified. Fix: surface `activeCheckoutQuote.pricing` in ConfirmStep (`main.ts:1461-1600`, `CheckoutPage.tsx`, toast `main.ts:1511`).
2. **Cart understates totals.** `cartTotals()` prices lines via `products.find(...)?.pricePaisa ?? 0` instead of the line's own `unitPricePaisa` — a line missing from the current catalog array contributes ₹0 ("Pay ₹0 →" possible after cross-store search). Fix: price from `unitPricePaisa`, fall back to catalog join (`main.ts:1971-1978`, `CartPage.tsx:174`).
3. **Offline failure renders as empty state on Orders.** `loadOrders` catch sets `recentOrders = []`; page shows "Your next order starts here" with Browse CTA — network failure masquerades as no orders. Fix: keep last-confirmed list + error banner with Retry (`main.ts:937-939`, `OrderHistoryPage.tsx:34-40`).
4. **"Order not found" flash on tracking deep-link.** Not-found EmptyState renders while `trackOrder` is in flight; failure surfaces only as toast. Fix: loading state + inline failure with Retry (`OrderTrackingPage.tsx:130-136`, `main.ts:2354-2356`).
5. **Cancel has no confirmation and no pending state.** Direct `cancelOrder` calls; double-tap fires twice. Same for Address "Remove" and Reorder. Fix: confirm + busy (`showConfirm` pattern exists, `main.ts:652`; `OrderHistoryPage.tsx:69-76`, `OrderTrackingPage.tsx:223`, `AddressBookPage.tsx:174`).
6. **No 401/session-expiry recovery.** `friendlyError` maps 401 correctly but nothing signs out/redirects/retries; no route guards (client-side hiding is fine per policy — the expiry path just has no recovery). Fix: on 401 sign out + `/login?next=` (`lib/errors.ts:10`).
7. **ModalHost no focus management.** `role="dialog" aria-modal="true"` but no trap, no focus move on open, background stays tabbable. Vanilla twin traps. Fix: trap + restore + inert (`ModalHost.tsx`).
8. **HomePage "Retry" mislabeled.** Empty/error action calls `devLogin?.()` — a data-load failure "fixed" by dev login, which just errors in production. Fix: re-run `loadStores`/`loadProducts` (`HomePage.tsx:153-156,177-183`).
9. **Stale products under new store's header.** StoreDetail refetches but no per-fetch flag; prior store's items briefly addable to new store's cart. Fix: clear/flag on store change (pattern exists `main.ts:1063-1066`; `StoreDetailPage.tsx:27-31`).
10. **Raw `fetch` bypasses `@faltu/api-client`.** devLogin, logout, passkeys, `/auth/me`, `/health` hand-rolled; dead `return { confirmed: false }` at `main.ts:437-438` (`main.ts:560,585,759-845,6475,6368`; `packages/api-client/src/index.ts:3771-3777`).
11. **Unbacked absolute claims.** "24/7 support" + "Refund guaranteed" + flat `{slaMinutes} min delivery` in vanilla trust bar; no support surface on web. Fix: qualify or remove (`main.ts:1937-1948`).

## `apps/buyer-web` — P2

1. ItemDetailModal regressions vs vanilla twin: raw `API_BASE + img` (breaks absolute URLs; `lib/media.ts imgSrc` exists), hardcoded `₹{(p/100).toFixed(0)}` instead of `fmtPaisa`, drops veg/savings/badges/carousel, empty overlay shell for unknown product, literal `'buyer-web'` submitted as rating comment (`ModalHost.tsx:130,141-143,116,186`, `main.ts:6106`).
2. Vanilla dead weight in bundle: unreachable full render tree + invented `prepMin = s.prepMinutes || 25`; `HomePage.tsx:11` statically imports `categoryIcon` from `'../main'` so the 202KB chunk ships with the first route (`main.ts:2546`; dist 211KB+202KB+54.6KB uncompressed).
3. Per-line price absent in React CartPage; unknown product shows id slice `Item a1b2c3d4` (`CartPage.tsx:126-166`).
4. A11y details: combobox lacks `aria-activedescendant`; mic failure silent + `en-IN` only; `role=tablist` without tabpanels; React Stepper missing `aria-live` its vanilla twin has; offline banner no `role="status"`. Positives: skip link, landmarks, labels, focus-visible, 44px targets (`SearchAutocomplete.tsx:139-153,113-130`; `ServiceModeToggle.tsx`; `main.ts:6137,6523-6529`; `style.css:128,400-459,4946`).
5. Theme logic duplicated (can fight/flicker); two theme-colors `#0f766e` vs `#059669` (`main.ts:107-122`, `ThemeProvider.tsx`, `index.html`, dist manifest).
6. Mobile nav drops Orders/Account (<769px) — Orders only via footer (`style.css:4733`).
7. Config: `API_BASE` default `localhost:3000` used directly bypassing the `/api` proxy in 4 places; `VITE_GOOGLE_MAPS_API_KEY` Maps script at import time — referrer restriction unverified; no PWA service worker (`main.ts:6430-6453`).
8. Copy: `statusLabel`/`trackable` miss `PACKING` (shows raw); RestaurantCard ETA falls back to `slaMinutes` (a cap shown as ETA); `friendlyError` passes unknown server messages through (`lib/labels.ts`, `OrderHistoryPage.tsx:48`, `RestaurantCard.tsx:15`, `lib/errors.ts`).

## Route/journey coverage (web)

Live: `/`, `/search` (+voice/intent/filters/URL), `/store/:storeId`, `/cart`, `/checkout` (address→offer→payment→confirm), `/orders`, `/orders/:orderId`, `/addresses`, `/login` (OTP). Missing: **Profile** (sessions/passkeys live only in unreachable vanilla view), **Support**, **Returns list**, **Product detail page** (modal only, not deep-linkable), no 404 (catch-all renders HomePage).

## Verified strengths (do not regress)

- **Money:** integer paisa everywhere, display-boundary conversion (`fmtPaisa`/`formatPaisa`); no float money on either surface (ADR-005).
- **Mobile:** quote-authoritative checkout; "never faked" product-detail discipline; stale-menu warning as `accessibilityRole="alert"` + adds paused + retry; server-stock blockers; duplicate-submit guards; idempotent offline cart queue; error ≠ empty; reduce-motion skeletons; complete journeys (auth incl. gated dev login, Food|Grocery, voice search, cross-store cart conflict, serviceability gate, tracking poll stopping at terminal, ETA range/basis, rider map fallback, delivery proof, COD, cancel/return/rate/tip/reorder, settings).
- **Web:** two-tap quote→pay with re-review + idempotency; stock-trim re-review gate; address gate with Retry; honest ETA provenance labels in tracking ("rider position not available yet", "straight-line estimate"); OSM map fallback without SDK; stale-request counters on all list loads; optimistic cart with rollback; sponsored items labeled; ratings only when server provides; `safeNextPath` open-redirect guard; HttpOnly cookie + CSRF; footer disclaimer "Availability and delivery times depend on your location and store".
- Docs `docs/apps/buyer-app.md` verified accurate against source (live/target split confirmed; chatbot, TanStack, Firebase Auth, voice cart/checkout correctly listed as not shipped).

## Recommended next steps (ordered)

1. Fix X-1 + web P0-1..3 (small, mechanical; each one-line to one-component).
2. Web P1-1/P1-2 (checkout quote display + cart line pricing) — money-visibility bugs.
3. Web P1-3/P1-5/P1-6 (offline orders, cancel confirm, 401 recovery).
4. Mobile P1-1 AI disclosure + P1-3 touch-target sweep.
5. i18n sweep X-2 (traffic order: Home → cart/checkout CTAs → errors).
6. Device verification (Maestro) + browser session + contrast audit for anything promoted above P2; then re-run `pnpm verify`.

## Not verified (both audits)

- No emulator/device run, screenshots, build/typecheck, or test execution (29 web test files + mobile Vitest/Maestro exist; presence ≠ passing).
- No keyboard/screen-reader session; contrast taken from tokens, not measured; no WCAG claim.
- Server-side behavior client-inferred only: quote revalidation, `AUTH_DEV_LOGIN` gating, mock-PSP production rejection, WS reconnect, 401 envelope shape, OTP CSRF headers.
- Mobile unaudited surfaces: `ProductCard.tsx`, `BillSummary.tsx`, `FiltersSheet.tsx`, `DialogModal.tsx`, `ToastContainer.tsx`, `HeroBanner.tsx`, Help/AddressPicker/StoreDetail/OrderDetail/Privacy/Returns/Offers/Favorites/Notifications screens, `CartProvider.tsx` internals, voice adapter, biometric, retryingFetch; hi/bho dictionary completeness.
- Web unaudited: Google Maps key restrictions, prod CORS, compression serving, every vanilla-only view.
- Line numbers spot-checked for headline findings only.
