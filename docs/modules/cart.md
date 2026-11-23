# Cart Module

**Last Updated:** 2026-11-12
**Status: Partial** — Redis-backed cart (key `faltu:cart:{userId}`, TTL 7d) with in-process fallback

**Implemented:** cart customizations (`POST /cart/items`, `PUT /cart`) — `CartItemCustomization[]` stored on cart lines and in `OrderItem.customizations` (Prisma `Json?` field). Schema validates `name` (1–64 chars), `value` (1–256 chars), `pricePaisa` (optional, nonnegative). Merge behavior: same `productId` adds quantities; customizations on new lines stored as-is.
**Package:** `@faltu/modules/cart` · **Mount:** `/cart`

## HTTP

| Method | Path | Auth | Behavior |
| --- | --- | --- | --- |
| `GET` | `/cart` | opaque session | Current cart |
| `GET` | `/cart/stock-check` | opaque session | Stage 25 AVAILABLE vs line qty |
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
- Server validates current AVAILABLE stock and serviceability, reads catalogue and active add-on prices, resolves delivery fee/surge/promo, and returns integer-paisa line totals + payable total.
- Quote is bound to the authenticated buyer, store, cart fingerprint and checkout options; it expires after 120 seconds. Response is `Cache-Control: private, no-store`.
- Quote creation is read-only: it does not create an order or reserve HARD stock.
- Buyer places the order with the returned `quoteId`. Server recomputes current stock, fees, promo and catalogue/add-on price fingerprint before calling order creation. Order module checks that fingerprint again immediately before stock reservation / DB create.
- Any cart/options/price/fee/promo drift fails with **409 `CHECKOUT_QUOTE_CHANGED`**; expired/missing/foreign quote fails with **409 `CHECKOUT_QUOTE_EXPIRED`**. Buyer must review a fresh quote and tap Pay again.
- Quote is deleted after successful order creation. Payment creation still uses the order's persisted `totalPaisa`, not a client amount.
- Legacy checkout callers may omit `quoteId` during migration; buyer-mobile supplies it.
- **Durable demand layer (consolidation):** a quoted checkout first claims `(buyerId, quoteId)` in the `OrderCreationIdempotency` table (payload hash = cart+options fingerprints) before touching the TTL'd Redis quote. Commit after order creation; release on any pre-create failure; a committed claim replays the existing order instead of re-creating a duplicate after a crash between ORDER_COMMIT and the HTTP reply. Lost replies inside the 120s window also replay via the `faltu:checkout-quote-use:{quoteId}` marker (same intent) or fail `CHECKOUT_QUOTE_USED` (different intent / other buyer).


**Store-scoped serviceability gate** (flag `serviceability_enforcement`): shared quote/checkout preparation passes the server-owned final cart `storeId` (after any stock trim), city and pin to injected `assertCheckoutAllowed`. The composition root probes that exact outlet's per-store coordinates/radius, linked city hours and partner intake; a city/default-store hit cannot authorize a different restaurant. Missing/unconfigured outlets reject with **409** `NOT_SERVICEABLE`; out-of-range pins reject with `NOT_SERVICEABLE`; closed intake/hours reject with `STORE_CLOSED`. Failed gate leaves cart intact.

**Stage 14 lite tip:** optional `tipPaisa` (0–50000) when flag `tips_enabled`. Included in order total and `pricing.tipPaisa`.

**Stage 15 lite promo:** optional `promoCode` when flag `promos_enabled`. FREEDEL zeros fee; fixed discounts clamp to subtotal; min subtotal enforced.

Reorder uses injected `getOrderLinesForReorder` (monolith → order module).

## Storage

| Layer | Role |
| --- | --- |
| Redis (`REDIS_URL`) | Primary; configured at monolith via `configureCartKv` / `configureFavoritesKv` |
| In-process Map | Fallback if Redis errors; always used in unit tests |

Cart key: `faltu:cart:{userId}` (7d). Favorites: `faltu:favorites:{userId}` (90d).
Pin: `faltu:buyer:pin:{userId}` (90d). Not durable across Redis flush / TTL expiry.
