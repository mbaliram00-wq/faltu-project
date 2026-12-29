# Config Module

**Last Updated:** 2026-11-15
**Status: Partial** — cities + flags + Stage 7 serviceability
**Package:** `@faltu/modules/config` · **Mount:** `/config`
**Target design:** [MULTI_CITY_CONFIG.md](../MULTI_CITY_CONFIG.md) · [FEATURE_FLAGS.md](../FEATURE_FLAGS.md) · [SERVICEABILITY.md](../SERVICEABILITY.md)

## HTTP

| Method | Path | Auth | Behavior |
| --- | --- | --- | --- |
| `POST` | `/config/city-launch-drafts` | admin | Save a validated **inactive** DRAFT-only city proposal, without guessed defaults |
| `GET` | `/config/city-launch-drafts/:slug` | admin | Read draft + `readiness` (required settings, validation blockers and `publishAllowed:false`); never activates a city |
| `GET` | `/config/cities` | opaque session | List built-in cities (merged with Redis if set) |
| `GET` | `/config/cities/:slug` | opaque session | One city (`gurgaon`, `bangalore`) |
| `GET` | `/config/serviceability` | opaque session | `?lat=&lng=` (+ optional `citySlug`, `storeId`) |
| `GET` | `/config/promos` | opaque session | List enabled promo codes (Stage 15) |
| `GET` | `/config/promos/:code` | opaque session | One promo |
| `PATCH` | `/config/promos/:code` | admin | Update Redis overlay (Stage 16) |
| `GET` | `/config/flags` | opaque session | List built-in flags merged with PostgreSQL rows and the Redis overlay |
| `GET` | `/config/flags/:key` | opaque session | One effective flag; PostgreSQL rows are cached for 60s when configured, Redis overlay wins |
| `PATCH` | `/config/flags/:key` | admin | Validated flag patch; writes PostgreSQL + Redis when configured and publishes cache invalidation |

## City fields (lite)

`slug`, `name`, `defaultStoreId`, `deliveryFeePaisa`, `freeDeliveryAbovePaisa`, `slaMinutes`, `openLocal`, `closeLocal`, `currency`, `timezone`, `lat`, `lng`, `radiusKm`

## Serviceability (Stage 7 lite)

Compare the raw Haversine distance from the pin to outlet coordinates (or a legacy city anchor) with the smallest of 5 km, city and outlet limits. Return this effective `radiusKm` and round `distanceKm` only for display. City hours and partner intake must also allow service.
Response: `{ lat, lng, serviceable, best, hits[] }` with `distanceKm`, `etaMinutes` (SLA when serviceable), `openNow`.

## Flag fields (lite)

`key`, `description`, `enabled`, `killSwitch`
If `killSwitch` is true, effective `enabled` is always false.

### Built-in keys

| Key | Default | Notes |
| --- | --- | --- |
| `reorder` | on | Cart reorder |
| `add_items_after_checkout` | **off** | 5-minute post-pay add lines; keep disabled until request-scoped idempotency and recovery are verified (#229) |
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

## Feature-flag storage and fallback

- Built-in defaults live in `packages/modules/config/src/defaults.ts`.
- PostgreSQL `FeatureFlag` rows are the durable source when `prisma` is supplied; rows are cached in-process for 60 seconds.
- Redis `faltu:flags` is the hot/emergency overlay and wins over the database row.
- Admin `updateFlag` writes the PostgreSQL row and Redis overlay when both dependencies are configured, then publishes `faltu:flags:invalidate`.
- If the DB read fails, evaluation falls back to code defaults; if the Redis overlay is unavailable or malformed, the DB/default value remains. Do not describe this as globally fail-closed: safety depends on each flag's code default and kill-switch state.

| Key | Value |
| --- | --- |
| `faltu:city:{slug}` | JSON partial city object |
| `faltu:flags` | JSON map: `flagKey` → `boolean` or partial `{ enabled?, killSwitch?, description? }` |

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

Full experimentation analytics and a dedicated client SDK are not part of the lite implementation. PostgreSQL persistence, 60-second DB-row cache, Redis overlay precedence and invalidation are implemented in the config module.
