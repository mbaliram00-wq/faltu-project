# Implementation Status vs Architecture

**Last Updated:** 2026-08-14  
**Status: Partial** — honest map. Code wins over this file; this file wins over ROADMAP/ARCHITECTURE.

> **Rule:** ✅ = durable store (Prisma/Redis product path) + mounted route + automated test/smoke.  
> 🧪 = prototype (in-memory/`mem*Kv`, heuristic “AI”, shell UI).  
> ❌ = not built.  
> Stage theater (STAGE6–530 checklists) removed 2026-08-08 (recoverable from git history).

---

## Where we actually are

| Bar | State |
| --- | --- |
| **Stage 1 MVP** (order→pay→pick→dispatch→deliver, cart, catalog PG, WS) | ✅ Local / demo |
| **Stage 2–5 lite** (flags, fees, reorder, add-items) | ✅ Enough for local |
| **Identity / B2B / AI / DR / ads / BNPL…** | 🧪 Off by default (`ENABLE_PROTOTYPES=true` to mount) |
| **Production** (HTTPS, real PSP, push, multi-region, alerting) | ❌ |
| **Dev login** | ✅ `POST /auth/dev-login` (non-prod) |
| **Mock PSP seam** | ✅ webhook secret/HMAC + `mockPspWebhook` |
| **Stock reserve race** | ✅ conditional `updateMany` + cart SOFT TTL hold (`soft_stock_hold` flag) |

Sign-off: [STAGE1_CHECKLIST.md](./STAGE1_CHECKLIST.md). Prototypes policy: [PROTOTYPES.md](./PROTOTYPES.md).

---

## Services / modules

### ✅ Live (spine)

| Component | Code | Store | Notes |
| --- | --- | --- | --- |
| Monolith HTTP | `apps/backend/monolith` | — | Express edge; mounts spine + prototypes |
| WebSocket gateway | `apps/backend/ws-gateway` | Redis pub/sub | JWT `?token=` auth (own-channel subscribe only), multi-socket per user, `pnpm ws:smoke` |
| Order | `packages/modules/order` | Prisma | State machine + events |
| Payment | `packages/modules/payment` | Prisma | Checkout/webhook idempotency; **real Razorpay refunds (A3.5)** when `RAZORPAY_KEY_ID`/`KEY_SECRET` set (`createRefund` + webhook HMAC `x-razorpay-signature`; refund failure → 409 `REFUND_FAILED`, ledger untouched), ledger-only dev fallback |
| Payout settlement | `packages/modules/payout-settlement` | Prisma | C1/C2 weekly rider + partner settlement calc (15% fee; partner leg keyed on `Store.partnerId`), idempotent payouts, fraud clawbacks, PSP report reconciliation (MATCHED/PENDING_REVIEW/MISMATCH_*) |
| Inventory | `packages/modules/inventory` | Prisma StockSlot | reserve/release/consume |
| Catalog | `packages/modules/catalog` | Prisma | PG search default; Typesense optional client |
| Cart | `packages/modules/cart` | Redis | `werone:cart:*` |
| Dispatch | `packages/modules/dispatch` | Prisma + Redis geo | Manual/auto-assign + **DispatchOffer lifecycle** (offer/accept/expire); offers ranked by **weighted 6-factor RiderScore** (DELIVERY_MATCHING.md) with score+factors audit on the offer row; not H3 matching product |
| Notification | `packages/modules/notification` | Prisma + WS | Inbox + broadcast + **best-effort outbound providers** (`deliverChannels`: FCM push via `FCM_SERVICE_ACCOUNT`, SMS/email webhooks via `SMS_WEBHOOK_URL`/`EMAIL_WEBHOOK_URL`, console fallback; wired to order-status + substitution events) + **device-token registry** (`PUT /notifications/devices`; per-user latest wins) + **SETNX idempotent fan-out** (24h key per notification id) + **preference center** (`GET/PUT /notifications/preferences` — channel toggles + quiet hours, applied before fan-out) |
| Config / flags | `packages/modules/config` | Postgres `FeatureFlag` SoT + Redis overlay | Cities, flags (rollout/targeting), serviceability (**per-store coords/radius live** via `PATCH /config/stores/:storeId/geo`), promos |
| Returns | `packages/modules/returns` | Prisma | Request/verify/reject + **partial-line returns** (`orderItemIds`, line-level refund → `Payment.refundedAmountPaisa`; `UNDERWEIGHT`/`MISSING` codes live on both routes) |
| Compliance (welfare) | `packages/modules/compliance` | Prisma | Accrual + filings records |
| `@faltu/api-client` | `packages/api-client` | — | Fetch client; surface > openapi in places |
| Buyer / admin web | `apps/buyer-web`, `admin-web` | — | Real Vite UIs |
| Other role Vite UIs | `apps/*-web` | — | Thin but runnable |
| Expo shells | `apps/*-mobile` | — | Shells, not full product apps |

### 🧪 Prototype (mounted or packaged; mem KV / heuristics)

| Component | Code | Why not ✅ |
| --- | --- | --- |
| Passkey | `packages/modules/passkey` | Ceremony helpers + `memPasskeyKv`; not full IdP product |
| Session manager | `packages/session-manager` | Redis-capable; still early |
| Risk engine | `packages/modules/risk-engine` | Rule scores; no real IP feed |
| SCIM | `packages/modules/scim` | RFC-shaped CRUD on KV |
| Policy ABAC/ReBAC | `packages/modules/policy` | Static matrix seam, not OpenFGA/OPA |
| BFF / DPoP utils | `packages/utils` | Code present; not production cookie domain story |
| Supplier / kitchen / pharmacy | `packages/modules/{supplier,kitchen,pharmacy}` | `mem*Kv` domain toys |
| Subscriptions / BNPL / ads / gourmet / private-label | same pattern | KV + math, no finance/PSP/ledger depth |
| Partners webhooks | `packages/modules/partners` + `packages/modules/webhooks` | Inbound HMAC primitives; outbound delivery (signed, retry, auto-disable) live |
| Content moderation | `packages/modules/moderation` | Stage 1 pre-filter + policy engine + review queue live (`/moderation` admin); ML classifier (keyword + LLM seam) + reply suggestions live; image/ticket classifiers ❌ |
| Images | `packages/modules/images` | URL/meta helpers; no sharp/CDN pipeline live |
| Pick path | `packages/modules/pickpath` | Algorithms; ops product thin. **Robotics leg:** tier planning (manual 80-100 / AMR 120-150 / ASRS 200-400 picks-hr), fleet sizing, <50% capacity → manual fallback, predictive maintenance (battery/motor/LiDAR) — `/robotics`, KV; AMR gRPC control plane + Redpanda triggers ❌ |
| Shopping assistant | `packages/modules/shopping-assistant` | 7-stage graph defaults to heuristics |
| AI gateway | `packages/ai-gateway` | Interface + mock/Ollama seams |
| MCP gateway | `packages/mcp-gateway` | stdio JSON-RPC tools |
| Search RRF | `packages/modules/search-rrf` | Fusion helper; Typesense infra deferred |
| Experiments “7-agent” | `packages/modules/experiments` | Stats toys; always hold |
| DR controller | `packages/modules/dr` | Failover state machine on KV; no multi-region PG |
| `*-app` domain shells | `apps/*-app` | `createApiClient` wrappers; “UI not bundled” |
| Ad platform app | `apps/ad-platform` | Shell |
| Private labels | `packages/modules/private-labels` | Brand registry + product margin overlay (25-40% band, Noice 25% mix benchmarks); KV, no catalog/POS/demand integration |
| Retail media | `packages/modules/retail-media` | Campaign builder (sponsored search/cart injection/brand showcase/push) + delivery stats; true (net-price) vs platform (MRP) ROAS with overstatement %; bid bands CPC ₹2-22/CPM ₹120-850; KV, no auction/serving/PSP |
| BNPL / Pay Later | `packages/modules/bnpl` | Credit lines from account age (₹5k base, +₹500/yr cap ₹20k), 30-day eligibility floor, 3x/6x installment schedules, credit lock, pay-off, delinquency tracking; KV, no PSP/ledger/SIM integration |

### ❌ Planned / deferred

| Item | Notes |
| --- | --- |
| Delivery matching (H3) | 🧪 Weighted RiderScore live on offer path (Haversine ETA proxy; surge/rating/buyer-ETA as injected seams); **Valhalla ETA seam live** — `@faltu/modules/eta` `createEtaProvider` (road-network `sources_to_targets` when `VALHALLA_URL` set, haversine fail-open on engine error, straight-line otherwise) feeds `etaToStoreMin`/`etaToBuyerMin` factors; H3 res-9 hex index + kRing nearest-rider query live on `GET /dispatch/nearest` (k_ring ≤ 4, 422 OUT_OF_BOUNDS, 400 over-budget). Hungarian batch solver live (`solveBatchAssignment`, O(n³) Kuhn–Munkres, greedy fallback >100 riders, brute-force-verified); 500ms peak-window collector live (`collector.ts`, peak-gated, Hungarian flush, admin status/flush/peak-override routes). Valhalla dev server live (docker-compose platform profile; verified /status); map-match daemon still ❌ |
| Location ingestion pipeline | 🧪 Validated ingest: bounds/freshness + speed & teleport anomaly guards (422 `SPEED_ANOMALY`/`HEX_JUMP_ANOMALY`; stale pings rejected 400), telemetry fields (speed/heading/accuracy/battery), geohash index + H3 res-9 membership, per-rider 1 ping/5s throttle (429 RATE_LIMITED + Retry-After). **`location.ping` bus event live** (Redpanda integration — emitted after every validated fix via the injected bus sink; fleet-ops/map-match consumers still ❌). Map-match/Scylla still ❌ |
| Recommendations service | 🧪 Co-purchase + popularity on OrderItem history (`GET /stores/:storeId/recommendations`); :3020 ONNX re-ranker ❌ |
| Dynamic pricing | 🧪 Rule-based surge multiplier live (`GET /dispatch/surge`; demand/supply × peak × rain, cap 3.0) feeding Delivery Matching; **surge zone detection live** (`GET /dispatch/surge/zones` — H3 res-7 demand×supply cells, per-zone multiplier; offer path consumes the store's zone via `getZoneSurgeMultiplier`); fee itemization live at checkout (surge applied to city delivery fee, `surgeMultiplier`/`surgeFeePaisa`/charged `deliveryFeePaisa` persisted on Order). ML/weather feed ❌ (5-min zone precompute cache live — `precomputeZoneSurgeCache` startup + interval writer, cache-first seam read) |
| Fraud ML | 🧪 Tier-1 order fraud rules live (`FraudScore` audit per order): temporal-anomaly (new account + late night) + amount-spike (3σ / 7-day) + device/address velocity (Redis TTL windows: >2 accounts/address/1h, >5 accounts/device/24h; `deviceId`+`deliveryAddress` persisted on Order). Tier-2 code-able ML ensemble live (`deviceVelocityScore` × rules 0.7/0.3, per-device 24h fingerprint window `werone:fraud:events:{deviceId}` → `tier2.velocityScore`/`tier2.score` on verdict; absent window → velocity 0, still blended). Tier-3 LLM advisory live (rules score > 0.6 → Ollama/qwen via `@faltu/ai-gateway`, logged `llmScore`/`llmReasoning`/`llmSuggestion`, decision never changed; `LLM_ENABLED=1`). Card velocity (needs PSP card fingerprint) + Tier-2 LSTM half ❌ |
| Separate API gateway process | Monolith is edge |
| Header API versioning product | 🧪 Live on monolith: `Accept-Version` negotiation (date format), `WerOne-Version`/`WerOne-Latest-Version`/RFC 9745 `Deprecation`/RFC 8594 `Sunset` headers, 410 `version_sunset` + 400 `unknown_version`. Two versions served (2026-07-01 deprecated, 2026-08-01 current); per-version handler fork live on `GET /orders` (v2 `{ orders, meta }` shape) |
| Redpanda / Temporal / Scylla | Redpanda ✅ dev (compose platform profile :19092) — `@faltu/modules/event-bus`: ws:broadcast mirror + `location.ping` / `notification.created` / `fraud.verdict` domain events (bus sink injected at monolith; Redis/Postgres stay SoT), consumers: ws-gateway fan-out + monolith bus monitor. Analytics events leg ❌ (no emission surface). Temporal/Scylla ❌ |
| HTTPS termination / alerting / paging | Local HTTP only |
| Real PSP + FCM/APNs/SMS | — |

---

## Prisma models (durable OLTP)

`Store` `Product` `User` `Order` `OrderEvent` `OrderItem` `Payment` `ProcessedWebhook` `DispatchAssignment` `DispatchOffer` `StockSlot` `Picklist` `PicklistItem` `Notification` `WelfareAccrual` `WelfareFiling` `ReturnRequest` `FraudScore` `FeatureFlag` `PartnerWebhook` `ModerationRule` `ModerationReview` `PayoutSettlement` `Payout` `PayoutClawback` `FinancialSettlement`

Anything not backed here is KV/prototype until a migration lands.

---

## ADR honesty

| ADR | Claim vs reality |
| --- | --- |
| 002/010 Order SM | ✅ |
| 005 Paisa | ✅ |
| 011 Webhook idempotency | ✅ (ledger) |
| 013 Layering / 015 monolith | ✅ spine |
| 021 AI assistant | 🧪 graph + fallbacks |
| 023–028 identity stack | 🧪 seams |
| 029 Typesense | 🧪 client; PG default |
| 030 Redpanda | ✅ bus live (dev compose; mirror + domain events) |
| 031 PG OLTP | ✅ |
| 032 Expo | 🧪 shells |
| 035 Temporal | ❌ |
| 036 API GW process | ❌ |
| 037 Redis sessions | 🧪/partial |
| 039 Geohash | ✅ dispatch index |
| 040–041 maps/location | ❌ / partial pings |

---

## HTTP surface

**Spine (use these):** `/health` `/me` `/orders*` `/payments*` `/inventory*` `/stores*` `/catalog/search` `/cart*` `/favorites*` `/config*` `/notifications*` `/dispatch*` `/returns*` `/compliance*`

**Prototype mounts (exist, not product):** `/auth/*` passkey/sessions, `/supplier*` `/kitchen*` `/pharmacy*` `/subscriptions*` `/gourmet*` `/assistant*` `/images*` `/pickpath*` `/dr*` `/experiments*` `/private-labels*` `/retail-media*` `/robotics*` `/bnpl*` (+ SCIM if mounted)

Contract drift: `pnpm check:api-contract` — openapi covers all spine routes; prototype groups stay out of contract by policy.

---

## Infrastructure

| Component | Status |
| --- | --- |
| PostgreSQL + Redis (compose) | ✅ local |
| CI typecheck/lint/test/build | ✅ |
| Docker images monolith/ws | ✅ CI |
| Redpanda / Temporal / multi-region | ❌ |
| HTTPS / alerting / SLO burn | ❌ |
| `/metrics` basic counters | ✅ basic |

---

## Documentation accuracy

| Doc | Trust |
| --- | --- |
| This file + code | High |
| STAGE1–5 checklists | High (lite) |
| API.md / openapi | Partial (spine) |
| ROADMAP.md | **Aspirational** — not ship log |
| ARCHITECTURE.md | Mixed target design |
| old CHANGELOG | Historical noise only |
| apps/* product specs | Often aspirational |

---

## Smoke (spine)

```bash
make setup && make dev
pnpm demo:e2e && pnpm ws:smoke
pnpm verify   # or make gate
```

Run the monolith with `RATE_LIMIT_MAX=100000` for `demo:e2e` — the suite makes
thousands of calls and the global limiter (default 200 req/min) 429s mid-run.
`demo:e2e` verified green E2E (fresh seed → full happy/fail/cart/reorder/pins/
returns/offers path) on 2026-08-03.
