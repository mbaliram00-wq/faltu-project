# Cart Module

**Last Updated:** 2026-07-25
**Status: Partial** — Redis-backed cart (key `faltu:cart:{userId}`, TTL 7d) with in-process fallback

**Implemented:** cart customizations (`POST /cart/items`, `PUT /cart`) — `CartItemCustomization[]` stored on cart lines and in `OrderItem.customizations` (Prisma `Json?` field). Schema validates `name` (1–64 chars), `value` (1–256 chars), `pricePaisa` (optional, nonnegative). Merge behavior: same `productId` adds quantities; customizations on new lines stored as-is.
**Package:** `@faltu/modules/cart` · **Mount:** `/cart`

## HTTP

| Method | Path | Auth | Behavior |
| --- | --- | --- | --- |
| `GET` | `/cart` | JWT | Current cart |
| `GET` | `/cart/stock-check` | JWT | Stage 25 AVAILABLE vs line qty |
| `POST` | `/cart/trim-stock` | JWT | Stage 26 reduce qtys / drop zero-stock lines |
| `GET` | `/cart/pin` | JWT | Stage 27/49 saved pin + optional `label` |
| `PUT` | `/cart/pin` | JWT | Stage 27/49 save lat/lng/citySlug/label |
| `DELETE` | `/cart/pin` | JWT | Stage 27 clear pin |
| `PUT` | `/cart` | JWT | Replace `{ storeId, items[] }` — items support `customizations[]` |
| `POST` | `/cart/items` | JWT | Add/merge line (Stage 44 stock cap); optional `customizations[]` |
| `PATCH` | `/cart/items` | JWT | Stage 50 bulk set quantities |
| `PATCH` | `/cart/items/:productId` | JWT | Stage 22/41 set qty (0 removes; stock cap) |
| `DELETE` | `/cart/items/:productId` | JWT | Remove line |
| `DELETE` | `/cart` | JWT | Clear |
| `POST` | `/cart/quote` | JWT | Server-priced preview; 120s owner/cart-bound quote; no stock reservation or cart mutation |
| `POST` | `/cart/checkout` | JWT | Requires one-time `quoteId`; rechecks cart/pricing before order creation; order + clear |
| `POST` | `/cart/reorder` | JWT | Fill cart from past order (optional `orderId`; else last DELIVERED) |
| `GET` | `/favorites` | JWT | Stage 19/36/47 list; `name`; optional `?storeId=` |
| `POST` | `/favorites` | JWT | Stage 19 save `{ storeId, productId }` |
| `DELETE` | `/favorites` | JWT | Stage 30 clear all (`cleared`) |
| `POST` | `/favorites/to-cart` | JWT | Stage 23/42/45/48 → cart (+ `quantity?`) |
| `DELETE` | `/favorites/:productId` | JWT | Stage 19 unsave |

Switching `storeId` on add clears previous lines. Checkout uses composition-root `createOrder` (reserve + price).
Checkout requires `POST /cart/quote` before `POST /cart/checkout`. Quote reads current server catalog/add-on prices, city fees, promo, surge and tip; returns a short-lived owner-bound `quoteId`, priced item rows and total. It does not reserve stock or mutate the cart. Checkout accepts the quote ID (not client price inputs), checks the stored cart snapshot and one-time quote, then compares the fresh order pricing to the quote before stock reservation. A changed amount returns `409 CHECKOUT_QUOTE_CHANGED`; a changed cart returns `409 CHECKOUT_CART_CHANGED`. Successful quote checkout is replay-safe for the quote TTL. Optional `citySlug` resolves fees via `getCityDeliveryFees` (config module). Fee is waived when subtotal ≥ free-delivery threshold; included in `order.totalPaisa`. Response `pricing` includes config fee, `subtotalPaisa`, `appliedDeliveryFeePaisa`, and `freeDeliveryApplied`.

**Stage 8 lite gate** (flag `serviceability_enforcement`): injected `assertCheckoutAllowed` rejects with **409** `NOT_SERVICEABLE` (pin out of radius) or `STORE_CLOSED` (outside city hours). Failed gate leaves cart intact.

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
