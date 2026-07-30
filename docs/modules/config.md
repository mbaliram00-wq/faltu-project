# Config Module

**Last Updated:** 2026-07-25  
**Status: Partial** — cities + flags + Stage 7 serviceability  
**Package:** `@faltu/modules/config` · **Mount:** `/config`  
**Target design:** [MULTI_CITY_CONFIG.md](../MULTI_CITY_CONFIG.md) · [FEATURE_FLAGS.md](../FEATURE_FLAGS.md) · [SERVICEABILITY.md](../SERVICEABILITY.md)

## HTTP

| Method | Path | Auth | Behavior |
| --- | --- | --- | --- |
| `GET` | `/config/cities` | JWT | List built-in cities (merged with Redis if set) |
| `GET` | `/config/cities/:slug` | JWT | One city (`gurgaon`, `bangalore`) |
| `GET` | `/config/serviceability` | JWT | `?lat=&lng=` (+ optional `citySlug`, `storeId`) |
| `GET` | `/config/promos` | JWT | List enabled promo codes (Stage 15) |
| `GET` | `/config/promos/:code` | JWT | One promo |
| `PATCH` | `/config/promos/:code` | admin | Update Redis overlay (Stage 16) |
| `GET` | `/config/flags` | JWT | List built-in feature flags (merged with Redis if set) |
| `GET` | `/config/flags/:key` | JWT | One flag by key |
| `PATCH` | `/config/flags/:key` | admin | Body `{ enabled?, killSwitch? }` writes Redis overlay |

## City fields (lite)

`slug`, `name`, `defaultStoreId`, `deliveryFeePaisa`, `freeDeliveryAbovePaisa`, `slaMinutes`, `openLocal`, `closeLocal`, `currency`, `timezone`, `lat`, `lng`, `radiusKm`

## Serviceability (Stage 7 lite)

Haversine distance from pin to city anchor ≤ `radiusKm` **and** open hours (`openLocal`–`closeLocal` in city timezone).  
Response: `{ lat, lng, serviceable, best, hits[] }` with `distanceKm`, `etaMinutes` (SLA when serviceable), `openNow`.

## Flag fields (lite)

`key`, `description`, `enabled`, `killSwitch`  
If `killSwitch` is true, effective `enabled` is always false.

### Built-in keys

| Key | Default | Notes |
| --- | --- | --- |
| `reorder` | on | Cart reorder |
| `add_items_after_checkout` | on | 5 min post-pay add lines |
| `auto_dispatch` | on | Least-load auto-assign |
| `typesense_search` | on | Prefer Typesense when URL set |
| `city_delivery_fees` | on | Checkout fee from city config |
| `buyer_returns` | on | Post-delivery return requests (24h) |
| `serviceability_enforcement` | on | Block checkout when closed / out of range |
| `auto_refund_on_return` | on | Ledger-refund payment on return complete |
| `auto_refund_on_cancel` | on | Ledger-refund payment on pre-delivery cancel |
| `auto_settle_on_refund` | on | Advance order to SETTLED after ledger refund |
| `tips_enabled` | on | Allow tipPaisa on cart checkout |
| `promos_enabled` | on | Allow promoCode on cart checkout |

## Promos (Stage 15 lite)

| Code | Kind | Notes |
| --- | --- | --- |
| `FREEDEL` | free_delivery | Zero delivery fee |
| `SAVE50` | fixed_discount | ₹50 off, min subtotal ₹100 |
| `WELCOME20` | fixed_discount | ₹20 off, min subtotal ₹50 |
| `PCT10` | percent_discount | 10% off, min subtotal ₹50 (Stage 16) |

Redis key `werone:promos` → map of code → partial promo. Admin PATCH merges overlay.

## Redis overlay

| Key | Value |
| --- | --- |
| `werone:city:{slug}` | JSON partial city object |
| `werone:flags` | JSON map: `flagKey` → `boolean` or partial `{ enabled?, killSwitch?, description? }` |

Fail-open if Redis missing/errors.

## Helpers

- `isFlagEnabled(key, deps)` — server-side convenience (returns false on unknown)
- Shared `kv.get` with cities (monolith injects Redis)

## Enforcement (monolith)

| Flag | When disabled |
| --- | --- |
| `reorder` | 409 on `POST /cart/reorder` (`FEATURE_DISABLED`) |
| `add_items_after_checkout` | 409 on `POST /orders/:id/items` |
| `auto_dispatch` | 409 on `POST /dispatch/auto-assign` |
| `city_delivery_fees` | Checkout fee forced to 0 |
| `typesense_search` | Search uses Postgres only |

## Not in Stage 5 lite

% rollout, targeting, process cache, client SDK, Postgres SoT for flags.
