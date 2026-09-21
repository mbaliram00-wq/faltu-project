# Implementation Status vs Architecture

**Last Updated:** 2026-09-18  
**Status: Partial** — honest map. Code wins over this file; this file wins over ROADMAP/ARCHITECTURE.  
> AI Phase A/B rows audited 2026-08-16 against code — claims now name real symbols only.

> **Rule:** ✅ = durable store (Prisma/Redis product path) + mounted route + automated test/smoke.  
> 🧪 = prototype (in-memory/`mem*Kv`, heuristic “AI”, shell UI).  
> ❌ = not built.  
> Stage theater (STAGE6–530 checklists) removed 2026-08-08 (recoverable from git history).

---

## Where we actually are

| Bar                                                                     | State                                                                     |
| ----------------------------------------------------------------------- | ------------------------------------------------------------------------- |
| **Stage 1 MVP** (order→pay→pick→dispatch→deliver, cart, catalog PG, WS) | ✅ Local / demo                                                           |
| **Stage 2–5 lite** (flags, fees, reorder, add-items)                    | ✅ Enough for local                                                       |
| **Identity / B2B / AI / DR / ads / BNPL…**                              | 🧪 Off by default (`ENABLE_PROTOTYPES=true` to mount)                     |
| **Production** (HTTPS, real PSP, push, multi-region, alerting)          | ❌                                                                        |
| **Dev login**                                                           | ✅ `POST /auth/dev-login` (non-prod)                                      |
| **Mock PSP seam**                                                       | ✅ webhook secret/HMAC + `mockPspWebhook`                                 |
| **Stock reserve race**                                                  | ✅ conditional `updateMany` + cart SOFT TTL hold (`soft_stock_hold` flag) |

Sign-off: [STAGE1_CHECKLIST.md](./STAGE1_CHECKLIST.md). Prototypes policy: [PROTOTYPES.md](./PROTOTYPES.md).

---

## Services / modules

### ✅ Live (spine)

| Component            | Code                                 | Store                                      | Notes                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| -------------------- | ------------------------------------ | ------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Monolith HTTP        | `apps/backend/monolith`              | —                                          | Express edge; mounts spine + prototypes                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| WebSocket gateway    | `apps/backend/ws-gateway`            | Redis pub/sub                              | JWT `?token=` auth (own-channel subscribe only), multi-socket per user, `pnpm ws:smoke`                                                                                                                                                                                                                                                                                                                                                                                                                          |
| Order                | `packages/modules/order`             | Prisma                                     | State machine + events; **`Order.version` CAS** on status (`updateMany` where version; 409 `STALE_ORDER_VERSION`)                                                                                                                                                                                                                                                                                                                                                                                                  |
| Payment              | `packages/modules/payment`           | Prisma                                     | Checkout/webhook idempotency — **`Idempotency-Key` header** on checkout (Redis-backed, 24h) + `createOrder` pass-through; **real Razorpay refunds (A3.5)** when `RAZORPAY_KEY_ID`/`KEY_SECRET` set (`createRefund` + webhook HMAC `x-razorpay-signature`; refund failure → 409 `REFUND_FAILED`, ledger untouched), ledger-only dev fallback + mock PSP card-fingerprint seam (`cardToken` → sha256 → `Payment.cardFingerprint`, feeds card velocity)                                                                                                                                  |
| Payout settlement    | `packages/modules/payout-settlement` | Prisma                                     | C1/C2 weekly rider + partner settlement calc (15% fee; partner leg keyed on `Store.partnerId`), idempotent payouts, fraud clawbacks, PSP report reconciliation (MATCHED/PENDING_REVIEW/MISMATCH_*)                                                                                                                                                                                                                                                                                                               |
| Inventory            | `packages/modules/inventory`         | Prisma StockSlot                           | reserve/release/consume                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| Catalog              | `packages/modules/catalog`           | Prisma                                     | PG search default; Typesense optional client                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| Cart                 | `packages/modules/cart`              | Redis                                      | `faltu:cart:*`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| Dispatch             | `packages/modules/dispatch`          | Prisma + Redis geo                         | Manual/auto-assign + **DispatchOffer lifecycle** (offer/accept/expire); offers ranked by **weighted 7-factor RiderScore** (etaToStore/etaToBuyer/surge/rating/minsSinceAssignment/storeFamiliarity/surgeAcceptance — DELIVERY_MATCHING.md) with score+factors audit on the offer row; not H3 matching product                                                                                                                                                                                                                                                                                                                                                             |
| Notification         | `packages/modules/notification`      | Prisma + WS                                | Inbox + broadcast + **best-effort outbound providers** (`deliverChannels`: FCM push via `FCM_SERVICE_ACCOUNT`, SMS/email webhooks via `SMS_WEBHOOK_URL`/`EMAIL_WEBHOOK_URL`, console fallback; wired to order-status + substitution events) + **device-token registry** (`PUT /notifications/devices`; per-user latest wins) + **SETNX idempotent fan-out** (24h key per notification id) + **preference center** (`GET/PUT /notifications/preferences` — channel toggles + quiet hours, applied before fan-out) |
| Config / flags       | `packages/modules/config`            | Postgres `FeatureFlag` SoT + Redis overlay | Cities, flags (rollout/targeting), serviceability (**per-store coords/radius live** via `PATCH /config/stores/:storeId/geo`), promos                                                                                                                                                                                                                                                                                                                                                                             |
| Returns              | `packages/modules/returns`           | Prisma                                     | Request/verify/reject + **partial-line returns** (`orderItemIds`, line-level refund → `Payment.refundedAmountPaisa`; `UNDERWEIGHT`/`MISSING` codes live on both routes)                                                                                                                                                                                                                                                                                                                                          |
| Compliance (welfare) | `packages/modules/compliance`        | Prisma                                     | Accrual + filings records                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `@faltu/api-client`  | `packages/api-client`                | —                                          | Fetch client; surface > openapi in places                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| Buyer / admin web    | `apps/buyer-web`, `admin-web`        | —                                          | Real Vite UIs. **buyer-web:** React owns routes; `main.ts` is the action layer (`enableReactShell`). Guest browse + `parseSearchIntent`. `/glass` gone.                                                                                                                                                                                                                                                                                          |
| Other role Vite UIs  | `apps/*-web`                         | —                                          | Thin but runnable; **Ops consoles live-push** — ws-gateway role-scoped `ops:orders`/`ops:fleet` channels + order broadcasts, shared `connectOpsSocket` client (`@faltu/utils`), six ops consoles replaced 30s polls. **partner-web / partner-mobile = dark-store ops console** (orders/inventory/dispatch/supply/statements), *not* a restaurant OS; store scope from JWT only (no demo-store fallback); rider assignment lives in Dispatch, not the partner Orders tab. **kitchen-web = prep board** (accept/prep/ready + restock); prep timer reads server `Order.prepStartedAt`. |
| `@faltu/modules/kitchen` | — | — | **Not on disk** — `docs/modules/kitchen.md` is stale. Kitchen order routes are the shared order module's `KITCHEN_TO` transitions; do not cite a `/kitchen` mount as live. |
| Ops dashboard        | `apps/backend/monolith/src/ops-dashboard.ts` | Prisma + dispatch surge      | `/ops/metrics` (active orders by status, velocity, fleet/surge snapshot) + `/ops/alerts` (SLA breaches); admin-gated, unconditional mount; admin-web Ops dashboard card + live fleet map (REALTIME_OPS_DASHBOARD.md) |
| Expo apps            | `apps/*-mobile`                      | —                                          | **buyer-mobile, kitchen-mobile, admin-mobile, partner-mobile, picker-mobile and delivery-mobile are real Expo apps.** buyer-mobile: guest Home/Search/Cart, search intent, Android 16 insets. kitchen-mobile: KDS lanes + prep timers + delay bands + ws-gateway push. admin-mobile: incident center + system health + order audit timeline + confirmation-gated mutations. partner-mobile: merchant order queue + acceptance + stock + derived analytics, confirmation-gated. picker-mobile: work queue + line-level stock resolution + substitution + a pick-complete gate. delivery-mobile: phased active delivery + real offer expiry + real GPS ping loop + confirmation-gated transitions. Other `*-mobile` remain thin shells. |

### 🧪 Prototype (mounted or packaged; mem KV / heuristics)

| Component                                            | Code                                                      | Why not ✅                                                                                                                                                                                                                                                                        |
| ---------------------------------------------------- | --------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Passkey                                              | `packages/modules/passkey`                                | Ceremony helpers + `memPasskeyKv`; not full IdP product                                                                                                                                                                                                                           |
| Session manager                                      | `packages/session-manager`                                | Redis-capable; still early                                                                                                                                                                                                                                                        |
| Risk engine                                          | `packages/modules/risk-engine`                            | Rule scores; no real IP feed                                                                                                                                                                                                                                                      |
| SCIM                                                 | `packages/modules/scim`                                   | RFC-shaped CRUD on KV                                                                                                                                                                                                                                                             |
| Policy ABAC/ReBAC                                    | `packages/modules/policy`                                 | Static matrix seam, not OpenFGA/OPA. **Mounted unconditionally** — `policyEnforcer` is the live internal ACL seam wired into order access control (`enforce` on order routes) + admin-only probe `GET /policy/decide` (ROADMAP 150); matrix is static-code, no OpenFGA/OPA backend |
| BFF / DPoP utils                                     | `packages/utils`                                          | Code present; not production cookie domain story                                                                                                                                                                                                                                  |
| Supplier / kitchen / pharmacy                        | `packages/modules/{supplier,kitchen,pharmacy}`            | `mem*Kv` domain toys                                                                                                                                                                                                                                                              |
| Subscriptions / BNPL / gourmet                      | same pattern                                              | KV + math, no finance/PSP/ledger depth                                                                                                                                                                                                                                            |
| Partners webhooks                                    | `packages/modules/webhooks`                               | **Mounted unconditionally** (Prisma-backed, not behind `ENABLE_PROTOTYPES`) — inbound HMAC primitives; outbound delivery live via durable `WebhookDelivery` outbox + monolith worker (2s sweep, backoff retries survive restarts, auto-disable at 5 failures, dead-letter on disabled/deleted webhook) |
| Content moderation                                   | `packages/modules/moderation`                             | **Mounted unconditionally** (Prisma-backed, not behind `ENABLE_PROTOTYPES`) — Stage 1 pre-filter + policy engine + review queue live (`/moderation` admin); ML classifier (keyword + LLM seam) + reply suggestions live; image classifiers ❌; ticket classifier live (deterministic routing intents refund/order_status/delivery/payment/account/product + LLM seam — `classifyTicket`/`llmClassifyTicket`; wired into review-queue classify: `POST /moderation/classify` returns `ticket` routing field)                                                                                                            |
| Images                                               | `packages/modules/images`                                 | **Mounted unconditionally** — `/images/:id` serves uploaded bytes via disk-backed store (`diskImageStorage`, `UPLOAD_DIR`) with deterministic SVG placeholder + ETag/304 fallback when no bytes (seed URLs resolve); Redis KV = metadata registry `faltu:img:{id}` only; no sharp/CDN pipeline live                                                                                                                                                                                                                                      |
| Pick path                                            | `packages/modules/pickpath`                               | Algorithms; ops product thin. **Robotics leg:** tier planning (manual 80-100 / AMR 120-150 / ASRS 200-400 picks-hr), fleet sizing, <50% capacity → manual fallback, predictive maintenance (battery/motor/LiDAR) — `/robotics`, KV; AMR gRPC control plane + Redpanda triggers ❌ |
| Shopping assistant                                   | `packages/modules/shopping-assistant`                     | **8-stage multi-prompt graph** — plan/retrieve/judge/refine are LLM stages (injectable via ai-gateway seam, deterministic fallbacks), enforce/guardrail/select/merge deterministic; per-stage timeouts (5s budget). **Multi-turn context merge** (`priorLines`) with budget-trim hardening (integer-paisa validation, deadline enforcement, pop-then-partial trim); refinement routes + buyer-web plan panel UI. Still 🧪 (heuristic default when LLM unset)                                                                                                                                                            |
| AI gateway                                           | `packages/ai-gateway`                                     | Interface + Mock/Ollama/OpenAI-compatible providers (`OpenAiCompatibleProvider` — any `/v1/chat/completions` endpoint; `OPENAI_API_KEY`/`OPENAI_API_BASE`/`OPENAI_MODEL`) |
| MCP gateway                                          | ~~`packages/mcp-gateway`~~                               | **Removed 2026-08** — zero consumers; stdio JSON-RPC tools only |
| Search RRF | ✅ `packages/modules/catalog/src/rrf.ts` fusion (k=60) + Typesense client live (`make typesense-up` + `pnpm typesense:reindex`); hybrid BM25+vector path wired behind `typesense_search`+`hybrid_search` flags | | 
| Experiments “7-agent”                                | `packages/modules/experiments`                            | Stats toys; always hold                                                                                                                                                                                                                                                           |
| DR controller                                        | `packages/modules/dr`                                     | Failover state machine on KV; no multi-region PG                                                                                                                                                                                                                                  |
| `buyer-app` / `delivery-app` domain shells           | `apps/{buyer-app,delivery-app}`                           | `createApiClient` wrappers; “UI not bundled”. Other 10 `*-app` shells + `ad-platform` removed 2026-08 (commit 93cb085; on-disk residue deleted). Dark store ops (`packages/modules/darkstore`), trusted OTP (`packages/modules/trusted-otp`), web-tokens (`packages/modules/web-tokens` — design-token + shared component CSS for `*-web`: `tokens.css` + `components.css`, all 9 apps migrated 2026-08) also live; RN theme tokens (`rn-tokens.ts` + `useFaltuTheme` hook, light for buyer / dark forced for ops) adopted by all 9 `*-mobile` apps 2026-08; KV/gated grades |
| Private labels                                       | `packages/modules/private-labels`                         | Brand registry + product margin overlay (25-40% band, Noice 25% mix benchmarks) + **live sales feed** for category-mix report (injected `provideSales` from order items); KV, no catalog write-back/POS integration. Legacy singular duplicate `private-label` removed 2026-08                                                                                                                                                            |
| Retail media                                         | `packages/modules/retail-media`                           | Campaign builder (sponsored search/cart injection/brand showcase/push) + delivery stats; true (net-price) vs platform (MRP) ROAS with overstatement %; bid bands CPC ₹2-22/CPM ₹120-850; KV, no auction/serving/PSP                                                               |
| BNPL / Pay Later                                     | `packages/modules/bnpl`                                   | Credit lines from account age (₹5k base, +₹500/yr cap ₹20k), 30-day eligibility floor, 3x/6x installment schedules, credit lock, pay-off, delinquency tracking; KV, no PSP/ledger/SIM integration                                                                                 |

### ❌ Planned / deferred

| Item                                  | Notes                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| ------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| AI D.1 tracker + D.3 monitor slice | ✅ order `createFraudTracker` — per-buyer fraud history on `faltu:fraud:*` keyspace feeding the return-fraud-guard blacklist input end-to-end (guard consumes tracker count; shared BLACKLIST_FRAUD_COUNT=3). D.3 ai-gateway `evaluateExperiment` — stage-7 monitoring decision: significant → winner, else extend ≤3 then control. TDD'd |
| AI Phase C V3 + D.2 + D.3 slice | ✅ C.3 V3 retail-media `parseAnalyticsQuery`/`runAnalyticsQuery` — Zepto-GPT-style NL B2B analytics (metric/dimension/timeRange parse, metric→column mapping, group+sort). D.2 ai-gateway `createSocialMonitor` — compliance-first social monitor: grounded draft + disclosure, human approval for every post, 2 replies/subreddit/24h cap, pause on removal/mod reply. D.3 ai-gateway `runExperimentPipeline` — 7-agent pipeline with real deterministic gates: confidence <0.6 discard, brand-fail regen ≤2, safety flag → HITL, surface-overlap → review queue, deploy retry 2× → SRE alert; `significanceTest` two-proportion z-test (95%, z>1.96), `assignVariant` deterministic 3-bucket. D.4 (Touchmark pricing) status: Watch ❌. TDD'd |
| AI Phase C (cont.) + D.1 slice | ✅ C.3 V2 retail-media `pinLevelStats`/`topPins` — PIN-code-level brand analytics (impressions/clicks/spend/revenue/CTR/ROAS per PIN, spend-desc ranking, NaN-safe zero rows). C.4 ai-gateway `createMcpSession`/`handleJsonRpc` — MCP JSON-RPC 2.0 envelope (initialize handshake `2025-03-26`, `tools/list` with input schemas, `tools/call` wrapper, -32601/-32602/-32000 error mapping, agent error codes surfaced in `error.data`); **Streamable-HTTP transport live** (`handleMcpHttp` — `Mcp-Session-Id` issuance/echo/DELETE termination, Accept json/SSE negotiation, notification 202, unknown-session 404, GET 405; **JSON-RPC 2.0 batches live** — in-order sequential processing against one session, per-element -32600 entries with null id, all-notification batch → 202, empty array → single -32600; mounted at `/ai/mcp`, prototype-gated). Google A2A adapter ✅ — `buildAgentCard`/`handleA2a` (v0.2.6 camelCase JSON-RPC binding: card at `/.well-known/agent.json` + `/ai/a2a/agent-card.json`, `message/send` runs the deterministic cart-builder to completed/failed with artifact parts, `tasks/get`, `tasks/cancel`; streaming declared off — sync pipeline; v0.3 PascalCase methods ❌ until a client needs them). D.1 order `returnFraudGuard` — auto-approve genuine claims ≤ ₹200 (`AUTO_APPROVE_PAISA`), reject `fake_claim`, human-review otherwise; blacklist at 3+ buyer fraud events. TDD'd |
| AI Phase C — AI-Native Shopping (C.1, C.3, C.4, C.5) | ✅ C.1 `runAssistantGraph` — hand-rolled 7-stage graph (plan→retrieve→judge→price→qty→assemble→refine) + 7.5 content-safety gate: per-stage timeouts (5s pipeline budget), per-stage degraded fallback, stage-0 sanitization (control chars stripped, 2K truncation), safety pass-through when judge unavailable; LLM + retrieve + judge injected (no langgraph dep). C.3 retail-media `sponsoredRanking` V1 — relevance × bid-share (relevance caps bid dominance), paused/draft excluded. C.4 ai-gateway `createConsumerAgent` — MCP-style tools (`search_products`/`create_cart`/`add_line_item`/`calculate_totals`/`authorize_payment`/`complete_checkout`): tiered identity (anon 10/min search-only → auth 100 → premium 1000), per-tool allowlist param validation (lengths/ints/control-strip), append-only SHA-256 audit, per-tool 503 degradation (`CART_DEGRADED`/`PAYMENT_DEGRADED`/`ENGINE_DEGRADED`), injected impls (module boundary). C.5 `scoreSite` — dark-store siting: density .55/traffic .25/power .15 × competitor-distance multiplier (0.9× doorstep → 1.1× cap), tiers 60/35. C.2 (LLM substitutions) gated on >10K acceptance rows ❌. TDD'd |
| AI Phase B / Stage 3 (B.1–B.6) | ✅ `substitutionScore` (B.1: 0.6·cosine + 0.3·price + 0.1·brand, size tokens stripped, cosine proxied by token Jaccard until Qwen2 embeddings) replaces S2.4 pack-price heuristic in buyer-app `substitution-card` (same-brand pack now wins); pickpath `sequenceByZone` (B.2) walks each zone in shelf-adjacent greedy-NN order — zone runs stay contiguous, total distance ≤ input order; dispatch `suggestRepositioning` (B.3: hot-zone census via zone surge multiplier — **no order-rate forecast**, that part is aspirational); ai-gateway `support-voice` degraded entry (B.4: **no `parseSupportVoiceIntent` symbol** — degraded string only); order `cxIntent`+`cxReply` (B.5: intents order_status/eta/refund_policy/unknown → canned first reply + optional LLM refine when `LLM_ENABLED`; **no autonomous consent-gated escalation chain** — doc previously overclaimed); moderation reply-suggestions (B.6: canned escalation/reply chain behind `reply-suggestions` feature; **no `classifyTicket`/`suggestReplies` in ai-gateway**). TDD'd |
| AI Phase A / Stage 2.5 (A.1–A.4) | ✅ `packages/ai-gateway`: hard per-call timeout (default 8s, fail open → per-feature degraded deterministic output), LLM circuit breaker (CLOSED/OPEN/HALF_OPEN — 5 failures or timeout, 60s cooldown probe), per-feature+user token-bucket rate limits, `onCall` observability hook (cost/latency/cache/degraded), degraded-outputs registry (reorder/search/voice/substitution/assistant/reply/summary/moderation — **no `pickReorderOrder`/`parseVoiceIntent` symbols, degraded strings + buyer-app voice-commerce intent map are the surface**); `@faltu/modules/catalog` `rrf.ts` fusion (A.2: RRF k=60 + query-type detection & weights — **in catalog module, not `@faltu/utils/search`**). buyer-app `voice-commerce` (A.4 Surface 1): item-list parsing (g/kg/ml/L/dozen), intent→endpoint map, latency targets, spoken confirmation. Phone-call surface (Plivo/Deepgram/ElevenLabs) ❌ external seam. TDD'd |
| UX Stage 2 (S2.1–S2.23) | 🧪 Headless UX logic per app package (TDD'd): buyer-app `contextual-chips` (S2.1), `challenge-card` (S2.2), `streak-tier` (S2.3), `substitution-card` (S2.4 — consumes `substitutionScore`), `after-checkout` (S2.5); pickpath `reroutePickPath` (S2.7) + `flagColdChain` (S2.8); delivery-app `tts-nav` (S2.10), `surge-heat` (S2.11), `break-suggest` (S2.12), `earnings-breakdown` (S2.14), `near-home` (S2.15), `fatigue` (S2.16). Web wiring: admin-web + manager-web dark-mode default (S2.23). **Removed with `*-app` shells 2026-08 (commit 93cb085):** S2.6 bento-grid, S2.9 leaderboard, S2.17 fleet-map, S2.18 kyc-steps, S2.19 schedule-shift, S2.21/2.22 ai-reply. **Now landed:** S2.13 delivery-app `crash-safety` — `isFall` accelerometer fall detection (3.5g threshold) + `crashCountdown` 15s "Are you OK?" → auto-escalation, acknowledgement cancels; S2.20 `@faltu/utils/ui` `settlementTimeline` — PENDING→PROCESSING→SUCCESS step bar (`done`/`current`), unknown status renders empty |
| UX Stage 1 (S1.1–S1.15) | 🧪 Headless UX logic per app package (TDD'd): buyer-app `eta-range` (S1.1), `reorder-card` (S1.2), `checkout-steps` (S1.3), `cart-micro` (S1.4); delivery-app `thumb-zone` (S1.6), `urgency` (S1.7), `dnd` (S1.8), `arriving` (S1.9); `@faltu/utils/ui` shared helpers: reduced-motion (S1.13), dark-mode default (S1.10). Web wiring live: buyer-web ETA-range (backend `{etaMin,etaMax}` contract-forward, `etaMinutes` fallback) + cart pulse via `cartAddFeedback`, rider-web offer urgency border + dark default + thumb-zone CSS, picker-web dark default. Palette hexes live in web-tokens (`html.dark` block); apps consume vars only. **Landed 2026-08:** `components.css` shared class layer (`.wrap/.card/.badge/.status/buttons/forms/tables`, light base + `html.dark` ops overrides) adopted by all 9 `*-web` apps; ops apps set `class="dark"` on `<html>`; per-app style.css shrunk 129→6 lines (kitchen) and 304→236 (buyer); spacing + radius token scales added to `tokens.css` **Removed with `*-app` shells 2026-08 (commit 93cb085):** S1.11 short-pick + S1.12 scan-confirm (picker-packer-app). **Landed:** S1.5 `@faltu/utils/ui` `tooltipPosition` (hover-preview placement: above/centered, flip below, viewport clamp) + S1.14 `buttonLoadingState` (loading disables touch + `aria-busy` + `is-loading` class) + S1.15 `skeletonPill` (pill shimmer class, static variant under reduced motion) — UX Stage 1 complete |
| Delivery matching (H3)                | 🧪 Weighted RiderScore live on offer path (Haversine ETA proxy; surge/rating/buyer-ETA as injected seams); **Valhalla ETA seam live** — `@faltu/modules/eta` `createEtaProvider` (road-network `sources_to_targets` when `VALHALLA_URL` set, haversine fail-open on engine error, straight-line otherwise) feeds `etaToStoreMin`/`etaToBuyerMin` factors; H3 res-9 hex index + kRing nearest-rider query live on `GET /dispatch/nearest` (k_ring ≤ 4, 422 OUT_OF_BOUNDS, 400 over-budget). Hungarian batch solver live (`solveBatchAssignment`, O(n³) Kuhn–Munkres, greedy fallback >100 riders, brute-force-verified); 500ms peak-window collector live (`collector.ts`, peak-gated, Hungarian flush, admin status/flush/peak-override routes). Valhalla dev server live (docker-compose platform profile; verified /status); **map-match daemon live** (`@faltu/modules/map-match` — `location.ping` consumer window, 4-fix per-rider `MatchWindow`, Valhalla `trace_route` snap via `VALHALLA_URL`, fail-open no-tiles, emits `location.matched` back; `GET /map-match/tracks/:riderId`, admin `GET /map-match/status`); **NO_GOOD_MATCH escalation live** (≤0.5 pool after radius expansion → `escalateToOps` + capped Ops log; `GET /dispatch/escalations` ops view, `POST /dispatch/escalations/:id/resolve` idempotent ops handling with note; `POST /dispatch/escalations/:id/reassign` force-assign to chosen rider + auto-resolve); **timeout penalty live** (expired offer → `penalizeOnTimeout` counter, docked 0.05/offer in scoring via `getPenaltyCount`, floor 0) |
| Location ingestion pipeline           | 🧪 Validated ingest: bounds/freshness + speed & teleport anomaly guards (422 `SPEED_ANOMALY`/`HEX_JUMP_ANOMALY`; stale pings rejected 400), telemetry fields (speed/heading/accuracy/battery), geohash index + H3 res-9 membership, per-rider 1 ping/5s throttle (429 RATE_LIMITED + Retry-After). **`location.ping` bus event live** (Redpanda integration — emitted after every validated fix via the injected bus sink; **fleet-ops bridge live** — ws-gateway maps `location.ping`/`location.matched` onto the `ops:fleet` fan-out (internal roles, existing ops:* policy); **map-match consumer live** — `@faltu/modules/map-match` daemon (4-fix window → Valhalla snap → `location.matched` bus event, fail-open without tiles)). Scylla still ❌                                                                                                                                                                                                                                                                                                                                                            |
| Recommendations service               | 🧪 Co-purchase + popularity on OrderItem history (`GET /stores/:storeId/recommendations`); :3020 ONNX re-ranker ❌                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| Dynamic pricing                       | 🧪 Rule-based surge multiplier live (`GET /dispatch/surge`; demand/supply × peak × rain, cap 3.0) feeding Delivery Matching; **surge zone detection live** (`GET /dispatch/surge/zones` — H3 res-7 demand×supply cells, per-zone multiplier; offer path consumes the store's zone via `getZoneSurgeMultiplier`); fee itemization live at checkout (surge applied to city delivery fee, `surgeMultiplier`/`surgeFeePaisa`/charged `deliveryFeePaisa` persisted on Order). ML forecast still ❌; **weather feed live** (`weatherAt` seam — `createHttpWeatherProvider` reads Open-Meteo-compatible current rain when `WEATHER_FEED_URL` set, one anchor-city read per call applied to all zones, fail-open → dry; unset = prior dry behavior) (5-min zone precompute cache live — `precomputeZoneSurgeCache` startup + interval writer, cache-first seam read); **per-city surge peak bands live** (`peakBandsForCell` seam via zone→city mapping, city-timezone store hours in kitchen/config)                                                                                                                                                                                                                             |
| Fraud ML                              | 🧪 Tier-1 order fraud rules live (`FraudScore` audit per order): temporal-anomaly (new account + late night) + amount-spike (3σ / 7-day) + device/address velocity (Redis TTL windows: >2 accounts/address/1h, >5 accounts/device/24h; `deviceId`+`deliveryAddress` persisted on Order). Tier-2 code-able ML ensemble live (`deviceVelocityScore` × rules 0.7/0.3, per-device 24h fingerprint window `faltu:fraud:events:{deviceId}` → `tier2.velocityScore`/`tier2.score` on verdict; absent window → velocity 0, still blended). Tier-3 LLM advisory live (rules score > 0.6 → Ollama/qwen via `@faltu/ai-gateway`, logged `llmScore`/`llmReasoning`/`llmSuggestion`, decision never changed; `LLM_ENABLED=1`). **Card velocity live via mock PSP fingerprint seam** — `CheckoutBody.cardToken` → `mockCardFingerprint` (sha256 hex16, `Payment.cardFingerprint` column) → `onCardUse` window `faltu:fraud:cards:{fp}` (10-min sliding per VelocityCounter); >3 orders/10min escalates FraudScore to REVIEW + `card_velocity` rule. Real PSP swaps the `cardFingerprint` dep for its network token. Tier-2 LSTM half ❌                                                                       |
| Separate API gateway process          | Monolith is edge                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| Header API versioning product         | 🧪 Live on monolith: `Accept-Version` negotiation (date format) + `Faltu-Version`/`Faltu-Latest-Version`/RFC 9745 `Deprecation`/RFC 8594 `Sunset` headers, 410 `version_sunset` + 400 `unknown_version`. Two versions served (2026-07-01 deprecated, 2026-08-01 current); per-version handler fork live on `GET /orders` (v2 `{ orders, meta }` shape) |
| Redpanda / Temporal / Scylla          | Redpanda ✅ dev (compose platform profile :19092) — `@faltu/modules/event-bus`: ws:broadcast mirror + `location.ping` / `notification.created` / `fraud.verdict` domain events (bus sink injected at monolith; Redis/Postgres stay SoT), consumers: ws-gateway fan-out + monolith bus monitor. **Outbox publisher live** — polling order_events → `order.transitions` on `faltu.events` every 5s (Redis cursor, restart-safe, duplicate-tolerant). **Analytics events leg live** — `faltu.analytics` topic + `createAnalyticsEmitter` (same no-throw contract), monolith emits `order:placed` (PENDING_PAYMENT→PAYMENT_CONFIRMED), `order:delivered`, `order:substituted`; `faltu-analytics-monitor` consumer logs them. **Client SDK + ingest live** — `@faltu/analytics` (`packages/analytics`; batch 100/30s, offline queue via injectable storage, PII scrub, flat-prop strip, snake_case validation, sampleRate) → `POST /analytics/events` (`validateEventBatch` re-scrubs, mirrors accepted onto the bus). ScyllaDB/warehouse projection still ❌. Temporal ❌                                                                                                                                                                                                                  |
| HTTPS termination / alerting / paging | Local HTTP only                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| Real PSP + FCM/APNs/SMS               | —                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |

---

## Prisma models (durable OLTP)

`Store` `Product` `User` `Order` `OrderEvent` `OrderItem` `Payment` `ProcessedWebhook` `DispatchAssignment`
`DispatchOffer` `StockSlot` `Picklist` `PicklistItem` `Notification` `DeviceToken` `NotificationPreference`
`WelfareAccrual` `WelfareFiling` `ReturnRequest` `FraudScore` `FeatureFlag` `PartnerWebhook` `ModerationResult`
`BlocklistEntry` `ModerationRule` `ModerationReview` `PayoutSettlement` `Payout` `PayoutClawback` `FinancialSettlement`
`WebhookDelivery`

Anything not backed here is KV/prototype until a migration lands.

---

## ADR honesty

| ADR                         | Claim vs reality                                  |
| --------------------------- | ------------------------------------------------- |
| 002/010 Order SM            | ✅                                                |
| 005 Paisa                   | ✅                                                |
| 011 Webhook idempotency     | ✅ (ledger)                                       |
| 013 Layering / 015 monolith | ✅ spine                                          |
| 021 AI assistant            | 🧪 graph + fallbacks                              |
| 023–028 identity stack      | 🧪 seams                                          |
| 029 Typesense               | 🧪 client; PG default                             |
| 030 Redpanda                | ✅ bus live (dev compose; mirror + domain events) |
| 031 PG OLTP                 | ✅                                                |
| 032 Expo                    | 🧪 shells                                         |
| 035 Temporal                | ❌                                                |
| 036 API GW process          | ❌                                                |
| 037 Redis sessions          | 🧪/partial                                        |
| 039 Geohash                 | ✅ dispatch index                                 |
| 040–041 maps/location       | ❌ / partial pings                                |

---

## HTTP surface

**Spine (use these):** `/health` `/healthz` `/readyz` `/metrics` `/openapi.json` `/openapi.yaml` `/me` `/auth/register` `/auth/me` `/ai/costs` `/images*` `/orders*` `/payments*` `/payouts*` `/webhooks*` `/moderation*` `/inventory*` `/stores*` `/catalog/search` `/cart*`
`/favorites*` `/config*` `/notifications*` `/dispatch*` `/returns*` `/compliance*` `/policy/decide` `/ops*` (admin-gated)

**Prototype mounts (exist, not product):** `/auth/*` (passkey/sessions only — register/me are spine) `/ai*` (except `/ai/costs`, unconditional admin) `/supplier*` `/kitchen*` `/pharmacy*`
`/subscriptions*` `/gourmet*` `/assistant*` `/pickpath*` `/dr*` `/experiments*` `/private-labels*`
`/retail-media*` `/robotics*` `/bnpl*` `/map-match*` `/darkstore*` (+ SCIM if mounted)

Contract drift: `pnpm check:api-contract` — openapi covers all spine routes; prototype groups stay out of contract by
policy.

---

## Infrastructure

| Component                          | Status   |
| ---------------------------------- | -------- |
| PostgreSQL + Redis (compose)       | ✅ local |
| CI typecheck/lint/test/build       | ✅       |
| Docker images monolith/ws          | ✅ CI    |
| Redpanda / Temporal / multi-region | ❌       |
| HTTPS / alerting / SLO burn        | ❌       |
| `/metrics` basic counters          | ✅ basic |

---

## Buyer-Web UX Fixes (2026-08-25)

Browser testing via CDP identified 26 UX issues. First batch fixed:

| Fix | Priority | Status |
|-----|----------|--------|
| Modal focus trap + Escape key (P0-4) | High | ✅ |
| Scroll/focus preservation on re-render (P0-1) | High | ✅ |
| Product card action buttons simplified (P0-3) | High | ✅ |
| Skip-link visible on focus (P1-5) | Medium | ✅ |
| Floating cart / bottom nav z-index fix (P2-10) | Medium | ✅ |
| Touch targets 44px minimum (P2-11) | Medium | ✅ |
| Scroll affordances for chips/stores (P2-12/13) | Medium | ✅ |
| Checkout loading overlay (P4-18) | Medium | ✅ |

**Files modified:** `apps/buyer-web/src/main.ts`, `apps/buyer-web/src/style.css`, `packages/modules/web-tokens/tokens.css`, `packages/modules/web-tokens/rn-tokens.ts`, `packages/modules/web-tokens/tokens.test.ts`

---

## Swiggy-style UX (2026-08)

| Component                           | Status | Notes                                                                 |
| ----------------------------------- | ------ | --------------------------------------------------------------------- |
| Discovery rails (trending/fast/top) | ✅     | Horizontal scroll sections per Swiggy pattern                         |
| Bottom sheet cart                   | ✅     | Slide-up panel with fee breakdown, quantity controls                  |
| Contextual empty states             | ✅     | No restaurants, no results, cart empty, orders empty, API error       |
| Bottom nav (Cart for all modes)     | ✅     | Both food & grocery show Home/Categories/Cart/Account                 |
| Scroll-aware floating cart          | ✅     | Hide on scroll down, show on scroll up                                |
| Store card images                   | ✅     | Lazy-loaded, offer badges, cuisine tags, distance, price level       |
| Search trending chips               | ✅     | Popular searches on focus                                             |
| Cart fee breakdown                  | ✅     | Item total, delivery, promo, to pay — **no client tax**; payable matches `createOrder` (subtotal+fee+tip−discount) |
| MRP strikethrough + discount %      | ✅     | Grocery product cards with savings badges                             |
| Fly-to-cart animation               | ✅     | +1 element animates to floating cart                                  |
| Typography tokens                   | ✅     | Scale (xs-3xl), weights, line-heights, letter-spacing                 |
| Shadow/elevation tokens             | ✅     | xs-2xl with light/dark variants                                       |
| Transition tokens                   | ✅     | Durations, easings, composites                                        |
| Touch target enforcement            | ✅     | 44px minimum, category chips fixed to 44px                            |
| Responsive breakpoints              | ✅     | 1024px (3-col), 1440px (4-col, 1200px max-width)                      |
| Hover/active states                 | ✅     | Product cards, badges, category cards                                 |
| Hardcoded colors → tokens           | ✅     | 20+ replacements to CSS variables, scrim token                        |
| Empty state CTA styles              | ✅     | Accent pill buttons for empty state actions                           |
| Empty state suggestion chips        | ✅     | Popular search suggestions in empty search                            |
| Cart bottom sheet styles            | ✅     | Collapsed bar + expanded panel with full breakdown                    |
| Store card enhanced styles          | ✅     | Image (120px), offer badge, content layout                            |
| Discovery rail styles               | ✅     | Horizontal scroll with snap                                           |
| Home feed API                       | ✅     | GET /feed/home with trending/top/fast/popular + personalization       |
| StoreProduct packSize field         | ✅     | Added to types for grocery display                                    |
| on() function fix                   | ✅     | Accept EventListenerOrEventListenerObject for event handlers          |
| Full-screen search overlay          | ✅     | Dedicated discovery: recent, trending, categories, live results       |
| Mode-specific visual personalities  | ✅     | Food=warm orange, Grocery=cool blue via data-mode attribute           |
| Grocery pack size on cards          | ✅     | Pack size displayed on product cards                                  |
| Restaurant distance on cards        | ✅     | Distance (km) shown in store meta                                    |
| Restaurant price level on cards     | ✅     | ₹/₹₹/₹₹₹ indicator on store cards                                   |
| Solid ADD button for grocery        | ✅     | Accent-colored ADD button (not ghost)                                 |
| Recent searches persistence         | ✅     | Loaded from localStorage on boot, saved on search                     |
| Cart Escape key dismiss             | ✅     | Escape closes cart sheet                                              |
| Cart sheet keyboard accessible      | ✅     | role="button", tabindex, onkeydown on collapsed bar                   |
| window.prompt → showInlineForm      | ✅     | OTP and delivery note use inline forms                                |
| Duplicate search listener removed   | ✅     | Single input handler                                                  |
| Orders empty state                  | ✅     | "No orders yet" with CTA                                             |
| Category-filtered empty state       | ✅     | "No products in X" with clear filter CTA                              |
| API error state                     | ✅     | "Something went wrong" with retry CTA                                 |
| Location/profile Escape to close    | ✅     | Escape key closes both dropdowns                                      |
| Promo dots keyboard navigation      | ✅     | Arrow keys navigate promo pagination dots                             |
| Mode accent CSS variables           | ✅     | --mode-accent, --mode-accent-pale per mode                            |
| Service switcher mode accent        | ✅     | Pill uses --mode-accent                                               |
| Category chip active mode accent    | ✅     | Active chip uses --mode-accent                                        |
| Feed N+1 fix                        | ✅     | Batch rating fetch via Promise.all                                    |
| Feed personalization                | ✅     | Time-based (lunch/dinner/breakfast) + user history sections           |
| Feed userId from JWT                | ✅     | Route extracts userId, passes to feed builder                         |
| Store categories endpoint           | ✅     | GET /stores/:storeId/categories for tab bar                           |
| Fly-to-cart z-index tokens          | ✅     | Uses --z-toast instead of hardcoded 9999                              |
| Cart sheet transition speed         | ✅     | 200ms (was 300ms)                                                     |
| Cart bounce simplified              | ✅     | 250ms scale(1→1.05→1)                                                 |
| Order status connector animation    | ✅     | Progressive fill on done connectors                                   |
| Store card image height             | ✅     | 120px (was 100px)                                                     |
| Product thumbnail size              | ✅     | 100px (was 80px)                                                      |
| Scrim token                         | ✅     | --color-scrim in light/dark modes                                     |
| Prep active glow token              | ✅     | Uses color-mix with --color-accent                                    |
| Address management API              | ✅     | CRUD endpoints for user addresses                                     |
| Wallet balance + topup API          | ✅     | Balance, topup, transactions, deduct                                  |
| Per-item customizations in cart     | ✅     | Cart items support customization array                                |
| Promo apply at checkout             | ✅     | POST /cart/apply-promo with discount calculation                      |
| Multi-step checkout flow            | ✅     | Address → Offer → Payment → Confirm with step indicator               |
| Search typo correction              | ✅     | Fuzzy matching + common misspellings + "Did you mean?"                |
| Delivery partner card               | ✅     | Name, vehicle, call button in order tracking                          |
| Order tracking map placeholder      | ✅     | Map view placeholder in tracking                                      |
| Food vs grocery timeline labels     | ✅     | Different step labels per mode                                        |
| Prominent ETA display               | ✅     | Large ETA with icon in order tracking                                 |
| Service worker / offline support    | ✅     | Network-first caching, offline retry queue                            |
| Two-column desktop layout           | ✅     | Fixed right cart panel ≥769px (grid approach replaced — see lessons)  |
| Order cards                         | ✅     | Card-based order list with status, items, actions                     |
| Pull-to-refresh                     | ✅     | Touch gesture on mobile with spinner animation                        |
| Home feed API (wired)               | ✅     | GET /feed/home mounted 2026-08 — was orphaned module before           |
| Discovery rails (browser-verified)  | ✅     | 6 sections render: time-based, recently ordered, trending, top rated  |
| Mode accent via html[data-mode]     | ✅     | grocery #2563eb / restaurants #ea580c — verified in browser           |
| Full-screen search overlay          | ❌     | Not built (prior claim false) — inline autocomplete + recent chips    |
| Search typo correction UI           | 🧪     | fuzzyMatch() exists; no dedicated results surface                     |
| Toast host layout fix               | ✅     | #toast-container fixed overlay — was stretching grid row 963px        |

**Browser verification (2026-08, puppeteer + system Chrome):** 19/19 ui-ux tests pass (visual, a11y, perf, console). Desktop two-column, discovery rails, mode accents, add-to-cart → floating cart, fee summary all screenshot-verified. `pnpm verify` gates green.

**Remaining (deferred):**
- Full-screen search discovery overlay (spec §6 "dedicated discovery experience")
- Mode-differentiated rail content (feed is store-based; needs per-mode sections when catalog grows)

---

## Documentation accuracy

| Doc                  | Trust                           |
| -------------------- | ------------------------------- |
| This file + code     | High                            |
| STAGE1–5 checklists  | High (lite)                     |
| API.md / openapi     | Partial (spine)                 |
| ROADMAP.md           | **Aspirational** — not ship log |
| ARCHITECTURE.md      | Mixed target design             |
| old CHANGELOG        | Historical noise only           |
| apps/* product specs | Often aspirational              |

---

## Smoke (spine)

```bash
make setup && make dev
pnpm demo:e2e && pnpm ws:smoke
pnpm verify
```

Run the monolith with `RATE_LIMIT_MAX=100000` for `demo:e2e` — the suite makes thousands of calls and the global limiter
(default 200 req/min) 429s mid-run. `demo:e2e` verified green E2E (fresh seed → full happy/fail/cart/reorder/pins/
returns/offers path) on 2026-08-03.
