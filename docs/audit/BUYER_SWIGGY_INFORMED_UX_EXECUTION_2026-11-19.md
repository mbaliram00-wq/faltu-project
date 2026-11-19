# Buyer UI/UX Engineering Execution — Evidence and Change Log

**Date:** 19 November 2026  
**Repository:** `mbaliram00-wq/faltu-project` (private)  
**Branch:** `feat/buyer-swiggy-informed-ux-20261119`  
**PR:** https://github.com/mbaliram00-wq/faltu-project/pull/283  
**Release state:** Draft; not merged; build/test/device verification is not confirmed.

## Baseline and constraints

- Native buyer app: `apps/buyer-mobile`; Buyer Web: `apps/buyer-web`.
- Current native app stack in its manifest: Expo ~58.0.25, React Native 0.88.1, React 19.3.1, TypeScript ~6.0.3, Vitest ~4.1.10.
- The latest source comparison before this documentation update was 218 commits ahead of `master`, 0 behind, with 85 changed files. The branch includes the earlier Swiggy-informed UX research/contract, the initial implementation and this follow-on tranche.
- All code changes were made through the connected GitHub repository tools. This session did not have an executable checkout/terminal, Android emulator, browser session or physical-device session. A connector file write and an authored regression test are not evidence of a passing build or test.

## Scope decisions

Faltu remains limited to Food Delivery and Grocery / Quick Commerce. Public Swiggy material was used as inspiration for observable discovery, search, menu/catalog, cart, checkout, tracking and reliability patterns; no proprietary Swiggy code, internal systems, design files or private operational data were accessed.

Verified research inputs previously recorded in `docs/research/BUYER_SWIGGY_INFORMED_UX_CONTRACT_2026-11-19.md` include Swiggy's public business overview and an Apple Developer interview dated 1 September 2026. Those sources inform the benchmark, not an assumption about Swiggy's internal implementation.

## Implemented source changes

### Discovery and service selection

- Food/Grocery service labels, location state, Home discovery and Search/voice recovery copy use the existing native locale provider.
- Search accurately discloses that Bhojpuri speech currently falls back to Hindi (India) recognition on the device and asks the buyer to review the transcript. It does not claim a Bhojpuri ASR model.
- Home restaurant directory initially renders eight entries and provides an accessible expand/collapse action. This bounds the initial directory rendering; it is not a full FlatList/virtualization refactor of the whole Home screen.
- LocationBar now checks both latitude and longitude for nullability, so coordinate zero is not mistaken for a missing fix.
- Category Grid, Order Success, Address Picker and Edit Profile now use the locale provider for key headings, validation, accessibility labels, recovery and next actions.
- Shared Screen Header, Empty State and Filters Sheet controls use the selected locale. Filter sort, price presets, stock preference, brand heading, reset/apply actions and filtered-empty recovery have translated labels.

### Cart, checkout and post-order trust

- Cart stock checking is tied to the current store and product quantities and distinguishes idle, checking, verified and error. Failed or stale checks cannot fall back to catalog availability and present it as verified. Unknown stock is shown with a retry action; server quote/checkout remains authoritative.
- Checkout quote expiry/failure and address verification remain explicit and retryable. The disabled CTA no longer labels itself “Refresh total” when the actual retry action is elsewhere.
- HomeContext distinguishes an unavailable recent-order history read from a confirmed empty response and retains the last confirmed history on read failure.
- Newly created or updated orders remain visible until the history endpoint includes them, reducing the chance that an eventually consistent empty response hides a just-created order.
- Grocery Store Detail uses a latest-request-wins fence, preventing slower prior catalog queries or stale failures from replacing the active query/store result.
- Orders and Order Detail now source return reason choices from the shared API `RETURN_REASON_CODES` enum. Both dialogs include the full supported set, including underweight and missing items.
- Order, payment, return and delivery status labels use locale-aware formatting with a readable fallback for a newer server enum that has no translation yet.

### Notifications, account and settings

- Favourites, Notifications inbox, Notification Settings, quiet hours, theme/language selection and Settings support/account rows now consume the locale provider.
- Notification OS permission is still distinguished from account-level channel preferences; channel status and quiet-hour choices have translated labels.
- Settings language/appearance rows keep stable test IDs independent of the displayed locale and announce the correct choice context.

### Tracking and returns

- Tracking headline/status, timeline step labels, relative freshness, rider vehicle type, ETA basis, progress state and timestamp formatting use the selected locale.
- Return reason labels across Orders, Order Detail, Returns and Buyer Web Tracking are mapped from the shared API codes rather than rendering raw enum values.

### Buyer Web

Buyer Web already had an independent EN/HI/Bho `LocaleProvider` wired through its major routes; a second provider was not introduced. This tranche localizes the remaining identified seams:
- Home time-of-day greeting/subtitle and reorder accessibility copy.
- Search retry action.
- Cart availability, stock-update error and item-removal feedback.
- Tracking relative freshness, ETA window, rider distance and supported return reasons.
- Duplicate locale dictionary properties were removed rather than shadowed by new definitions.

## Localization coverage audit

A source-level inventory confirmed that all **24/24** native buyer screen components import/use the existing locale provider. This verifies provider wiring, not that every last literal, backend string or dynamic server message across every screen has been translated.

The latest dictionary audit found:
- Native buyer: **712 unique keys** in each of EN, HI and Bhojpuri; no duplicate properties and identical key sets.
- Buyer Web: **216 unique keys** in each of EN, HI and Bhojpuri; no duplicate properties and identical key sets.

Bhojpuri copy is machine-drafted and requires review by a native speaker. Hindi-recognizer fallback is not Bhojpuri-specific speech recognition. Server-owned merchant names, product/category values, addresses, identifiers and raw actionable API error details are not translated as arbitrary UI copy.

## Tests authored or updated (not confirmed passing)

Native buyer:
- `apps/buyer-mobile/src/i18n/account.test.ts`
- `apps/buyer-mobile/src/state/ServiceContext.test.tsx`
- `apps/buyer-mobile/src/state/HomeContext.test.tsx`
- `apps/buyer-mobile/src/screens/HomeScreen.layout.test.tsx`
- `apps/buyer-mobile/src/screens/SearchScreen.voice.test.ts`
- `apps/buyer-mobile/src/screens/CartScreen.stock.test.ts`
- `apps/buyer-mobile/src/screens/CheckoutScreen.quote-recovery.test.ts`
- `apps/buyer-mobile/src/screens/StoreDetailScreen.menu-ordering.test.ts`
- `apps/buyer-mobile/src/screens/BuyerAuxiliaryScreens.locale.test.ts`
- `apps/buyer-mobile/src/screens/BuyerRemainingScreens.locale.test.ts`
- `apps/buyer-mobile/src/screens/BuyerReturnReasons.contract.test.ts`
- `apps/buyer-mobile/src/utils/statusLabel.test.ts`
- `apps/buyer-mobile/src/components/TrackingTimelineView.test.ts`
- `apps/buyer-mobile/src/utils/liveOrderStrip.test.ts`
- Updated Category Grid localization source contract and i18n key assertions.

Buyer Web:
- `apps/buyer-web/src/components/ui/LocaleProvider.test.ts`

These tests cover source contracts, locale dictionary parity, localized copy, request ordering, order history eventual consistency, stock uncertainty, quote retry, shared API return codes, status fallback and tracking copy. They were authored/updated but were not executed in a working local test runner during this session.

## Preserved fixes

Existing integrated behavior was reviewed and left intact:
- A single checkout destination resolver; no substitution of an arbitrary saved pin for the selected GPS location.
- Cross-store Favourites rows.
- Store Detail placeholder image guard.
- Server-first saved-address activation feedback.
- Existing server-owned quote, price, stock and serviceability authority.


## Remaining-priority execution update — 19 November 2026

### Global buyer-search outlet eligibility retry

The exact-pin eligibility implementation was already present in PR #283. This follow-on closes the missing user recovery action:

- Added `retryOutletAvailability()` to SearchContext. It increments only the exact-pin eligibility retry epoch and does not call `searchGlobal` again.
- SearchScreen derives whether any currently displayed store/product has an unknown exact-pin eligibility result and shows an accessible, localized `Retry delivery check` action.
- The action is hidden without a delivery pin and while eligibility is checking. Unknown remains distinct from confirmed unavailable. Product quick-add remains disabled until its exact outlet is confirmed available.
- English, Hindi and Bhojpuri retry copy was added to the existing dictionaries.
- Added SearchContext concurrency coverage proving retry rechecks the outlet without another catalogue search, plus SearchScreen source-contract coverage for the visible retry.

Changed paths:
- `apps/buyer-mobile/src/state/SearchContext.tsx`
- `apps/buyer-mobile/src/screens/SearchScreen.tsx`
- `apps/buyer-mobile/src/i18n/account.ts`
- `apps/buyer-mobile/src/state/SearchContext.concurrency.test.ts`
- `apps/buyer-mobile/src/screens/SearchScreen.serviceability.test.ts`

This implements the UI recovery seam in issue #199, but issue #199 must remain open until typecheck/tests and device/browser serviceability scenarios actually pass.

### API reachability and manual retry

The previous `offline` state conflated a failed Faltu `/health` request with device connectivity. The probe cannot tell whether the device is offline, DNS/TLS failed, or the API is unavailable. The result type is now `api_unreachable`, while `slow` and `online` remain separate.

- NetworkBanner copy now identifies Faltu API reachability and does not claim that device internet is definitely offline.
- Slow and unreachable banners have a localized manual Retry action.
- AppShell increments a retry token so the bounded health probe runs again immediately.
- Product Detail's network-dependent recovery state was updated to the new enum.
- Added NetworkBanner tests for the unreachable message, Retry action and slow-state distinction; updated networkProbe tests for the new result value.
- Added English, Hindi and Bhojpuri messages for slow API, unreachable API and Retry.

Changed paths:
- `apps/buyer-mobile/src/infrastructure/networkProbe.ts`
- `apps/buyer-mobile/src/infrastructure/networkProbe.test.ts`
- `apps/buyer-mobile/src/components/NetworkBanner.tsx`
- `apps/buyer-mobile/src/components/NetworkBanner.test.tsx`
- `apps/buyer-mobile/App.tsx`
- `apps/buyer-mobile/src/screens/ProductDetailScreen.tsx`
- `apps/buyer-mobile/src/i18n/account.ts`

**Not implemented:** true device-offline detection. The buyer-mobile package and workspace lockfile do not currently contain Expo Network or NetInfo. Selecting and validating a native dependency is still a product/engineering decision; this change deliberately avoids pretending the API health probe can diagnose device connectivity.

### Why long-list virtualization was not changed

Search already uses FlatList and Grocery Store Detail uses SectionList. Home still uses a ScrollView with nested shelves and a bounded initial restaurant list. A wide rewrite without baseline frame/memory measurements would be speculative and could regress layout, sticky cart behavior or nested scrolling. Next step is low-end Android profiling with realistic catalog sizes, then narrowly tune the measured hot path.

### Tests added or updated in this follow-on

- `apps/buyer-mobile/src/state/SearchContext.concurrency.test.ts`: targeted outlet retry with no extra catalogue search.
- `apps/buyer-mobile/src/screens/SearchScreen.serviceability.test.ts`: visible retry affordance contract.
- `apps/buyer-mobile/src/infrastructure/networkProbe.test.ts`: explicit API-unreachable state.
- `apps/buyer-mobile/src/components/NetworkBanner.test.tsx`: retry interaction and separate slow/unreachable copy.

Tests are authored, not confirmed passing. No local pnpm/Vitest/TypeScript/ESLint/Gradle/Maestro/browser command was run in this connector session.

### Current verification boundary

The source head `97c18109f0e090d39fdc25dbd3b2bf8e25901ea5` triggered:
- CI [44481978319](https://github.com/mbaliram00-wq/faltu-project/actions/runs/44481978319)
- Security [44481978331](https://github.com/mbaliram00-wq/faltu-project/actions/runs/44481978331)
- Mobile CI [44481978323](https://github.com/mbaliram00-wq/faltu-project/actions/runs/44481978323)

These workflows report failure. Representative Gate, Integration, Buyer Mobile typecheck/test, Buyer Android build and Production dependency audit jobs return empty step arrays; fetching logs returns GitHub `BlobNotFound`. No repository command execution is evidenced. This matches the established repository-wide runner-allocation issue #54, not a proven source-level command failure and not a passing check.

Physical Moto device, Android emulator, TalkBack, large-font screenshots, low-end memory/frame profiling and Buyer Web browser QA were not accessible in this GitHub connector session. They remain release gates.

## Verification and CI evidence

The latest Actions runs inspected for the current branch head `3823e59ff220dae63245f83aecf6f3b5ee72f456` were:
- [Security — run 44458632715](https://github.com/mbaliram00-wq/faltu-project/actions/runs/44458632715)
- [Mobile CI — run 44458632713](https://github.com/mbaliram00-wq/faltu-project/actions/runs/44458632713)
- [CI — run 44458632712](https://github.com/mbaliram00-wq/faltu-project/actions/runs/44458632712)

GitHub reports these runs as failed. The buyer typecheck/test and buyer Android build jobs expose `steps: null` and `logs_url: null`; a log fetch returns `BlobNotFound`. Their step-list API returns an empty list. Security and aggregate jobs have the same absence of step/log evidence. Consequently:
- These runs are **not passing checks**.
- They also do not reveal an executed command failure or a source-level diagnosis.
- No TypeScript, Vitest, ESLint, Expo export, Gradle, Maestro or browser command was executed directly in this session.
- Do not merge based on this evidence.

Required verification when a working runner/checkout is available:
```bash
pnpm --filter @faltu/buyer-mobile build
pnpm --filter @faltu/buyer-mobile test
pnpm --filter @faltu/buyer-mobile test:tsx
pnpm --filter @faltu/buyer-web build
pnpm --filter @faltu/buyer-web test
pnpm exec eslint apps/buyer-mobile
```

Then verify on a low-end Android device and browser:
- Food and Grocery end-to-end order paths.
- Fresh GPS vs saved destination; GPS denied/timeout; out-of-zone and unknown serviceability.
- Stock changes, price changes, quote expiry, promo rejection, payment pending/failure and retry.
- Search stale responses, voice permissions, Hindi fallback review, offline retry and locale switching.
- Order-history propagation, tracking stale/late/unassigned states and notification deep links.
- TalkBack, 200% text scale, 360dp viewport, keyboard/IME behavior, light/dark themes and long catalogs.
- Fresh physical-device screenshots and performance/memory profiling.

## Remaining release work

- Execute the committed native and web tests/builds on a functioning runner; investigate the workflow infrastructure/log issue before relying on Actions status.
- Native-speaker review of Bhojpuri text and a product decision for future Maithili/Urdu coverage; do not claim those languages without complete catalogs and QA.
- A systematic sweep of all remaining minor literals and dynamic copy; 24/24 provider wiring is not a claim that 100% of screen copy is localized.
- Buyer Web visual/responsive QA across all routes; the web changes in this tranche address identified copy seams, not a full visual redesign.
- Low-end Android screenshots, TalkBack/font scaling, long-menu performance, device offline/permission testing and full Food/Grocery transaction matrix.
- Full native Home/catalog virtualization and measured performance work remain separate from the current eight-row initial restaurant cap.

### Grocery Home directory density and store metadata — 19 November 2026

- The initial Grocery Home directory now renders at most eight store entries in the existing compact media-left `RestaurantCard` layout. An accessible, localized expand/collapse action exposes the rest of the already-fetched `/stores` directory without adding an endpoint or changing catalog eligibility.
- The total listed count remains based on the full response. Store cards still enter Store Detail, where store-scoped serviceability is checked for the selected pin. The directory is still global and is not described as nearby or deliverable.
- Removed the shared card's generic `NEW` fallback when rating metadata is missing or zero. Missing rating data does not establish that a store is new; verified ratings remain visible.
- Added source-contract regression assertions in `HomeScreen.layout.test.tsx` and `RestaurantCard.test.ts`. English, Hindi and Bhojpuri labels were added to the existing locale dictionary; the existing key-parity test should cover consistency when executed.
- These tests are authored, **not run**. No Home performance claim is made, no full-list virtualization was introduced, and expanded lists still need profiling on a low-memory Android device.

### Buyer Web global-search paging — 19 November 2026

- Buyer Web global search previously called the existing cross-store endpoint without `limit`/`offset` and rendered the returned product array in one grid pass. It now requests **20 products** initially and appends server-ranked pages only after an explicit buyer action.
- The backend's existing `total` is preserved as the count after current filters. The page announces `Showing N of M`; no client-side total or ranking is invented.
- The append path has an independent request generation. A replacement query/filter/mode invalidates a stale append, but a page request does not increment the primary search generation or accidentally invalidate pending serviceability checks for the active query.
- Append results are deduplicated by product ID. A failed append leaves the existing result set in place and offers a localized retry; it does not turn the page into an empty-result state or automatically loop.
- Added Buyer Web regression contracts in `search-query-state.test.ts` for bounded first page, exact total, append request fencing and append failure/retry. Added locale assertions in `LocaleProvider.test.ts`. English, Hindi and Bhojpuri dictionaries currently have 227 unique keys each, no duplicate keys, and equal key sets (static source audit only).
- Updated `docs/apps/buyer-search.md` with the paging contract and limitations.

**Verification boundary:** tests are authored, not executed. No browser session, bundle build, Lighthouse/trace, network-throttling run, accessibility tree, keyboard-only check or screen-reader check was available through the GitHub connector. This implementation bounds the first response/initial DOM list; no measured improvement in render time, memory, conversion or scroll performance is claimed.

### Buyer Web Home catalog rendering budget — 19 November 2026

- The root Home route now requests at most 20 store-catalog products from the existing `searchCatalog` endpoint. The limit is applied only when the browser path is `/`; Store Detail retains its existing full-menu read because its menu search/filter currently operates over that loaded catalog.
- Grocery Home renders at most 12 product cards and exposes a localized **Search all products** link when the fetched preview contains more than 12. The link enters the existing cross-store Search experience rather than pretending the first 12 are the complete catalog.
- This bounds the cold Home response to 20 catalog rows and the Home product-card DOM to 12. It does not virtualize Store Detail, alter ranking, or claim a measured frame/memory improvement.
- Added `HomePage.catalog-bound.test.ts` source-contract coverage and locale assertions for English, Hindi and Bhojpuri. These tests are authored, **not executed**.

### Food Home repeat ordering — 19 November 2026

- Food Home now presents a horizontally browsable shelf of up to five completed restaurant orders, instead of exposing only the latest order as the Home repeat-order entry point.
- Eligibility is conservative: the order's store must still be identifiable as a restaurant from its non-empty `Store.cuisine` marker; the order must be `DELIVERED`, `SETTLEMENT_PENDING` or `SETTLED`; and it must contain at least one order line. The server-returned history order is preserved.
- Each card reorders its exact source order. A non-empty current cart triggers an explicit localized replacement confirmation. The existing CartProvider path preserves buyer/account isolation, rejects reorder while offline cart mutations remain queued, and synchronizes the resulting cart into client state.
- The existing quote/checkout remains authoritative for current item prices, stock and outlet serviceability. The Home shelf does not claim old items are still available. Orders from stores no longer in the current directory remain accessible in Orders history.
- Added pure selector unit coverage in `apps/buyer-mobile/src/utils/foodHome.test.ts` and a Home rendering contract in `HomeScreen.layout.test.tsx`. These tests are authored, **not run**; the repository Actions runner issue #54 remains unresolved.

### Buyer feature architecture decisions — 19 November 2026

- Added `docs/architecture/BUYER_MULTI_RESTAURANT_CHECKOUT_AND_GROCERY_LISTS.md` with implementation boundaries and acceptance criteria for both requested features.
- Repository evidence: cart contract stores one `storeId`; add-item rejects a different store; checkout quote and checkout operate on that cart; Order requires one storeId; payment checkout is tied to one orderId and amount; favorites use a 90-day Redis key with process-memory fallback. Therefore favorites are not durable named lists, and relaxing the cart guard would be unsafe.
- Named grocery lists are specified for PostgreSQL persistence, buyer-scoped authorization, optimistic concurrency, soft catalog references, per-store grouping and explicit selected-store add-to-cart. This document is a design, **not an implementation**.
- Multi-restaurant checkout is specified as a parent CheckoutGroup with independently fulfilled child Orders and one aggregate payment/allocation ledger. COD is excluded from v1. Finance, Ops, Security and Legal release gates are mandatory. This document does not enable multi-store checkout.
- No schema, API, mobile UI, payment or dispatch behavior was changed for these two features in this tranche. They require separate implementation and verification rather than a UI-only shortcut.

## Release decision

**Keep PR #283 in draft.** Source implementation and regression tests are committed, but build/test execution and device/browser verification are not confirmed. Do not merge until the CI execution/log problem is resolved and the required checks pass.
