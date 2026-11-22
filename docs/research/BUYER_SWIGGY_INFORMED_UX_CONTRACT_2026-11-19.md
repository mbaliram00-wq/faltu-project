# Faltu Buyer Experience — Swiggy-Informed Screen Contract

**Date:** 19 November 2026  
**Implementation branch:** `feat/buyer-swiggy-informed-ux-20261119`  
**Product scope:** Food delivery and Grocery / Quick Commerce only  
**Status:** Research and implementation contract; visual/device verification pending.

## Purpose

Improve the existing Faltu buyer experience using publicly observable commerce UX principles from Swiggy Food and Instamart. This is a principles-based adaptation, not a clone. Faltu owns its brand, layout, copy, components, APIs, navigation, and business rules.

## Evidence boundaries

### Publicly verified facts

- Swiggy's public Food Delivery overview describes restaurant discovery, menu browsing, ordering, payment, and delivery tracking.
- Swiggy's public Instamart overview describes grocery/household browsing, merchant fulfilment through dark stores, and delivery through delivery partners.
- Apple Developer's 1 September 2026 interview with Swiggy's iOS team says Home and Search were prioritized as high-impact Instamart journeys during the native transition. The team cited slow page loads, hangs on large SKU lists, memory pressure, inconsistent animation, and the need for a unified design system.
- The same interview describes phased native delivery, reusable native patterns, faster loads and smoother scrolling; these are Swiggy-reported outcomes, not guarantees for Faltu.

Sources:
- https://developer.apple.com/news/?id=o5spbekm
- https://www.swiggy.com/corporate/our-business/
- https://www.screenspo.com/apps/swiggy (third-party App Store screenshot gallery; illustrative marketing captures, not proof of all production behavior)

### Inferences and recommendations for Faltu

- Home and Search deserve first priority because they are frequent discovery entry points.
- Food and Grocery should share interaction primitives and design tokens but retain different content hierarchy, metadata, and purchase decisions.
- Large grocery catalog lists should be virtualized and image work bounded. Avoid heavy carousels and unbounded prefetch on low-end Android.
- Checkout, price, stock, location, delivery promises, and order status must remain server-truthful.
- Prefer native platform patterns over visually complex effects that increase rendering cost.
- Do not import Swiggy-only verticals (Dineout, Genie, Minis, events, reservations) into Faltu.

### Unknown / not verified

- No access to Swiggy's proprietary design files, backend, ranking, experimentation, internal dispatch, or unreleased features.
- Third-party screenshots may be historical, region-specific, or marketing compositions.
- Current Faltu screens have not been freshly captured on device as part of this branch.
- Source existence and authored tests are not evidence that the current revision passes tests or device QA.

## Screen inventory and adaptation requirements

### A. Discovery and navigation

| Screen | Food experience | Grocery experience | Acceptance criteria |
|---|---|---|---|
| Home | Address context; Food/Grocery selector; prominent search; cuisine discovery; restaurant shelves; live-order context | Address context; selector; prominent search; category grid; buy-again; popular/essentials shelves; product quick-add | Service mode is visible early. Mode switch resets scroll and updates all downstream data. Exact delivery pin remains visible/consistent. No unsupported nearby, open, ETA, bestseller, or discount claims. Loading, empty, failure and unserviceable states differ. |
| Search | Restaurants, cuisines, dishes and menu matches | Products, brands, pack sizes and categories | Keyboard-first entry; debounced request; clear query; recent searches; filters; voice fallback; request ordering prevents stale results. Old results are visibly stale/non-actionable when mode/query changes. |
| Category grid/list | Cuisine/category discovery where supported | Category browse and product counts | Long labels wrap; missing images use branded fallback; filtered-empty differs from global-empty; counts must be sourced. |
| Restaurant detail/menu | Open/closed, delivery eligibility, cuisine, menu sections, search, veg filter, modifiers, item availability and cart | Not applicable | Closed/unavailable actions are disabled with reason; modifiers affect the server quote; menu search is keyboard accessible; sticky cart never obscures content. |
| Grocery store detail | Not applicable | Store context, categories, stock-aware catalog, sort/filter, pack/price/unit details and quick-add | Use placeholder-image guard and fallback. Catalog is virtualized. Store availability and delivery promise are location-specific. |
| Product detail | Dish customization, variants/add-ons where supported, price, availability and allergen/ingredient facts only when sourced | Image, brand, pack size, unit price, variant, MRP/current price, stock, factual details and related items | Never invent product claims, nutrition or allergen facts. Stale detail requests cannot overwrite newer selection. Add-to-cart state follows server result. |

### B. Purchase and payment

| Screen | Requirements | Acceptance criteria |
|---|---|---|
| Cart | Store context; item/quantity controls; price and stock verification; promo; fee/minimum; service-mode constraints; recommendations only when grounded | Unknown stock is not presented as confirmed; server price/quote is authoritative; cross-store conflict is explicit; retry preserves user work; checkout blocked on unresolved critical state. |
| Checkout | Exact selected address; serviceability; quote expiry; item/fee/tax/tip breakdown; offers; delivery note; payment methods; final confirmation | One resolved destination drives display, serviceability, quote and order. Never fall back to first saved pin. Disable duplicate submit. Expired quote is refreshed and shown before payment. Failed quote is a retryable error, not a zero total. |
| Order success | Order identifier, payment state, order state, ETA confidence, track action | Distinguish paid, payment pending, accepted, and order-created states. No false confirmation or fixed delivery promise. |
| Authentication continuation | OTP, resend, expiry, session restoration and return-to-checkout | Guest cart and safe checkout destination survive login. OTP and retry errors are actionable. Never expose development login in production. |

### C. Post-order and account

| Screen | Requirements | Acceptance criteria |
|---|---|---|
| Orders | Recent/past orders, filters, details, reorder, cancel/refund/rating actions | Actions reflect server eligibility; large history remains smooth; payment-pending/refunded/partial states are explicit. |
| Order detail | Summary, items, payment, destination and supported actions | Refresh and stale-data states are visible; no action is inferred from stale client status. |
| Tracking | Status timeline, ETA confidence, rider assignment/location where authorized, delay and support | No fake live location/countdown; stale timeline warning and retry; clear unassigned state; background/foreground refresh; privacy-safe location. |
| Addresses | GPS, manual pin, saved address, edit/delete, activation and serviceability | Permission denial, GPS timeout and out-of-zone are distinct. Server activation succeeds before local selection is committed. |
| Profile / You | Orders, addresses, favourites, offers, inbox, help, settings | Primary commerce tasks remain easy to find; signed-out and incomplete profiles are coherent. |
| Settings | Theme, language, notification preferences, privacy, support, logout | Persisted choices apply before/at first render without flashing wrong locale/theme. |
| Notifications | Order/payment/marketing inbox and preferences | Unread state and deep links work; OS permission differs from account channel preference; failed reads are not empty. |
| Favourites | All saved store/product pairs across stores | Never filter favourites against only the currently active store catalog. Unavailable items remain visible with clear status. |
| Offers | Applicable promotions with terms, minimums, expiry and service mode | No inferred discount or eligibility; exact reason when rejected. |
| Returns / support | Order-linked issue, evidence, messages, status, policy | Clear eligibility and SLA source; retryable upload; avoid asking for duplicate evidence; preserve the case reference. |
| Privacy & security | Sessions, passkeys, sign-in history and account actions | Each data source has independent loading, error, retry and successful-empty states. Failure must never look like no records. |

## Shared interaction and design requirements

1. Use Faltu semantic tokens and current theme infrastructure. Do not introduce a competing palette or arbitrary screen-specific colors.
2. Food and Grocery share navigation, search, product primitives, cart controls, feedback, skeletons, empty/error states and accessibility contracts. They do not share misleading metadata.
3. Every async screen must distinguish initial load, refresh, partial failure, confirmed empty, filtered empty, offline, permission denied, stale data and retry.
4. Use server-owned prices, eligibility, stock, delivery fee, ETA and order transitions. Never infer bestseller, popularity, discount or time promise from unrelated fields.
5. Avoid expensive full-screen blur, large autoplay video, uncontrolled Lottie, excessive shadows, multiple simultaneous carousels and eager full-catalog image prefetch.
6. Lists must be virtualized; image prefetch limited to near-viewport/high-probability assets; stable keys and bounded cache use; avoid rerendering whole catalog on quantity change.
7. Targets at least 44–48 dp. Support TalkBack, logical focus order, labels/roles/states, font scaling, reduced motion and contrast in light/dark modes.
8. Language support claims must be based on complete UI catalogs and tested journeys. Hindi recognizer fallback is not proof of Bhojpuri ASR. Bhojpuri copy requires a native-speaker review.
9. Keep delivery claims specific to selected pin, store/serviceability, business hours and server ETA. Never use city SLA as exact drop-off ETA.
10. Preserve Faltu identity and Bihar-first address details; do not copy Swiggy branding, assets, copy or proprietary code.

## Priority order

### P0 — transactional truth and regression prevention
- Verify the integrated checkout destination resolver remains the sole source for display, serviceability, quote, and order.
- Confirm stock/price uncertainty is explicit and does not permit misleading checkout.
- Ensure payment/order states remain distinct and duplicate order submission is prevented.
- Ensure live tracking does not show unsupported location/ETA.
- Preserve active in-flight branches/PR work and do not reimplement already integrated fixes.

### P1 — high-frequency discovery
- Home Food and Home Grocery hierarchy, first-fold clarity, correct location context and smooth mode switching.
- Search latency, stale result protection, filters, voice permission/network fallback and empty/retry states.
- Restaurant menu and Grocery catalog performance for long lists and low-memory Android.

### P1 — localization and inclusion
- Extend English/Hindi/Bhojpuri through full high-frequency shopping and post-order flows only with verified catalog parity and review.
- Track Maithili/Urdu as explicit product decisions; do not claim support until full catalog and layout are verified.
- Validate large text, screen reader, contrast and keyboard/IME states.

### P2 — account, retention and polish
- Cross-store favourites, useful offers, repeat purchase and support/returns clarity.
- Consistent media placeholders and loading transitions.
- Visual detail, motion and illustration polish after interaction correctness and performance.

## Required implementation and QA evidence

Before any PR is considered complete:
- Record exact base/head commit.
- Review existing open PRs and in-flight branches for overlap.
- Run `pnpm --filter @faltu/buyer-mobile build`.
- Run `pnpm --filter @faltu/buyer-mobile test`.
- Run `pnpm --filter @faltu/buyer-mobile test:tsx`.
- Run buyer-web build/tests when web files change.
- Execute Food and Grocery purchase journeys.
- Execute fresh GPS vs saved address, permission denied, serviceability unknown/out-of-zone, stock/price changed, quote expired, payment pending/failure, order delay and offline/reconnect cases.
- Capture current screenshots on a low-end Android and 360dp viewport; compare light/dark and font scale.
- Run TalkBack; verify minimum touch targets and dynamic status announcements.
- Report failures honestly. A connector-written test or source edit is not proof of a passing test.

## Release decision

Do not mark the work production-ready on the basis of this contract. It is a scoped benchmark and acceptance standard. Build/test/device/browser evidence is still required.
