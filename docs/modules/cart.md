# Cart Module

**Last Updated:** 2026-12-30
**Status:** Partial — Redis-backed cart (key `faltu:cart:{userId}`, TTL 7d) with a local map for fixtures without a shared adapter

**Implemented:** cart customizations (`POST /cart/items`, `PUT /cart`) — `CartItemCustomization[]` stored on cart lines and in `OrderItem.customizations` (Prisma `Json?` field). Schema validates `name` (1–64 chars), `value` (1–256 chars), `pricePaisa` (optional, nonnegative). Merge behavior: same `productId` adds quantities; customizations on new lines stored as-is.
**Package:** `@faltu/modules/cart` · **Mount:** `/cart`

## HTTP

| Method | Path | Auth | Behavior |
| --- | --- | --- | --- |
| `GET` | `/cart` | opaque session | Current cart |
| `GET` | `/cart/stock-check` | opaque session | Grocery stock plus the buyer’s live holds, or menu validation |
| `POST` | `/cart/trim-stock` | opaque session | Stage 26 reduce qtys / drop zero-stock lines |
| `GET` | `/cart/pin` | opaque session | Stage 27/49 saved pin + optional `label` |
| `PUT` | `/cart/pin` | opaque session | Stage 27/49 save lat/lng/citySlug/label |
| `DELETE` | `/cart/pin` | opaque session | Stage 27 clear pin |
| `PUT` | `/cart` | opaque session | Replace `{ storeId, items[] }` — items support `customizations[]` |
| `POST` | `/cart/items` | opaque session | Add/merge line (Stage 44 stock cap); optional `customizations[]` |
| `PATCH` | `/cart/items` | opaque session | Stage 50 bulk set quantities |
| `PATCH` | `/cart/items/:productId` | opaque session | Stage 22/41 set qty (0 removes; stock cap) |
| `DELETE` | `/cart/items/:productId` | opaque session | Remove line |
| `DELETE` | `/cart` | opaque session | Clear |
| `POST` | `/cart/quote` | opaque session | Read-only, buyer-bound server quote; 120s expiry; no order or HARD stock reservation |
| `POST` | `/cart/checkout` | opaque session | Requires a valid `quoteId` from `/cart/quote`; revalidates cart/options/stock/prices before order creation; quote cannot be omitted |
| `POST` | `/cart/reorder` | opaque session | Fill cart from past order (optional `orderId`; else last DELIVERED) |
| `GET` | `/favorites` | opaque session | Stage 19/36/47 list; `name`; optional `?storeId=` |
| `POST` | `/favorites` | opaque session | Stage 19 save `{ storeId, productId }` |
| `DELETE` | `/favorites` | opaque session | Stage 30 clear all (`cleared`) |
| `POST` | `/favorites/to-cart` | opaque session | Stage 23/42/45/48 → cart (+ `quantity?`) |
| `DELETE` | `/favorites/:productId` | opaque session | Stage 19 unsave |

Adding an item from a different store returns **409 `CART_STORE_MISMATCH`** and preserves the existing cart. The buyer must explicitly clear/replace the cart first; UI conflict dialogs perform the clear only after confirmation. Reorder remains a separate explicit cart replacement operation. Checkout uses composition-root `createOrder` (reserve + price).
Checkout quote flow:
- Buyer requests `POST /cart/quote` with a real delivery pin, optional city hint, tip, promo and checkout instructions. Production derives an omitted city from the persisted cart store via monolith dependency injection; it never defaults to Gurgaon. A supplied/saved city must match the store's durable mapping or the request fails before fees or stock effects.
- Server validates buyer-specific grocery stock or restaurant sellability and serviceability, reads catalogue and active add-on prices, resolves delivery fee/surge/promo, and returns integer-paisa line totals + payable total.
- Quote is bound to the authenticated buyer, store, cart fingerprint and checkout options; it expires after 120 seconds. Response is `Cache-Control: private, no-store`.
- Quote creation is read-only: it does not create an order or reserve HARD stock.
- Buyer places the order with the returned `quoteId`. Server recomputes current stock, fees, promo and catalogue/add-on price fingerprint before calling order creation. Order module checks that fingerprint again immediately before stock reservation / DB create.
- Any cart/options/price/fee/promo drift fails with **409 `CHECKOUT_QUOTE_CHANGED`**; expired/missing/foreign quote fails with **409 `CHECKOUT_QUOTE_EXPIRED`**. Buyer must review a fresh quote and tap Pay again.
- Quote is deleted after successful order creation. Payment creation still uses the order's persisted `totalPaisa`, not a client amount.
- The HTTP checkout requires `quoteId`. Internal fixtures can call the service without it.
- **Durable demand layer (consolidation):** a quoted checkout first claims `(buyerId, quoteId)` in the `OrderCreationIdempotency` table (payload hash = cart+options fingerprints) before touching the TTL'd Redis quote. Commit after order creation; release on any pre-create failure; a committed claim replays the existing order instead of re-creating a duplicate after a crash between ORDER_COMMIT and the HTTP reply. Lost replies inside the 120s window also replay via the `faltu:checkout-quote-use:{quoteId}` marker (same intent) or fail `CHECKOUT_QUOTE_USED` (different intent / other buyer).


**Store-scoped serviceability gate** (flag `serviceability_enforcement`): shared quote/checkout preparation passes the server-owned final cart `storeId` (after any stock trim), city and pin to injected `assertCheckoutAllowed`. The composition root probes that exact outlet's per-store coordinates/radius, linked city hours and partner intake; a city/default-store hit cannot authorize a different restaurant. Missing/unconfigured outlets reject with **409** `NOT_SERVICEABLE`; out-of-range pins reject with `NOT_SERVICEABLE`; closed intake/hours reject with `STORE_CLOSED`. Failed gate leaves cart intact.

**Stage 14 lite tip:** optional `tipPaisa` (0–50000) when flag `tips_enabled`. Included in order total and `pricing.tipPaisa`.

**Stage 15 lite promo:** optional `promoCode` when flag `promos_enabled`. FREEDEL zeros fee; fixed discounts clamp to subtotal; min subtotal enforced.

Reorder uses injected `getOrderLinesForReorder` (monolith → order module).

## Availability at checkout

The server identifies the vertical from the outlet. For restaurants, adding or
increasing a line requires an open, approved kitchen and listed products at the
same outlet. Menu carts never use grocery stock or place grocery holds. A buyer
can still remove a withdrawn dish. Replacements and reorders validate the menu
before writing the basket. A failed check leaves the prior cart intact.

| Stock check result | Meaning | Buyer action |
|---|---|---|
| `ok: true`, `available: null` | The kitchen offers the dish. It has no inventory count. | Omit the count and allow another serving up to the ordinary order limit. |
| HTTP 409 `PRODUCT_NOT_AVAILABLE` or `STORE_NOT_ACCEPTING` | The product or kitchen is unavailable. | Review the outlet or remove the dish. |
| Numeric `available` | Grocery units usable on this line. Repeated lines draw from one balance in basket order. | Limit increases and review any short lines before checkout. |

For example, when two rows request two packs and one pack of the same product
and three packs are available, the API returns remaining counts of three and
one. Both rows fit. The buyer apps keep the units needed by the second row
when calculating the first row's increase limit. With only two packs, the
second row is short. Editing is still product-scoped. A quantity patch changes
the first matching line and removing a product removes all its rows. For a
short basket, the trim action preserves the quantities that fit. Match each
response by store and ordered product and
quantity pairs. A missing line or failed read leaves availability unknown. Update clients that
require numeric counts before rolling out the nullable response. The same
contract applies to `GET /cart?includeStock=true`, `GET /cart/stock-check` and
the stock result of `POST /cart/trim-stock`. Trimming validates restaurant
orders and preserves their options. It reduces or removes short grocery lines.

For groceries, each stock read includes shared AVAILABLE stock and only the
authenticated buyer’s unexpired SOFT quantity for the exact store and SKU.
This projection has no effect on the public catalog. On an increase, the
inventory transaction rechecks the buyer’s hold and reserves only the shortfall
to the target quantity. Two equal requests do not reserve the same quantity
twice. A failed cart save can leave a hold for reuse or expiry. A larger
competing request can still leave a surplus until expiry.

At placement, inventory takes each pack's valid held units first and the
remainder from shared stock. All lines become HARD in one transaction.
A failed debit rolls back the entire basket. When a reservation commits
before an interrupted insertion, retry the same intent with its original
unexpired quote. The locked claim and journal must match. A new quote cannot
count those HARD units. An expired, unlinked reservation needs
[inventory reconciliation](inventory.md).

## Editing and recovery

Before a decrease, removal or clear, the server snapshots the buyer’s SOFT
slot IDs and versions. After the cart write succeeds, inventory releases units
only from matching live slots. An increase changes the version even when it
reuses the entire hold. A delayed decrease therefore cannot free stock that
the new cart needs. Reuse alone does not extend the expiry time.
Expiry recovers surplus units after uncertain writes or skipped cleanup.

Each add, quantity change, removal, trim or clear uses the exact cart read
before validation. Redis creates missing keys with NX and compares existing
bytes before a write. Each write includes a private revision. A successful
clear or checkout stores a versioned empty cart with the existing seven-day
TTL. This prevents a delayed first add from repopulating a cleared cart. The
revision stays out of API responses. On 409 `CART_CHANGED`, reload the basket and
review the new quantity. Bulk updates still apply one line at a time. Explicit
full replacement and reorder validate the destination menu before replacing the basket.

With a configured adapter, a missing key means the shared cart is empty.
A storage failure or unreadable cart returns 503 with `details.code` set to
`CART_UNAVAILABLE`. Refresh before retrying a mutation. If checkout already
committed and the final cart read fails, use the order ID in
`CHECKOUT_ALREADY_PLACED`. Failure to read a supplemental replay marker alone
does not hide a committed success.

## Storage

| Layer | Role |
| --- | --- |
| Redis (`REDIS_URL`) | Primary; configured at monolith via `configureCartKv` / `configureFavoritesKv` |
| In-process Map | Used for carts only when no shared adapter is configured |

Cart key: `faltu:cart:{userId}` (7d). Favorites: `faltu:favorites:{userId}` (90d).
Pin: `faltu:buyer:pin:{userId}` (90d). Not durable across Redis flush / TTL expiry.
