# Stage 5 Lite Checklist

**Last Updated:** 2026-07-25  
**Status: Implemented** — Stage 5 **lite** done enough (flags read/write + Redis + domain kill switches + admin UI)

> Complements Stage 1–4 checklists. Live map: [IMPLEMENTATION_STATUS.md](./IMPLEMENTATION_STATUS.md)  
> Target design: [FEATURE_FLAGS.md](./FEATURE_FLAGS.md)

---

## A. Feature flags (done enough)

| # | Check | How |
| --- | --- | --- |
| A1 | List flags | `GET /config/flags` → built-in keys (`reorder`, `add_items_after_checkout`, …) |
| A2 | Get flag | `GET /config/flags/reorder` → `{ key, description, enabled, killSwitch }` |
| A3 | Redis overlay | Optional `SET faltu:flags '{"reorder":false}'` or `{"reorder":{"killSwitch":true}}` |
| A4 | Kill switch | `killSwitch: true` forces `enabled: false` |
| A5 | Fail-open | Bad/missing Redis → code defaults |
| A6 | Client | `@faltu/api-client` `listFlags` / `getFlag` / `updateFlag` |
| A7 | Admin write | `PATCH /config/flags/:key` admin only → Redis `faltu:flags` |
| A8 | Admin UI | admin-web feature flags panel (On / Off / Kill / Unkill) |
| A9 | Smoke | `pnpm demo:e2e` flags list + admin PATCH typesense_search off→on |

---

## B. Server-side enforcement (done enough)

| Flag | Behavior when off | HTTP |
| --- | --- | --- |
| `reorder` | `POST /cart/reorder` → 409 `FEATURE_DISABLED` | 409 |
| `add_items_after_checkout` | `POST /orders/:id/items` → 409 | 409 |
| `auto_dispatch` | `POST /dispatch/auto-assign` → 409 | 409 |
| `city_delivery_fees` | Checkout ignores city fee (fee 0) | soft |
| `typesense_search` | Search forces Postgres backend | soft |
| `buyer_returns` | `POST /orders/:id/return` → 409 | 409 |
| `serviceability_enforcement` | Checkout skips hours/pin gate | soft |
| `auto_refund_on_return` | Return completes without ledger refund | soft |
| `auto_refund_on_cancel` | Cancel skips ledger refund | soft |
| `auto_settle_on_refund` | Refund skips auto-settle advance | soft |
| `tips_enabled` | Checkout zeroes tip | soft |
| `promos_enabled` | Checkout ignores promo | soft |
| `cart_stock_check` | Cart ops skip stock checks/holds | soft |
| `soft_stock_hold` | Cart add skips SOFT TTL hold | soft |
| `require_pin` | Checkout skips pin gate | soft |

All 15 defaults in `packages/modules/config/src/defaults.ts` have live read sites (none dead).

Monolith injects `isFeatureEnabled` from `isFlagEnabled` + Redis `faltu:flags`.

---

## C. Quality gate

| # | Check | How |
| --- | --- | --- |
| C1 | `pnpm typecheck` | |
| C2 | `pnpm test` | |
| C3 | `pnpm check:api-contract` | |

---

## D. Deferred (full FEATURE_FLAGS.md)

- Percentage / cohort / geo targeting on **other** flag surfaces — rollout/cohorts/geoAreas targeting is live on `FeatureFlag` (config module)
- App-facing flag SDK — `@faltu/feature-flags` client SDK removed 2026-08 (zero consumers; flags read server-side via config module or `@faltu/api-client`)

Done since this checklist: PostgreSQL SoT (`FeatureFlag` model), Redis overlay pub/sub invalidation (`faltu:flags:invalidate`), targeting (rollout/cohorts/geoAreas).
