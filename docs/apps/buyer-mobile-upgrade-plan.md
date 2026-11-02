# Buyer Mobile — World-Class Upgrade Plan

**Status:** Partial — plan below is implemented incrementally; see "Implemented" markers.

Benchmarked against five leaders (2026): **Blinkit**, **Zepto**, **Swiggy Instamart**,
**Amazon Fresh**, **BigBasket**. Sources: public UX case studies, heuristic
evaluations and product/design blogs (links at the end).

---

## 1. What the leaders do (research synthesis)

| Pattern | Blinkit | Zepto | Instamart | Amazon Fresh | BigBasket |
|---|---|---|---|---|---|
| SLA anchored in masthead, always visible | ✅ | ✅ | ✅ (compact masthead + SLA near address) | ✅ | ✅ |
| Buy-again / recently purchased shelf above the fold | ✅ | ✅ (case study: +repeat orders) | ✅ | ✅ | ✅ |
| Sticky cart bar with count + total + one-tap checkout | ✅ | ✅ | ✅ | ✅ | ✅ |
| Dedicated checkout as a **mode** (items → total → payment, nothing else) | ✅ (redesign: linear, ~40% faster to bill) | ✅ | ✅ | ✅ | ✅ |
| Coupons applicable on cart screen, not buried at payment | ⚠️ payment only | ✅ cart-level | ✅ | ✅ | ✅ |
| Live order tracking with rider ETA + proof of delivery | ✅ | ✅ | ✅ | ✅ | ✅ |
| Vertical aisle browsing (no sideways sub-category swipe) | ✅ | ✅ | ✅ (design principle) | ✅ | ✅ |
| Product cards: offer %, MRP strike, veg mark, ETA, rating | ✅ | ✅ | ✅ | ✅ | ✅ |
| Wallet / coins / membership surfaced as first-class screens | ✅ (Blinkit Money) | ✅ (Super Saver/Daily) | ✅ (Swiggy One) | ✅ | ✅ |
| Favourites list as its own screen | ✅ | ✅ | ✅ | ✅ | ✅ |
| Ratings & returns as guided flows, not alerts | ✅ | ✅ | ✅ | ✅ | ✅ |
| Help / support reachable from profile, order and settings | ✅ | ✅ | ✅ | ✅ | ✅ |

Cross-cutting principles that recur in every heuristic evaluation:

1. **Time-to-value < 45s** (Zepto): location → discovery → cart → pay with zero
   redundant screens. Every extra screen must earn its place.
2. **Checkout is a confirmation mode**, not a browsing surface: item list → bill →
   payment, linear scroll, search/wishlist demoted.
3. **Error prevention > error recovery**: stock caps shown while browsing,
   price-change review before payment, serviceability gate before address.
4. **Visibility of system status**: ETA at masthead, live order states, payment
   status, refund progress.
5. **Recognition over recall**: buy-again, recent searches, saved addresses,
   saved payment choice, favourites.

---

## 2. Gap analysis — current buyer-mobile

### 2.1 What is already leader-grade (after the refinement + visual passes)

- Masthead: location bar + service switch + search with voice affordance.
- Hero carousel, category rail, buy-again entry, shelves (Under ₹300, Products, For you).
- Product cards/tiles: offer %, MRP strike, veg mark, rating, stock badge, stepper morph.
- Sticky cart bar with real subtotal; tab bar with active pill + badge.
- Cart: item rows, bill details, savings line, sticky "To pay → Place order".
- Orders: single scroller, expandable rows, cancel/return/rate/tip, tracking timeline.
- States: loading skeletons, empty states, offline retry on every fetch.

### 2.2 Gaps vs leaders (ranked by conversion/retention impact)

| # | Gap | Impact | Leaders who solve it |
|---|---|---|---|
| G1 | Checkout is inline in Cart (promo/tip/note + CTA) — no dedicated confirmation mode, no address step, no payment-method choice | High (max drop-off point) | All five |
| G2 | No order-success screen — user lands back on Orders with no confirmation moment | High (trust) | All five |
| G3 | No live tracking screen (timeline only, buried in Orders/Cart) | High (WISMO support load) | Blinkit, Zepto, Instamart |
| G4 | No offers/coupons screen — promo code is a bare text input | Medium (AOV) | Zepto, Instamart, Amazon |
| G5 | No favourites screen — favourites only inside Profile | Medium (retention) | All five |
| G6 | No wallet/coins/membership/referral screen — coins inline in Profile | Medium (loyalty) | Blinkit Money, Swiggy One |
| G7 | Returns only via OS alert; no guided return flow or refund status | Medium (trust, refunds) | All five |
| G8 | No filters/sort sheet in Search/Category — only category chips | Medium (discovery) | All five |
| G9 | No help/support entry in profile, orders, order detail | Medium (support) | All five |
| G10 | No product quick-view sheet; every product opens a full screen | Low–Medium (speed) | Zepto, Blinkit |
| G11 | Checkout has no serviceability gate before payment | Medium (failed orders) | Instamart, BigBasket |

---

## 3. Missing screens to add (this plan)

| Screen | Route | Backing APIs | Status |
|---|---|---|---|
| Checkout | `checkout` | `quoteCartCheckout` → buyer review → `checkoutCart` with `quoteId`, `checkServiceability`, `listDeliveryPins`, `getPromo` | ✅ server quote flow wired; verification pending |
| Order success | `orderSuccess` | `getOrder`, `getOrderTimeline` | ✅ implemented |
| Order tracking | `orderTracking` | `getOrderTimeline`, `getDispatchAssignment`, `getDispatchLocation`, `getDeliveryProof`, `getOrderCod` | ✅ implemented |
| Offers / coupons | `offers` | `listPromos`, `getPromo` | ✅ implemented |
| Favourites | `favorites` | `listFavorites`, `favoritesToCart`, `removeFavorite` | ✅ implemented |
| Wallet (coins + membership + referral) | `wallet` | `getCoins`, `getMembership`, `claimInvite`, `issueInvite` | ✅ implemented |
| Returns | `returns` | `createReturnRequest`, `listReturnRequests`, `getRefundAdvice`, `cancelReturnRequest` | ✅ implemented |
| Help & support | `help` | static + order deep links | ✅ implemented |
| Filters sheet (component) | — | client-side over `searchCatalog` | ✅ implemented |

Deferred (needs backend surface first): product reviews list, chat support,
delivery-slot picker, multi-address checkout, UPI intent SDK, order invoice PDF.

---

## 4. Screen-by-screen upgrade plan

### Home
- Masthead: SLA/ETA chip next to location when a store is serviceable (Instamart pattern).
- Keep hero → categories → buy-again → shelves order; add "Offers for you" rail fed by `listPromos`.
- Entry points: hero "See offers" → Offers; wallet icon in header → Wallet.

### Search
- Sort + filter sheet (price, veg, rating, discount, brand) — client-side, persisted per session.
- Trending/zero-state: recent searches + category chips (already), plus promo rail.

### Category / Restaurant detail
- Same filter sheet in category listing.
- Restaurant: keep aisle tabs; add "Offers" chip when promos exist for the store.

### Product detail
- Keep sticky price + ADD bar; add "View similar" from `suggestSubstituteCandidates` (API exists).
- Quick-view sheet: deferred (full screen is acceptable at current catalog size).

### Cart
- Becomes a **review** step: items + bill + savings + coupon entry that opens Offers.
- CTA becomes "Proceed to checkout" → Checkout screen (G1).

### Checkout (new)
- Mode layout: delivery address card (change → AddressPicker), serviceability gate,
  ETA row, coupon row (opens Offers, shows applied discount), tip selector,
  delivery note, bill summary with promo discount, payment method choice
  (UPI / Card / Cash on delivery), sticky "Pay ₹X" CTA.
- On success → Order success screen with the order id.

### Order success (new)
- Confirmation moment: big check, ETA, order id, item count, total, "Track order"
  + "Continue shopping".

### Order tracking (new)
- Status stepper (CREATED → … → DELIVERED) with timestamps, rider card
  (assignment + last known location), COD amount due when applicable,
  proof-of-delivery when delivered, refresh on focus.

### Orders / Order detail
- Entry to tracking from both; return CTA now opens the guided Returns screen.
- Ratings remain inline (API: `rateOrder`).

### Profile
- Rows for Wallet, Favourites, Offers, Returns, Help, Settings, Addresses,
  Notifications — all reachable (previously Settings/Notifications were dead ends).

### Settings
- Unchanged scope (JWT dev field, notification channels, passkeys, sessions,
  login history) + Help row.

### Offers (new)
- Promo list from `listPromos` with kind, code, description, validity; copy code;
  apply → returns to Checkout/Cart with code prefilled.

### Favourites (new)
- Saved items with add-to-cart stepper, remove, "Add all to cart".

### Wallet (new)
- Coins balance + earned/redeemed, membership tier/expiry, referral code
  (issue/claim), explanation of how coins are earned.

### Returns (new)
- Order picker (delivered orders in window), reason code picker, description,
  submit via `createReturnRequest`, list of open/closed requests with
  resolution type + amount, cancel pending request.

### Help (new)
- FAQ accordion, contact rows (call/email/chat placeholder), links to Orders,
  Returns, Addresses.

---

## 5. Implementation rules

- Every screen: theme tokens only, `maxContentWidth`, 44px targets, a11y labels,
  error + empty + loading states, no silent catches.
- Every new route registered in the owning stack (`nav/stacks.tsx`) and reachable
  from at least one entry point.
- Money: `formatPaisa` only. States: `SCREAMING_SNAKE` from state machine.
- Verified with `tsc`, vitest, and Maestro flows (`.maestro/*.yaml`).

## 6. Sources

- Blinkit checkout redesign case study — samiyasingh.github.io/blinkit-checkout
- Zepto purchase-flow UX case study — Manya Goel, Medium (2025)
- Zepto UX analysis (heuristics) — NextLeap submissions
- Swiggy Instamart menu/design principles — Swiggy Design, Medium
- Quick-commerce UX principles (Indian user mindset) — Tanmay Vatsa, Medium
- Blinkit UX heuristic analysis — NextLeap submissions
