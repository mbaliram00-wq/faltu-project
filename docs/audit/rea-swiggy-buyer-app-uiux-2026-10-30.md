# REA: Swiggy Buyer App — Faltu UX, Journey & Parity Audit

**Date:** 2026-10-30  
**Repository baseline:** `master` at `e0ee2242ff940defd0a215e29d8bbdc63b79eb14`  
**Audit branch:** `audit/rea-swiggy-buyer-app-2026-10-30`  
**Scope:** Buyer-facing restaurant food delivery and grocery / quick commerce only.  
**Method:** Repository source inspection + current public Swiggy product documentation/listings + existing artifact/static REA evidence. No private Swiggy APIs, source code, credentials or runtime internals were accessed.

## 1. Executive assessment

Faltu already has a substantial buyer-mobile foundation. This is not a blank-screen redesign task. The mobile app has Food/Grocery mode switching, restaurant and product detail, store-scoped cart conflict handling, search/filtering, voice input, address selection, checkout, order tracking, COD/prepaid branches, offline cart mutation queueing, dark appearance, and a broad Maestro journey suite.

The most valuable next work is **trust, consistency and workflow completion**, not adding more promotional surfaces or speculative AI features.

### Top conclusions

1. **Keep the two-service information architecture.** Food and Grocery are clear primary modes. Do not add Dineout, table booking, train food, events, rides or unrelated services.
2. **Make money and cart changes completely explicit.** Checkout's visible payable total is derived from client subtotal, delivery-fee config and promo preview. Verify a server quote with version/expiry is the final authority and show any differences before payment.
3. **Close the end-to-end order-help loop.** Tracking already handles timeline, ETA basis, rider assignment/location, COD and delivery proof. The audit needs a verified path from an order exception to support, evidence submission, status updates and refund outcome.
4. **Treat localization claims carefully.** Hindi and Bhojpuri are available as locale choices in parts of buyer UX, but voice maps Bhojpuri to `hi-IN`; this is a compatibility fallback, not dedicated Bhojpuri recognition.
5. **Do a screen-reader and real-device verification pass.** The Maestro suite has accessibility assertions, but source-level labels and YAML tests do not prove TalkBack usability, touch-target behavior on low-end devices, or production network performance.

## 2. Evidence boundary

### Swiggy facts observed/documented

- Swiggy's corporate page describes Food as restaurant discovery, menu browsing, ordering, payment and delivery tracking; Instamart as grocery/household discovery fulfilled from dark stores and delivered by delivery partners. [Swiggy business overview](https://www.swiggy.com/corporate/our-business/).
- The Swiggy Google Play listing advertises Food + Instamart, restaurant discovery, grocery ordering, order status updates/ETA, late-night delivery, and multiple payment methods. [Swiggy Play listing](https://play.google.com/store/apps/details?gl=IN&hl=en-GB&id=in.swiggy.android).
- Swiggy's public beginner guide describes selecting dishes, customization, choosing saved/delivery addresses, payment, order status stages, and GPS tracking after rider pickup. [Swiggy ordering guide](https://blog.swiggy.com/food/a-beginners-guide-to-ordering-food-online/).
- The existing Faltu REA evidence ledger records static Android artifact observations including consumer app activities for address selection, Food menu/cart, Instamart PDP/shopping list, order details/tracking, payments, and support/chat surfaces. These are **artifact-presence observations**, not proof that each flow was exercised live.
- Existing static REA notes state that exact Swiggy ranking, pricing internals, ETA logic, substitution rules, refund timelines and backend state machines are unknown unless separately documented by an authorized public source.

### Faltu repository facts inspected

- Private repository: `mbaliram00-wq/faltu-project`; default branch `master`.
- Buyer app workspace: `apps/buyer-mobile`, Expo 54 / React Native 0.81.5 / React 19.1 / TypeScript 5.9; test command is Vitest and build command is TypeScript no-emit.
- Major code surfaces inspected:
  - Home: `src/screens/HomeScreen.tsx`
  - Search: `src/screens/SearchScreen.tsx`, `src/state/SearchContext.tsx`
  - Food menu: `src/screens/RestaurantDetailScreen.tsx`
  - Grocery PDP: `src/screens/ProductDetailScreen.tsx`
  - Cart: `src/screens/CartScreen.tsx`, `src/state/CartProvider.tsx`
  - Checkout: `src/screens/CheckoutScreen.tsx`
  - Tracking: `src/screens/OrderTrackingScreen.tsx`
  - Switching: `src/components/ServiceSwitcher.tsx`, `src/state/ServiceContext.tsx`
  - Voice: `src/voice/*`, `src/i18n/LocaleProvider.tsx`
  - Test journeys: `apps/buyer-mobile/.maestro/**`
- Existing Faltu source comments and controls show that product additions use cart-conflict handling; cross-store adds must not silently wipe the prior store cart.
- Search uses debounced cross-store search, recent queries, filters and a voice session. The voice session supports Hindi locale fallback; `bho` and `hi` both call the recognizer with `hi-IN`.
- Checkout requires a saved delivery pin and serviceability, supports UPI/card/COD selection, delivery and cooking instructions, no-cutlery preference, promo preview and rider tip. Client-visible totals are composed from subtotal, city fee and promo preview; authoritative server quote reconciliation must be proven in the transaction flow.
- Tracking polls every 20 seconds while active, stops at terminal states, reports the basis of ETA, and only displays a rider location when assignment/location data exists.
- Maestro includes auth, home, search, cart, food, grocery, payments, profile/settings, location, recovery and accessibility flows. The source tree alone does not establish that the complete suite passes on the latest branch/device.

### Inferences / unknowns

- Do not infer Swiggy's private services, algorithms, payloads, service boundaries, vendor contracts or internal payment architecture from activity names or public UI.
- A visual resemblance in an old third-party screenshot is not a current Swiggy design-system specification.
- No live Swiggy order was placed during this audit. No live current-version screen walkthrough was recorded.
- No local `pnpm`, Android build, emulator, or physical-device command was run by this GitHub connector.

## 3. Buyer journey comparison

| Journey | Swiggy observable/public pattern | Faltu source evidence | Assessment | Priority |
|---|---|---|---|---|
| First launch/auth | Phone-first onboarding is documented in current static REA; OTP path is public product expectation | `AuthScreen.tsx` phone + OTP; guest Home/Search/Cart; Orders/Profile gated | Good foundation; verify OTP resend/expiry, network recovery, session expiry and guest-to-signed-in cart continuity on device | P1 |
| Address/serviceability | Saved address, location selection and delivery availability gate fulfilment | Location bar/context, AddressPicker, serviceability in Home and Checkout | Verify city/block/locality selection for Bihar, pin correction, no-GPS and multiple saved addresses | P1 |
| Food discovery | Search/listing/cuisine/menu discovery; filter/sort surfaces | Food mode, cuisine rails, restaurant cards, food filters, RestaurantDetail/menu and category rail | Good baseline; verify ranking explanations are truthful and store open/closed/ETA freshness is visible | P2 |
| Grocery discovery | Category-led grocery browse, search and quick replenishment | Grocery mode, categories, Buy Again, value/popular shelves, product grid/PDP | Strong fit; avoid invented stock/savings and measure time-to-first-add on weak networks | P2 |
| Search | Search by restaurant/dish/product plus filtering | Debounced cross-store query, recent searches, store hits, price/stock/brand filters, search intent and voice | Good baseline; autocomplete and relevance are not established by current inspected code; test spelling/vernacular and query races | P1 |
| Item customization | Food customization, notes and add-on selections are visible in public material | RestaurantDetail and PDP add-ons; product variant and add-on reads | Verify required modifier groups, min/max selection, price recomputation, kitchen note and item unavailable path | P1 |
| Cart/store switch | Cart and checkout; Faltu research flags store switch as a known consumer pain point in public reviews | Cart conflict hook and confirmation dialog on cross-store add; cart queue and price-watch | Preserve this guard; require explicit item-loss/subtotal delta confirmation on every store replacement path | P0 |
| Checkout/fees | Address, bill, offers, payment method and final confirmation | Saved address, promo preview, city delivery fee, tip, COD/prepaid, instructions, biometric gate | P0: reconcile all client-visible charges with server-authoritative quote before payment; show handling/tax/surge only where actually charged and named |
| Payment failure/unknown | Payment and order completion followed by tracking; exact internal state machine unknown | Cart checkout state includes pending/confirming/failed/unknown; retry/error helpers | Good design intent; verify duplicate tap, app kill, UPI return deep-link, delayed webhook and ambiguous network response do not duplicate charge/order |
| Order tracking | Status stages, ETA and GPS rider tracking after pickup | Timeline, ETA range/basis, map, assignment/location polling, COD and delivery proof | Strong base; verify timestamp freshness, stale-location copy, cancel eligibility, call/chat/support escalation |
| Grocery substitutions/refunds | Swiggy public/static evidence supports grocery fulfilment, but exact substitute/refund UX unknown | Faltu backend substitution/returns exist; buyer UI must be validated end-to-end | P1: buyer consent for substitutions and per-line short/damaged/refund outcome must be first-class, not inferred from backend existence |
| Support/complaints | Public evidence shows in-app chat/support surfaces | Buyer Help, order help utilities, returns and support APIs | Verify accessible order-linked case creation, evidence upload, SLA state, escalation, refund ledger linkage and push updates |
| Repeat order/retention | Reorder, One membership and promotions are publicly marketed | Buy Again, reorder, offers, favorites and recent searches | Keep reorder; defer paid membership/referral until cohort repeat-rate and contribution-margin case exists |

## 4. Prioritized findings

### P0 — Checkout quote and payable amount must be server-authoritative

**Evidence:** `CheckoutScreen.tsx` calculates `toPayPaisa` using item subtotal, client city-fee configuration and promo preview. The actual checkout is called through `doCheckout`. The source inspected does not, by itself, prove that the displayed preview is bound to a server-issued quote ID, current stock/price version, expiry, or final payable response.

**Risk:** Buyer sees one amount and is charged another; promo or delivery fee drift; concurrent inventory/price changes; trust and chargeback risk.

**Required fix:**
- Introduce/use one server-authoritative checkout quote response with integer-paisa line amounts, discounts, taxes, delivery/handling/surge fees, tip, final payable, stock status, quote ID/version and expiry.
- Display the server quote. If it changes after cart review, show the exact delta and ask for confirmation before opening payment.
- Bind payment/order creation to that quote ID/version; server revalidates stock/price and idempotency key.
- Do not let the client calculate a final amount for the payment provider.
- Preserve COD and prepaid as separate supported paths; show COD restrictions only when backend says so.

**Acceptance:** Tests cover price increase/decrease, promo expiry, fee change, last-unit inventory race, quote expiry, repeated pay, delayed webhook, app restart, and captured amount mismatch. No payment starts from stale quote.

### P0 — Cart replacement and service switch must never silently destroy items

**Evidence:** Faltu PDP uses `useCartConflict` before cross-store adds. Existing REA gap matrix flags cart mutation transparency as a high-priority gap. The branch audit must verify every entry path, including reorder, Home quick-add, search result, deep link and service-mode switch.

**Risk:** Lost basket, unexpected total or wrong vertical/store.

**Required fix:**
- Centralize a cart compatibility decision for service mode/store identity.
- On conflict, show current store, incoming store, items that will be removed, old/new subtotal and whether the cart will be replaced.
- Require explicit Replace/Keep cart action; Cancel is the default.
- Handle reorder and deep-link add through the same gate.
- Keep offline pending mutations scoped to the original cart/store; never replay into a new store cart.

**Acceptance:** E2E verifies Food→Food different restaurant, Grocery→Grocery different dark store, Food↔Grocery, reorder-over-existing-cart, rapid double tap and offline reconnect. Cart contents and totals remain unchanged until confirmation.

### P1 — Buyer support and refund resolution need a single visible lifecycle

**Evidence:** Buyer has Help/Returns screens and APIs; tracking exposes delivery exceptions. This audit did not validate the complete user-facing lifecycle from complaint to final refund.

**Required fix:** Order-linked help topics, reason-specific evidence capture, case ID, status timeline, next-update expectation only when backed by SLA, refund line/amount/status, retry-safe image upload and escalation path. Avoid chatbot-only dead ends for missing items, wrong item, damaged/expired goods, rider no-show and payment charged/order missing.

**Acceptance:** Buyer can create/read an order-bound ticket; cannot access another buyer's ticket; uploaded media is private; partial-line refund amount matches refund ledger; push and screen refresh converge to one case state.

### P1 — Bihar-first localization must be real, not a language badge

**Evidence:** LocaleProvider persists a locale; voice maps Bhojpuri locale to Hindi `hi-IN` recognizer. Search can parse text intent locally. The inspected locale provider alone does not prove that every screen and error path is translated.

**Required fix:**
- Audit all buyer-visible strings across auth, address, food, grocery, cart, checkout, payment, tracking, support and notifications.
- Add Bhojpuri copy authored and reviewed by fluent speakers; keep Hindi fallback when a string has not been reviewed.
- Treat Hindi speech recognition as a fallback. Show the transcript for edit/confirmation; do not advertise native Bhojpuri recognition.
- Normalize common Romanized Hindi/Bhojpuri search terms, spelling variants, quantity units and local product names through an auditable dictionary or search synonyms; log aggregate intent, not raw sensitive speech content.
- Test numerals/currency in Indian grouping and screen-reader announcements.

**Acceptance:** Locale coverage report is complete; no untranslated key, overflow or clipped control in supported widths; Hindi/Bhojpuri search corpus passes precision/recall review; low-confidence speech never submits silently.

### P1 — Search relevance and listing quality need measurement

**Evidence:** SearchContext provides debounce, filters, recents, pagination and store results. The app also has local intent parsing and an AI suggestion seam. Source evidence does not establish a robust synonym/autocomplete/ranking system.

**Required fix:**
- Establish an offline Bihar search benchmark: product name/brand/local alias, category, misspelling, Hinglish, Hindi, Bhojpuri/Romanized variants, restaurant/dish/cuisine.
- Measure zero-result rate, add-to-cart conversion, time to first relevant result, search abandonment and pagination correctness.
- Use deterministic search fallback first; AI suggestions only after no useful exact/synonym results and never fabricate product availability or pricing.
- Keep filters selected, visible, resettable and reflected in results count.

**Acceptance:** Search corpus reviewed by local users; query race tests prove latest query wins; no duplicate result pages; analytics redact raw PII and do not log voice recordings.

### P1 — Delivery status and ETA must explain freshness and basis

**Evidence:** Tracking shows ETA range and whether it is rider-position or SLA based, polls while active, and clears rider state on terminal order statuses.

**Required fix:**
- Display “last updated” or stale indicator when location/events are delayed.
- Do not keep a stale rider marker moving or imply live GPS when location timestamp is old.
- Handle assignment pending, GPS permission/denial, rider location unavailable, network loss, map unavailable, delayed store acceptance, delivery exception and terminal status.
- Preserve server event timestamps and monotonic status progression; never move the displayed timeline backward.
- Link the current exception to help and eligible cancellation.

**Acceptance:** Simulate stale/missing/out-of-order events, permission denial, location dropout, terminal state and reconnect; map/ETA/copy remain truthful.

### P2 — Improve accessibility and low-end Android performance

**Evidence:** The app has semantic roles/labels and Maestro accessibility YAML. `apps/buyer-mobile/.maestro/run-all.sh` includes a large serialized suite. `expo-image`, memoized product cards and adaptive layout utilities exist.

**Required fix:**
- Verify TalkBack traversal, focus order, selected/disabled/busy states, live announcements, font scaling up to 1.3–1.5x, contrast, reduced motion and 48dp targets on physical devices.
- Use stable FlatList/SectionList keys, bounded images, cache policies and pagination; avoid eager loading hidden Food/Grocery feeds.
- Measure cold start, Home first content, search response, scroll frame drops, image bytes and memory on a low-end Android target and poor 4G/2G.
- Avoid adding animation libraries unless a measured interaction benefit justifies bundle/runtime cost.

**Acceptance:** Capture device/model/OS/build SHA; record performance baselines and TalkBack issues; run all buyer Maestro flows after changes.

### P2 — Home should prioritize task completion over promo inventory

**Evidence:** Home already uses mode-specific shelves, location/serviceability, search, categories, live order strip, Buy Again and value/popular shelves. Hero content is intentionally suppressed in empty/unserviceable states.

**Required fix:**
- First viewport should answer: what service is active, where delivery is going, when it can arrive, what can be bought now, and how to search.
- Keep promotion density bounded; offers should not displace search, category/reorder and availability.
- Do not promise delivery ETA when only city-level SLA is known; label estimates.
- Use location-relevant shelves and do not render empty store/product sections as generic advertisements.

**Acceptance:** Home first-screen usability test in one-hand reach and small Android display; compare time-to-search and time-to-first-add, not screenshot similarity.

### P3 — Defer membership and advanced AI until unit economics justify them

**Evidence:** Swiggy publicly advertises Swiggy One benefits; Faltu has promos, favorites and reorder foundations. Faltu's own roadmap marks membership as optional and mandate-gated.

**Recommendation:** Do not launch paid membership, gamified scratch cards, reels, or general-purpose AI assistant now. First instrument repeat frequency, delivery-fee burden, discount subsidy, contribution margin, support cost and retention. Test a simple free-delivery threshold or targeted coupon only where marginal order economics remain positive.

## 5. Design principles for Faltu

1. **Two clear services, one account/cart/order history.** Food and Grocery are the only visible service modes; retain separate cart/store context where fulfilment requires it.
2. **Truth before persuasion.** Prices, stock, ETA, discounts, serviceability, cancellation eligibility and refund states must be sourced from backend truth.
3. **Explicit consequences.** Cart replacement, substitution, price revision, fee changes, cancellation fee and payment retry require clear explanation before the irreversible action.
4. **Fast on modest devices.** Optimize list rendering, image loading, caching and first useful content; avoid decorative complexity.
5. **Local language at the task level.** Search and support must understand Hindi, Bhojpuri and common Romanized input; never translate only the home screen.
6. **Resilient by design.** Every core screen has loading, empty, error, offline, retry, stale-data and permission-denied states.
7. **Accessibility is a release criterion.** Semantic controls, labels, focus, contrast, text scale and non-color-only status must be tested.

## 6. Test and verification plan

### Unit/component
- Checkout quote arithmetic and quote-version acceptance.
- Cart replacement reducer and per-store offline queue isolation.
- Search language normalization and latest-query-wins.
- Voice permission denied, no-speech, low confidence, partial/final and cancellation.
- ETA freshness and monotonic event reducer.
- Support case ownership and partial refund rendering.
- Locale coverage and accessible name/role/state assertions.

### Integration/API
- Price/stock race between cart read and checkout.
- Promo and delivery fee expiry/change.
- Duplicate payment attempt, ambiguous PSP response, webhook replay and refund idempotency.
- Order-owner-only tracking, support ticket and media access.
- Location/serviceability change after cart creation.
- Substitution consent and partial-line refund ledger consistency.

### Maestro device journeys
1. Guest Food browse → restaurant menu → modifier → cart → sign-in → saved address → checkout → payment → tracking → delivered.
2. Guest Grocery browse → search → product variant → add quantity → stock becomes unavailable → substitution decision → checkout → track.
3. Food cart → add from another restaurant → inspect delta → cancel replacement → verify original basket unchanged → confirm replacement.
4. Grocery cart → switch address/block → serviceability changes → show correct retained/blocked state.
5. UPI pending → Android app background/kill → return deep link → status reconciliation → no duplicate order.
6. COD checkout → delivery proof/OTP → COD due/collected state.
7. Missing/wrong/damaged item → upload evidence → ticket → partial refund → resolution.
8. Voice Hindi/Bhojpuri locale → permission denied → type fallback; low confidence → transcript confirm before submit.
9. Offline Home/Search/Cart → retry/reconnect; cached data marked stale; no checkout while offline.
10. TalkBack and large font pass across Home, Search, PDP/menu, Cart, Checkout, Tracking and Help.

### Commands (run in local checkout or CI; not run by this audit)

```bash
pnpm --filter @faltu/buyer-mobile build
pnpm --filter @faltu/buyer-mobile test
apps/buyer-mobile/.maestro/run-all.sh
pnpm verify
pnpm test:integration
pnpm demo:e2e
```

Record commit SHA, Android device/OS, command, exit code and test artifact. A source review is not test execution.

## 7. Suggested implementation sequence

| Wave | Scope | Exit gate |
|---|---|---|
| 0 | Server-authoritative quote + cart replacement invariants | Quote and cart conflict race tests; money invariants |
| 1 | Payment recovery + address/serviceability state convergence | Duplicate/restart/webhook E2E |
| 2 | Order Help/refund lifecycle + grocery substitution consent | Buyer-support/refund integration E2E |
| 3 | Search/local language + i18n coverage | Bihar search corpus + translation report |
| 4 | Tracking freshness + a11y + low-end device pass | Physical-device evidence and Maestro |
| 5 | Home/reorder/performance polish | Measured improvement, no regression |
| 6 | Retention experiments | Positive incremental contribution margin before scale |

## 8. Explicit non-goals

- Dine-in, restaurant table booking, events, train food/IRCTC, travel/concierge, rides, social feed, broad marketplace or unrelated services.
- Swiggy private API or backend replication.
- Replacing Faltu's modular monolith or state architecture without profiling evidence.
- Paid membership, scratch cards, reels, referral rewards or AI chat as default roadmap items without a business case.

## 9. Public references

- Swiggy — Our Businesses: https://www.swiggy.com/corporate/our-business/
- Swiggy — Google Play listing: https://play.google.com/store/apps/details?gl=IN&hl=en-GB&id=in.swiggy.android
- Swiggy — Beginner's Guide to Ordering Food Online: https://blog.swiggy.com/food/a-beginners-guide-to-ordering-food-online/
- Swiggy — Instamart public catalog: https://www.swiggy.com/instamart
- Existing Faltu static REA evidence: `docs/research/swiggy-ecosystem/REA_EVIDENCE_LEDGER.md`
- Existing Faltu consumer research: `docs/research/swiggy-ecosystem/CONSUMER_EXPERIENCES.md`, `CUSTOMER_JOURNEYS.md`, `UX_BENCHMARK.md`, `FALTU_GAP_MATRIX.md`
