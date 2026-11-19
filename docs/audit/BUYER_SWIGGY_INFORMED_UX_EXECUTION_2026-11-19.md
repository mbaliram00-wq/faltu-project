# Buyer UI/UX Implementation — Evidence and Change Log

**Branch:** `feat/buyer-swiggy-informed-ux-20261119`  
**Date:** 19 November 2026  
**Status:** Partial native buyer implementation committed; tests authored; CI execution not verified.

## Repository and access

- Repository: `mbaliram00-wq/faltu-project` (private)
- Default branch: `master`
- GitHub connection permission: admin/push verified
- Work isolated on `feat/buyer-swiggy-informed-ux-20261119`
- Draft PR: https://github.com/mbaliram00-wq/faltu-project/pull/283
- No buyer-specific open implementation PR was present when the branch was created.

## Baseline

- Native buyer app: `apps/buyer-mobile`
- Buyer web app: `apps/buyer-web`
- Native buyer stack from the current manifest: Expo ~58.0.25, React Native 0.88.1, React 19.3.1, TypeScript ~6.0.3, Vitest ~4.1.10.
- Native navigation previously inventoried at 24 screens; web inventory 9 routes.
- Native theme and locale providers are distinct runtime systems; the design-system document is a design reference, not a runtime contract.

## Public Swiggy research

Verified facts:
- Swiggy public business overview describes Food discovery, menus, ordering, payment and tracking; Instamart describes grocery/household shopping and dark-store fulfilment.
- Apple Developer interview dated 1 Sep 2026 reports Swiggy prioritized Home and Search during the Instamart native transition and identified slow page loads, hangs on large SKU lists, memory pressure and animation inconsistency as issues.

Inference applied to Faltu:
- Prioritize Home and Search; keep Food and Grocery as the only top-level services.
- Share interaction primitives, not misleading content hierarchy or metadata.
- Bound first-fold content and avoid unbounded work on low-end Android.
- Preserve server-owned price, stock, ETA, serviceability and order state.

Unknown:
- No Swiggy proprietary code, backend, design files, experimentation or internal operations were accessed.
- Marketing screenshots and third-party galleries are illustrative, not proof of exact production behavior.

References:
- https://developer.apple.com/news/?id=o5spbekm
- https://www.swiggy.com/corporate/our-business/
- https://www.screenspo.com/apps/swiggy

## Implementation committed

### Discovery and localization
- Added matching English, Hindi and Bhojpuri translation keys for buyer service-mode labels, location context, Home discovery, Search/voice states, Cart stock recovery and Checkout recovery/payment states.
- Wired the active locale into `ServiceContext`, `ServiceSwitcher`, `LocationBar`, Home and Search.
- Search now explains that Bhojpuri voice input currently uses Hindi (India) recognition and asks the buyer to review the transcript. This does not claim Bhojpuri-specific ASR.
- Localized Search empty/retry/voice errors and major discovery labels.
- Localized Home service labels, delivery context, categories, repeat-purchase actions, food filters, restaurant/store headings and empty messages.
- Home restaurant directory starts with eight visible entries and exposes an accessible expand/collapse action. It remains inside the existing screen scroll structure; this is not a claim of full native list virtualization.
- Added a title override to `EmptyStateView` for localized no-results screens.
- Fixed `LocationBar` to treat coordinate zero as a valid coordinate; it now checks nullability rather than numeric truthiness.

### Buyer trust and transaction recovery
- HomeContext now distinguishes a failed recent-order history read from a successful empty response; failed reads retain the last confirmed order list.
- Newly placed or updated orders remain visible until the history endpoint includes them, avoiding an empty-but-successful eventual-consistency response hiding an order that was just created.
- Cart stock verification is now keyed to the current store and item quantities and separates idle/checking/verified/error. A stale/failed stock request cannot fall back to a potentially stale catalog availability flag. Unknown stock is explained with a retry action; Checkout still performs its authoritative server quote/revalidation.
- Checkout quote failures use friendly error copy, quote expiry is localized, address verification failure is retryable, and the disabled primary button no longer says “Refresh total” when the actual retry action is elsewhere.

### Tests authored/updated (not confirmed passing)
- `apps/buyer-mobile/src/i18n/account.test.ts`
- `apps/buyer-mobile/src/state/ServiceContext.test.tsx`
- `apps/buyer-mobile/src/state/HomeContext.test.tsx`
- `apps/buyer-mobile/src/screens/HomeScreen.layout.test.tsx`
- `apps/buyer-mobile/src/screens/SearchScreen.voice.test.ts`
- `apps/buyer-mobile/src/screens/CartScreen.stock.test.ts`
- `apps/buyer-mobile/src/screens/CheckoutScreen.quote-recovery.test.ts`
- `apps/buyer-mobile/src/screens/StoreDetailScreen.menu-ordering.test.ts`

Tests check locale key parity, translated labels, service mode, Home hierarchy/row cap, voice fallback disclosure, recent-order failure/eventual consistency, cart stock truth and checkout quote recovery.

## Existing fixes intentionally preserved

Current source already contains earlier integrated fixes for:
- A single checkout location resolver that prevents substituting the first saved address for a fresh GPS destination.
- Cross-store Favourites rows.
- Store Detail placeholder image guard.
- Server-first saved-address activation feedback.

These were not reimplemented on this branch.

## Scope still open

- Hindi/Bhojpuri localization is not complete across all 24 native screens or 9 web routes. Current branch covers key discovery and transactional recovery labels; Cart's remaining copy, Order History, Order Detail, Tracking, Profile/Settings, Offers, Returns, Support and Privacy still need a systematic localization pass.
- Buyer web visual parity and responsive browser QA were not changed in this pass.
- Restaurant/store detail visual refinement, product imagery, long-menu performance and end-to-end Food/Grocery journey polish still need device validation.
- Bhojpuri copy requires review by a native speaker. The speech recognizer is Hindi fallback, not Bhojpuri ASR.
- The Home directory row cap is not a full virtualized-home refactor.
- Fresh screenshots, TalkBack/font-scale checks and low-end Android performance profiling remain open.

## Verification and CI evidence

- The GitHub Actions workflows `Security`, `Mobile CI`, and `CI` were triggered for PR #283 at head `c3d9974bfb4325e700bbda160410c87ca2450695`.
- Runs:
  - https://github.com/mbaliram00-wq/faltu-project/actions/runs/44440201788 (Security)
  - https://github.com/mbaliram00-wq/faltu-project/actions/runs/44440201989 (Mobile CI)
  - https://github.com/mbaliram00-wq/faltu-project/actions/runs/44440202339 (CI)
- GitHub reports the workflows as failed. However, the buyer typecheck/test, buyer Android build, Security and aggregate jobs expose `steps: null` and `logs_url: null`; attempts to fetch logs return `BlobNotFound`. No executed command output is available. Therefore these are **not passing checks and not a source-level failure diagnosis**.
- The GitHub connector used here can read/write repository content and inspect workflow metadata but does not provide a working repository shell or Android/browser session. No local `pnpm`, Vitest, TypeScript, Maestro, emulator, physical-device or browser commands were executed in this session.

Required verification before PR can be considered complete:
```bash
pnpm --filter @faltu/buyer-mobile build
pnpm --filter @faltu/buyer-mobile test
pnpm --filter @faltu/buyer-mobile test:tsx
pnpm --filter @faltu/buyer-web build
pnpm --filter @faltu/buyer-web test
```
Then execute Food and Grocery order journeys, fresh GPS/saved address, stock/price/quote/payment failures, tracking delay/offline recovery, locale switching, TalkBack, text scaling and low-end Android screenshots.

## Release decision

**Partial implementation only. Keep PR #283 in draft.** Source changes and regression tests are committed, but no test/build result can currently be verified and the all-screen localization/device/browser scope is unfinished.
