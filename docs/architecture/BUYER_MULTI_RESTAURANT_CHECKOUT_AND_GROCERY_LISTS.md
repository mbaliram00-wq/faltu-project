# Buyer roadmap: multi-restaurant checkout and named grocery lists

**Status:** Proposed architecture; multi-store checkout remains disabled.
**Date:** 2026-11-19
**Scope:** Buyer experience for restaurant delivery and grocery/quick commerce only.

## Executive decision

Deliver named grocery lists as the next buyer feature. Treat multi-restaurant checkout as a separate, gated platform program. Do not relax the existing single-store cart invariant until order, payment, dispatch, support, refund, partner and rider systems can represent a parent checkout with independent child orders.

## 1. Named grocery lists (Eatlists-style)

### Buyer experience

- Buyers can create, rename and delete up to 20 private lists.
- List title: 1–48 trimmed characters; duplicate titles rejected case-insensitively per buyer.
- Each list holds up to 100 distinct grocery product references. Re-adding an item updates its desired quantity rather than duplicating it.
- Each item stores productId, storeId, desired quantity (1–99), addedAt and optional note (≤120 chars). Product name, image, price and stock are resolved from the live catalog at display/add time, never trusted snapshots.
- Suggested lists: Monthly groceries, Breakfast essentials, Sattu & snacks, Household supplies.
- A list is not an order, stock reservation, price lock or subscription.
- Add-to-cart must select exactly one store because the current cart and checkout are single-store. If a list spans stores, group by store and require the buyer to choose one group at a time. Never silently drop other stores or replace a cart.
- Before adding, re-resolve products against the current catalog and outlet; reject hidden/deleted products and report unavailable items. Let the buyer explicitly add the available subset. Existing stock checks and cart mutation rules remain authoritative.
- Sharing, collaboration, recurring auto-order and reminders are out of scope for v1.

### Storage and API

Use relational PostgreSQL persistence, not the current Redis favorites cache or process-local fallback. Favorites are a single 90-day TTL key and are not a suitable durability guarantee for buyer-created lists.

Proposed models:
- BuyerGroceryList: id, buyerId, name, normalizedName, createdAt, updatedAt, version; unique (buyerId, normalizedName).
- BuyerGroceryListItem: id, listId, productId, storeId, quantity, note, addedAt; unique (listId, productId, storeId); cascade delete with list. Product references are soft references at read time so deleted catalog entries can be surfaced as unavailable rather than destroying the buyer's list.

Proposed buyer-only endpoints:
- GET /grocery-lists
- POST /grocery-lists
- PATCH /grocery-lists/:listId (name and optimistic version)
- DELETE /grocery-lists/:listId
- POST /grocery-lists/:listId/items
- PATCH /grocery-lists/:listId/items/:itemId
- DELETE /grocery-lists/:listId/items/:itemId
- POST /grocery-lists/:listId/add-to-cart with explicit storeId, current-catalog validation and an idempotency key.

Every query/update must scope by authenticated buyerId; never trust buyerId from request body. Validate UUIDs, quantities, title/note lengths, ownership and optimistic version. Rate-limit list creation and mutations. Do not log list contents or private notes.

### Acceptance criteria

- Data survives process restart and Redis eviction; account A cannot read or mutate account B's lists.
- Duplicate list names and duplicate list items are deterministic under concurrent requests.
- Offline/error/loading/empty states and retry are explicit; no optimistic state survives a failed server mutation.
- Cross-store lists show per-store groups and add only the selected group.
- Current price/stock are refreshed at add-to-cart; a list never claims a saved price.
- Tests cover authorization, concurrency, deletion, stale product references, quantity bounds, cross-store behavior, retries and migration rollback.

## 2. Multi-restaurant checkout

### Why this is not a cart toggle

Current contracts enforce one Cart.storeId; POST /cart/checkout quotes and creates one Order; Order.storeId is required; payment checkout is keyed to one orderId and one amount; dispatch, partner acceptance, rider assignment, COD collection and refund cases operate on individual orders. Allowing a second store into the current cart would violate these invariants and can produce incorrect payment totals or orphaned fulfilment.

### Target domain model

- CheckoutGroup (parent): buyer, delivery destination snapshot, currency, aggregate amount, payment intent/status, idempotency key, group lifecycle and timestamps.
- CheckoutGroupOrder (child link): groupId, orderId, storeId, store subtotal, allocated fees/discount/tax, child payment/refund state; unique orderId and (groupId, storeId).
- Keep existing Order as the independently fulfilled restaurant/store order. Each partner, picker, dispatch and rider flow continues to act on one child order.
- Payment capture must be one buyer-authorized aggregate amount with an immutable allocation ledger. Refunds must be possible per child order and reconcile the parent aggregate and PSP transaction. Do not create multiple independent captures from one pay action.
- COD is excluded from v1 unless Finance/Operations approve collection and reconciliation across multiple stores/riders. Initial release should be prepaid only.
- Delivery is not promised as one combined trip. Each child order receives its own prep, pickup, rider and ETA. Combined delivery routing is a separate dispatch capability and must not be implied in buyer UI.

### Checkout eligibility and buyer UX

- All selected stores must be individually open, accepting intake and serviceable to the same verified delivery pin.
- All child quotes must be current and valid; stock must be checked/soft-held independently per store.
- If any store becomes unavailable or a quote expires, show the affected store and re-quote the group. Never silently remove items, change quantities or charge the previous total.
- Show per-store subtotal, items, taxes, delivery fee, discount allocation and independent ETA; show aggregate total and payment once.
- Promo eligibility and minimum-order rules must be evaluated per store unless Finance/Product explicitly defines a group-level rule.
- Buyer can cancel or request support for one child without hiding or mutating other children.
- Parent order details link to each child order; tracking and refund statuses remain independently visible.

### Required engineering phases (all gated)

1. Domain/ADR: finalize group lifecycle, order-child relations, money allocation, tax, fee, promo and cancellation semantics with Finance, Ops, Support and Legal.
2. Quote orchestration: parallel per-store validation, atomic group quote persistence, expiry, buyer binding and idempotency; no order creation yet.
3. Order orchestration: transaction/outbox-backed parent + child creation with durable replay and recovery. Preserve each existing single-store order state machine.
4. Payments: one aggregate PSP capture, immutable child allocation ledger, partial refund orchestration, webhook replay/reconciliation and failure recovery. Security review mandatory.
5. Operations: independent partner acceptance, pick/pack, dispatch, rider assignments, support and refund workflows for child orders; parent visibility for admin/support.
6. Buyer UI: multi-store basket, explicit per-store sections, grouped quote, one payment CTA, group confirmation and child tracking.
7. Rollout: feature flag off by default; internal test city; prepaid only; financial reconciliation and alerting; staged ramp with rollback.

### Hard release gates

- Finance signs off allocation ledger, tax, discounts, fee splits, refunds and reconciliation.
- Ops signs off multiple partner prep windows, dispatch, rider assignment, cancellation and escalation.
- Security reviews idempotency, payment ownership, webhook replay, authorization and abuse limits.
- QA demonstrates duplicate-tap/retry safety, partial payment failures, partial refunds, out-of-stock, store closure, address becoming unserviceable, one child cancellation, delayed partner acceptance and app termination/recovery.
- No rollout until parent/child model is queryable in admin/support and daily PSP-to-ledger reconciliation is green.

## 3. Delivery order

1. Build and ship named grocery lists on durable PostgreSQL storage.
2. Instrument list creation, add/remove, store-group selection and successful add-to-cart; evaluate repeat use and incremental grocery basket size.
3. In parallel, complete multi-restaurant checkout domain and Finance/Operations decisions.
4. Implement multi-restaurant checkout only after the gates above are approved. Keep current single-store checkout as default and fallback.

## Non-goals

No dine-in, table booking, events, travel, alcohol, social feed, auto-order subscriptions or broad super-app expansion.
