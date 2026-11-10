9. Web cart: create a short-stock cart, use “Trim & checkout”, confirm the server trim completes before checkout opens, confirm a trim failure keeps checkout closed, and confirm a cart trimmed to zero returns to the empty-cart state. Try Clear, Remove and quantity controls while trimming; they must remain disabled.\n10. Web address safety: open checkout with no saved pin, with an invalid saved pin, and with multiple saved pins. Continue and Place order must stay blocked until a valid saved pin is selected. Use “Use for delivery” from the Address Book and verify it becomes the server-backed primary pin; verify its coordinates are used by the quote/order, remove it while in another tab or refresh, and confirm no stale pin or demo coordinate is reused. From Buy now, follow the “Manage addresses” action, save and activate a pin, return to the product, then place the order.\n# Buyer UI/UX Audit & Refinement — 2026-11-09

**Status:** Source audit completed; implementation is in draft PR [#178](https://github.com/mbaliram00-wq/faltu-project/pull/178).  
**Verification level:** Repository/source inspection and regression-test authoring only. No browser, emulator or physical-device execution was performed in this session.

## Scope and ground truth

The customer-facing implementations are:

- **Native:** `apps/buyer-mobile` (Expo / React Native).
- **Web:** `apps/buyer-web` (React + Vite, with a vanilla state bridge).
- **Domain logic:** `apps/buyer-app` is a headless TypeScript package, not the rendered buyer interface.

Code, manifests, route registrations and tests are the source of truth. Older UX plans are useful historical context only; they are not a live feature inventory.

## Product and design decisions

Keep Food and Grocery as two clear service contexts with shared account, cart/order infrastructure and design language. The service context must be visible before service-specific search or suggestions.

- **Food:** visual restaurant discovery, cuisine/menu browsing, clear open/closed state, honest ETA and delivery cost.
- **Grocery:** repeat purchasing, category browsing, aligned product grids, quick-add and clear stock/pack/price details.
- **Both:** location and serviceability truth, accessible controls, responsive states, reliable cart/checkout and useful order tracking.

Continue using the semantic tokens and accessibility rules in `docs/UI_UX_SYSTEM.md`. Do not introduce a second palette or copy the legacy orange sample values from the historical `docs/UX_ARCHITECTURE.md`.

## Findings and refinements

| Priority | Surface | Evidence / issue | Refinement | Status |
|---|---|---|---|---|
| P1 | Buyer mobile Home | `HomeScreen.tsx` rendered search, offer chips and contextual suggestions before the Food/Grocery switcher, although service mode determines all downstream content. | Move the inline switcher to immediately after the delivery context and before search; keep the compact floating twin for scrolled states. | Implemented in PR #178; layout-order regression test added. |
| P1 | Buyer mobile guest checkout | `CartScreen.goCheckout` sent unauthenticated buyers to the Orders tab. `RootNavigator` mounts `AuthScreen` there but did not remember the checkout destination, so sign-in did not resume the cart flow. | Add a CartStack-scoped auth route, allow-list checkout as the only continuation, preserve the optional promo code, replace auth with Checkout after successful OTP, and expose Back to cart. | Implemented in PR #178; helper and navigation-wiring tests added. |
| P1 | Buyer mobile checkout session guard | CheckoutScreen.pay retained a second unauthenticated branch that sent buyers to Orders, bypassing the CartScreen continuation when checkout was entered directly or the in-memory token was absent. | After secure-auth hydration, replace Checkout with CartStack auth whenever the session is absent; preserve the checkout allow-list and promo code, and return to one Checkout route with Cart behind it. Keep the pay-handler guard as a final race-condition fallback. | Implemented in this pass; source-contract test added. |
| P1 | Buyer mobile + web search | When a buyer typed a new query, changed filters or switched Food/Grocery, previous-query products could remain visible during debounce/fetch. On web, an older request's `finally` could clear the loading state for a newer request; a failed request was rendered like an empty result. Web also stripped parsed search intent before forwarding the query, dropping budget constraints. | Clear prior result lists on query, filter and service-mode replacements; keep latest-request ownership of web loading/error state; distinguish network failure from successful zero results with Retry; pass the raw query into the existing parser so budget constraints reach the catalog API; treat whitespace-only web search as idle. | Implemented in this pass; mobile deferred-response/provider tests and web source-contract tests added. |
| P1 | Buyer mobile checkout submit | The duplicate-submit ref was set only after awaiting biometric authentication, leaving a window for multiple taps to start concurrent prompts. The CTA did not expose a busy state during authentication. | Acquire the in-flight lock before biometric auth, release it in finally, and expose an Authenticating… busy/disabled state. | Implemented in this pass; source-contract test added. |
| P1 | Buyer mobile order tracking | The 20-second poll, manual refresh and cancellation reload could overlap. If the timeline request failed, the loader defaulted to CREATED and still fetched dispatch assignment, risking stale rider state. | Serialize tracking refreshes and treat a successful timeline response as the authority for assignment/terminal handling; on timeline failure, retain the last known state, skip dispatch reads and show a clear stale-update warning with retry. | Implemented in this pass; polling contract tests added. |
| P1 | Buyer web checkout address safety | Checkout could advance with no saved address selected; the main checkout and Buy now paths retained legacy Gurgaon Sector 29 coordinates (`28.46`, `77.03`) and could use them as a fallback destination. | Remove demo coordinates, validate saved address IDs and coordinate ranges, require an explicit valid address before continuing/quoting/creating a Buy now order, derive quote and order coordinates from that selected address, activate the selected pin through the existing server action, serialize activation so stale requests cannot race, and clear selection when its pin is removed or becomes unavailable. Disable Continue and other address mutations while activation is pending; expose “Use for delivery” in the Address Book and an actionable address prompt for Buy now. | Implemented in this pass; source-contract coverage added. |\n| P1 | Buyer web cart stock recovery | `CartPage.tsx` labelled the primary CTA “Trim & checkout” but called `startCheckout` directly; the dedicated trim action was separate. A stock mismatch could therefore advance to checkout with known-short quantities still in the cart. | Await the existing server `trimCartStock` action before navigation, stop on failure, expose an updating state, and disable cart edits while the trim is in flight. The server response updates cart and availability; a zero-item result remains on the empty-cart state. | Implemented in this pass; source-contract regression test added. |\n| P1 | Buyer web delivery location | The old address form asked customers to type coordinates and used misleading demo defaults; checkout displayed GPS values as if they were an address. | Acquire the pin using browser geolocation, ask for a label and address/landmark line, save them through the existing pin-label contract, validate and explain permission failures, and show selected address identity in checkout. | Implemented in PR #178; browser geolocation still needs runtime verification. |
| P1 | Buyer web saved-address recovery | `loadAddressBook()` previously cleared the in-memory address book and selected pin on a list-read failure; the Address Book then showed the same empty state as a genuine first-use account, while checkout could not explain whether the list was verified. | Preserve the last server-confirmed list and primary selection on transport failure, expose a retryable unavailable/stale state, and block address continuation/payment/Buy now until the address list is successfully verified again. | Implemented in follow-up PR; source-contract regression test added. |
| P2 | Buyer web product badges | Product UI inferred “Bestseller” from rating ≥4.5 and “Popular” from total orders ≥10, without a defined popularity cohort/window or bestseller signal. | Remove inferred labels; preserve only the sponsored badge backed by an explicit campaign placement. Rating remains shown as rating, not relabelled as bestseller. | Implemented in follow-up PR; helper unit tests added. |
| P1 | Buyer mobile product detail refresh | `ProductDetailScreen.refresh` ran on mount/variant changes and app foreground without request ordering. A slower prior response could overwrite the newer variant's product, price or stock state; stale `finally` could also clear the newer request's loading indicator. | Add monotonically increasing request identity, ignore stale success/failure/finally updates, and invalidate pending work on unmount. | Implemented in this pass; source-contract tests added. |
| P2 | UX documentation | `BUYER_MOBILE_UX_REFINEMENT.md` still described a 6-screen Expo 52 snapshot and listed core screens now registered in navigation as missing. `UX_ARCHITECTURE.md` included palette examples that are not the current token contract. | Mark both documents historical and point contributors to current source, the visual review and `UI_UX_SYSTEM.md`. | Implemented in PR #178. |

## Patterns to keep

These are working foundations, not candidates for a redesign without new evidence:

- `LocationBar` keeps delivery promise and serviceability adjacent to the destination; service-check failures are not misreported as out-of-range.
- `ServiceContext` is the single source of truth for Food/Grocery mode and service-specific tint/copy.
- Grocery Home prioritizes usable shelves and repeat-buy content; its hero is not allowed to bury the first useful product rows.
- Search already has debounced cross-store lookup, recent-search clearing, voice states, filters and explicit loading/empty/offline surfaces.
- Product detail has a defined CTA state machine; unavailable, unknown-price and out-of-stock states must not be made orderable by visual polish.
- Cart keeps stock blockers, server-priced totals, price-change feedback, cross-store conflict handling and a real free-delivery threshold.
- Mobile checkout requires serviceable delivery location and a valid server quote, keeps payment/amount trust checks and exposes notes, cutlery and rider tip controls.
- Tracking uses the server timeline/ETA, distinguishes waiting for store acceptance, and changes stale countdowns to a late state instead of inventing a new ETA.
- Keep minimum touch targets, meaningful accessible labels, reduced-motion support, skeleton/empty/error states and safe-area-aware sticky controls.

## Do not add without evidence

- Bestseller, popularity, "highly reordered", scarcity, delivery promises or recommendation reasons when the backing data is absent.
- Fake nutrition, allergen, stock, discount, ETA or substitution states.
- More promotional rails before proving that they improve discovery or conversion.
- AI surfaces that add latency/cost without measurable retrieval or conversion gains.
- Unrelated services outside Food Delivery and Grocery / Quick Commerce.

## Verification required before merge

Run from the repository root after the CI runner issue is resolved:

```bash
pnpm --filter @faltu/buyer-mobile test
pnpm --filter @faltu/buyer-mobile test:tsx
pnpm --filter @faltu/buyer-mobile build
pnpm --filter @faltu/buyer-web test
pnpm --filter @faltu/buyer-web build
```

Manual QA must cover:

1. Guest buyer: add item → cart → checkout → OTP sign-in → return to the same checkout with the same cart and promo; Back from auth returns to cart. Also test a missing session from an already-open checkout route.
2. Signed-in buyer: normal checkout, COD/online path, quote expiry, stock conflict, retry and order success.
3. Location: GPS permission granted/denied, timeout, unavailable, no serviceable area, saved address selection and address removal.
4. Home/search: switch Food/Grocery before searching; service-specific placeholder, suggestions, category rails and cart context remain correct. Search "milk", then rapidly replace with "bread" while requests are delayed; only bread results may appear. Apply a stock/price/brand filter and switch Food/Grocery during a delayed request; old-mode/unfiltered items must not remain actionable. Repeat with a stale response arriving last, with store-only matches, with no results, and with an offline/API failure followed by Retry. Search "under ₹300 milk" and verify the server applies the budget constraint. Check whitespace-only search returns to idle rather than all catalog results.
5. Devices: low-end Android and narrow 360dp viewport, large font scale, TalkBack, slow/offline network and app background/foreground.
6. Product detail: switch variants while fetches are delayed and background/foreground the app; the last selected variant must own displayed price, stock and CTA state.
7. Tracking: slow/failed timeline response, manual refresh during an active poll, terminal transitions, and rider assignment persistence after delivery/cancellation.
8. Web: HTTPS geolocation permissions, keyboard-only navigation, 360px/768px/1280px layouts and browser back/refresh behavior.
9. Address-book recovery: load a saved address list, simulate a failed refresh, verify the last confirmed pins remain visible with a warning/retry action, and ensure checkout, payment and Buy now remain blocked until a successful refresh. Repeat with a genuine empty list to ensure it is presented as empty only after a successful response.
10. Product labels: use products with high ratings and high total order counts but no campaign; verify no Bestseller/Popular claims appear. Verify Sponsored appears only for a product with an active scored placement.

Latest observed CI run for the latest source/test changes is `42633996123` (run #1417). `gate (24)`, `integration` and `docker` failed; `Required CI result` failed and `expo-sdk58-android` was skipped. GitHub returned no step summaries, and downloading the failed job logs returned 404. Earlier runs #1379, #1382, #1403, #1404, #1414 and #1415 show the same failed-job pattern; the cause remains unconfirmed. The cause cannot be attributed without the logs; the failures are not evidence that the buyer changes passed or failed their tests. PR #178 has since merged. Keep this follow-up PR in draft until CI can be diagnosed and the buyer-web tests/build plus manual checks for the new recovery states pass.
