# PonyTail Debt Ledger

Every deliberate `ponytail:` shortcut in the codebase, collected so a deferral
can't quietly become permanent. Convention: `ponytail: <ceiling>, <upgrade path>`.

Generated 2026-08-16 from grep of `(//|#) ponytail:` markers (source of truth:
the comments themselves; re-run `grep -rnE '(#|//) ?ponytail:' .` to refresh).

Rows tagged `no-trigger` name no upgrade path or trigger — those are the rot risk.

## apps/backend/monolith/src/server.ts

- resolved 2026-08-21: private-labels mix report now feeds from delivered OrderItems (30d) joined to PL overlay KV via `salesMixFromItems`; ceiling: single aggregate query, split per-store or precompute if a dashboard needs it.

- `:145` one-hop trust for real client IP behind Caddy. ceiling: trusts X-Forwarded-For blindly. upgrade: none. no-trigger
- `:238` subscriber connection never carries commands. ceiling: ws channel single-purpose. upgrade: none. no-trigger
- `:240` nothing experimental mounts in prod even if flag set by accident. ceiling: prototype isolation via code. upgrade: none. no-trigger
- `:454` JSON string read-modify-write. ceiling: same race as velocityKv windows. upgrade: none named. no-trigger
- `:673` placeholder SVGs for products without images. ceiling: uuid placeholder art. upgrade: none. no-trigger
- `:898` D.1 vision seam stays undefined. ceiling: text-only Ollama. upgrade: wire a vision-capable provider into the seam
- `:1283` geo demographics seam, neutral defaults. ceiling: flat population/purchasing/competitor signals. upgrade: wire census-tile source
- `:1293` flat metric series. ceiling: no signal in store-viability charts. upgrade: ops wires real metric series
- `:1322` OTP code logged for dev. ceiling: no SMS/WhatsApp send. upgrade: ops wires SMS/WhatsApp gateway
- `:1868` no PACKED_at column — updatedAt proxies it. ceiling: updatedAt not exact PACKED time. upgrade: none. no-trigger

## packages/modules/kitchen/src/index.ts

- resolved 2026-08-21: hours are city-TZ-aware (`citySlug` + injected `cityTimezone`, `@faltu/utils/time`); UTC fallback kept for kitchens without a city slug.

## apps/support-web/src/main.ts

- resolved 2026-08-21: live push via connectOpsSocket (ops:orders); 120s reconciliation poll remains.

- `:664` 30s poll instead of ws for CS console. ceiling: 30s staleness. upgrade: none. no-trigger

## apps/partner-web/src/main.ts

- resolved 2026-08-21: live push via connectOpsSocket (ops:orders); 120s reconciliation poll remains.

- `:405` 30s poll instead of ws for stage-1 console. ceiling: 30s staleness. upgrade: none. no-trigger

## apps/manager-web/src/main.ts

- resolved 2026-08-21: live push via connectOpsSocket (ops:orders); 120s reconciliation poll remains.

- `:344` 30s poll beats ws wiring; buyer keeps ws. ceiling: 30s staleness. upgrade: none. no-trigger

## apps/rider-web/src/main.ts

- resolved 2026-08-21: live push via connectOpsSocket on user:{sub} (dispatch.assigned); 120s reconciliation poll remains.

- `:432` 30s poll instead of ws for rider console. ceiling: 30s staleness. upgrade: none. no-trigger

## apps/picker-web/src/main.ts

- resolved 2026-08-21: live push via connectOpsSocket (ops:orders); 120s reconciliation poll remains.

- `:233` 30s poll instead of ws for stage-1 console. ceiling: 30s staleness. upgrade: none. no-trigger

## apps/admin-web/src/main.ts

- resolved 2026-08-21: live push via connectOpsSocket (ops:orders); 120s reconciliation poll remains.

- `:799` 30s poll instead of ws for ops console. ceiling: 30s staleness. upgrade: none. no-trigger

## packages/utils/src/validate.ts

- `:18` Object.assign workaround — Node 24 query getter-only. ceiling: assignment throws. upgrade: none. no-trigger

## packages/utils/src/dpop.ts

- `:77` alg pinned ES256. ceiling: single key type. upgrade: extend list as key types ship

## packages/session-manager/src/index.ts

- `:275` indexes as JSON arrays in one key. ceiling: fine at current scale. upgrade: Redis SET/SADD/SREM past 4-digit session counts

## packages/ai-gateway/src/mcp-rpc.ts

- `:1` Streamable-HTTP single-request mode. ceiling: JSON-RPC batches (arrays) rejected -32600; no server-push GET stream (405). upgrade: add batch array handling + SSE push when a client demands either.

## packages/modules/risk-engine/src/order-fraud.ts

- `:99` deviceId proxies the account. ceiling: fingerprint events carry no buyer id. upgrade: none. no-trigger
- `:354` read-modify-write on fingerprint window. ceiling: concurrent orders can undercount (flag, not block). upgrade: Lua script when velocity scoring goes hot

## packages/modules/payment/src/refund-engine.ts

- `:28` static refund rules only. ceiling: no ML review. upgrade: ML layer when manual-review queue volumes demand

## packages/modules/payment/index.js

- `:2` old-style wrapper for tsx/NodeNext symlink exports. ceiling: wrapper indirection. upgrade: none. no-trigger

## packages/modules/order/index.js

- `:2` same exports wrapper. ceiling: wrapper indirection. upgrade: none. no-trigger

## packages/modules/inventory/index.js

- `:2` same exports wrapper. ceiling: wrapper indirection. upgrade: none. no-trigger

## packages/modules/scim/src/index.ts

- `:294` master lists as JSON arrays in one key. ceiling: fine for enterprise counts. upgrade: Redis SET/SMEMBERS past 5 digits

## packages/modules/scim/src/routes.ts

- `:21` lazy schema init avoids ESM TDZ. ceiling: laziness indirection. upgrade: none. no-trigger

## packages/modules/catalog/src/typesense.ts

- `:21` single-trial half-open circuit. ceiling: one probe per half-open. upgrade: none (spec 18.3 pinned). no-trigger

## packages/modules/catalog/src/service.ts

- `:1223` sequential embedding calls. ceiling: bounded Ollama load. upgrade: parallelize if reindex volume grows

## packages/modules/dispatch/src/location.ts

- `:36` TTL sweeper 60s = offline. ceiling: one ping refreshes whole bucket TTL. upgrade: none. no-trigger

## packages/modules/dispatch/src/geo-index.ts

- `:11` read-time freshness filter. ceiling: busy-cell stale riders linger 90s. upgrade: revisit when trip history exists

## packages/modules/dispatch/src/routes.ts

- `:800` no batch endpoint. ceiling: no rider history API. upgrade: add when something consumes history

## packages/modules/dispatch/src/surge.ts

- resolved 2026-08-21: per-city band VALUES hot-updatable via city config `peakBands`; zone→city mapping wired in monolith (`peakBandsForCell`: nearest anchor within radius + ~1km). Remaining ceiling: default table still IST ranges until order data justifies per-city tuning.

## packages/modules/dispatch/src/batch.ts

- `:92` greedy nearest-first, no rebalancing. ceiling: suboptimal bundles. upgrade: none. no-trigger

## packages/modules/dispatch/src/service.ts

- `:1503` one derived-speed check covers hex-jump. ceiling: 5 hexes/5s heuristic. upgrade: none. no-trigger

## packages/modules/kitchen/src/index.ts

- `:134` wall-clock hours with UTC test components. ceiling: city-TZ mismatch. upgrade: city-TZ mapping when multi-city config lands

## packages/modules/map-match/src/index.ts

- resolved 2026-08-21: window keys carry a 600s TTL (`windowTtlSec` opt; redisKv EX) — stalled riders can no longer leak keys.

---

**38 markers, 22 with no trigger.**

No-trigger cluster notes: the 6 `30s poll` console rows share one trigger (ws wiring when ws-gateway is ready); the 3 `index.js` wrappers are a tooling workaround with no named end state.