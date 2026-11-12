# Config Module

**Last Updated:** 2026-11-12
**Status: Partial** — cities, flags, outlet-aware serviceability and GeoHash coverage management
**Package:** `@faltu/modules/config` · **Mount:** `/config`
**Target design:** [MULTI_CITY_CONFIG.md](../MULTI_CITY_CONFIG.md) · [FEATURE_FLAGS.md](../FEATURE_FLAGS.md) · [SERVICEABILITY.md](../SERVICEABILITY.md)

## HTTP

| Method | Path | Auth | Behavior |
| --- | --- | --- | --- |
| `GET` | `/config/cities` | JWT | List built-in cities (merged with Redis if set) |
| `GET` | `/config/cities/:slug` | JWT | One city (`gurgaon`, `bangalore`) |
| `GET` | `/config/serviceability` | JWT | `?lat=&lng=` (+ optional `citySlug`, `storeId`); GeoHash candidate index + exact outlet checks |
| `GET` | `/config/stores/:storeId/geo` | admin | Explicit outlet geo override; null when none is configured |
| `PATCH` | `/config/stores/:storeId/geo` | admin | Set outlet center/radius; automatically replaces GeoHash coverage with overlap-safe tile cleanup |
| `POST` | `/config/serviceability/reload` | admin | Recovery rebuild of city-anchor and outlet coverage tiles |
| `GET` | `/config/promos` | JWT | List enabled promo codes (Stage 15) |
| `GET` | `/config/promos/:code` | JWT | One promo |
| `PATCH` | `/config/promos/:code` | admin | Update Redis overlay (Stage 16) |
| `GET` | `/config/flags` | JWT | List built-in feature flags (merged with Redis if set) |
| `GET` | `/config/flags/:key` | JWT | One flag by key |
| `PATCH` | `/config/flags/:key` | admin | Body `{ enabled?, killSwitch? }` writes Redis overlay |

## City fields (lite)

`slug`, `name`, `defaultStoreId`, `deliveryFeePaisa`, `freeDeliveryAbovePaisa`, `slaMinutes`, `openLocal`, `closeLocal`, `currency`, `timezone`, `lat`, `lng`, `radiusKm`

## Serviceability (outlet-aware)

Redis GeoHash buckets narrow the candidate outlet set (resolution 7, fallback 6). They are a pre-filter only: exact Haversine distance, outlet radius, partner intake, restaurant approval and linked city opening hours are checked before a hit is marked serviceable.

For outlets with explicit coordinates, a missing outlet radius is 5 km in both the exact eligibility check and the index. City-anchor fallback keeps its configured city radius. Food and grocery hits remain independent by the outlet cuisine type.

Response: `{ lat, lng, scope, serviceable, best, hits[] }` with each hit's `storeId`, `distanceKm`, `radiusKm`, `etaMinutes` (configured SLA only when serviceable), `openNow` and `cuisine`.

Outlet geo changes write new coverage before the durable Store geometry, preserve overlapping tiles, and remove old-only tiles. If the Store write fails, the previous candidate coverage is restored best-effort. Exact database checks remain authoritative if Redis has stale candidate entries. The full index rebuild is a recovery action, not a required step after every outlet update.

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

Redis key `faltu:promos` → map of code → partial promo. Admin PATCH merges overlay.

## Redis overlay

| Key | Value |
| --- | --- |
| `faltu:city:{slug}` | JSON partial city object |
| `faltu:flags` | JSON map: `flagKey` → `boolean` or partial `{ enabled?, killSwitch?, description? }` |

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
