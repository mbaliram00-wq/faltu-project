# Implementation Stages — Forward Checklist

**Last Updated:** 2026-11-21
**Status:** Partial — historical stage completion notes plus a forward checklist. Current repository source and [IMPLEMENTATION_STATUS.md](./IMPLEMENTATION_STATUS.md) take precedence; app references have been reconciled to the draft consolidation.

> Live map: [IMPLEMENTATION_STATUS.md](./IMPLEMENTATION_STATUS.md) (wins over this file).
> Roadmap context: [ROADMAP.md](./ROADMAP.md) (aspirational; phases mapped below).
> **Gap-fills** — decisions made autonomously where docs were silent — are marked `[gap-fill]` with rationale. Challenge any of them before building.

---

## Stage A — Productionize spine

_Blocks everything. No new features. Maps to ROADMAP Phase 1 + the ❌ "Production" row in IMPLEMENTATION_STATUS._

### A1. HTTPS + edge

| # | Check | How |
| --- | --- | --- |
| A1.1 | TLS termination | ✅ `Caddyfile` (repo root): localhost + prod blocks, auto-HTTPS via Let's Encrypt, `local_certs` for dev — live-proxy verify pending (infra) |
| A1.2 | WSS through same proxy | ✅ `reverse_proxy /ws/* ws-gateway:3001` in Caddyfile (path-based) + `handle_path` alt block |
| A1.3 | HSTS + security headers | ✅ helmet on monolith (`server.ts:180`) + Caddy `header` block (HSTS, nosniff, DENY frame, referrer, permissions); proxy pass-through verify pending (infra) |
| A1.4 | Rate limit survives proxy | ✅ `app.set('trust proxy', 1)` in `NODE_ENV=production` (`server.ts:146`); verify with repeat-request 429 test |
| A1.5 | Env split | ✅ `.env.production` from `.env.example`; `NODE_ENV=production` returns 404 on `/auth/dev-login` (`server.ts:1620`); assert in smoke |

### A2. Observability + alerting

| # | Check | How |
| --- | --- | --- |
| A2.1 | Metrics scrape | ✅ `/metrics` (hand-rolled Prometheus text, `metrics.ts`) — `GET /metrics` at `server.ts:605`; scrape by Prometheus/Grafana Cloud free tier. `[gap-fill: keep hand-rolled registry — only ~4 families; prom-client only if families > 15]` |
| A2.2 | SLO alert rules | ✅ `infra/prometheus.rules.yml`: MonolithDown, High5xxRate, HighP99Latency, WsBroadcastLag + burn-rate (HighBurnRate/ErrorBudgetDepleted) per [SLA_SLO.md](./SLA_SLO.md) |
| A2.3 | Paging path | ✅ gap-fill: no PagerDuty at this scale — rotation process documented in [ON_CALL.md](./ON_CALL.md) (escalation + handoff, Stage-1 surface); Grafana Alerting webhook when Grafana joins compose |
| A2.4 | Structured logs | ✅ pino via `@faltu/utils/logger` in monolith (boot/request/error — `server.ts`) + ws-gateway boot (was `console.log`). Redaction built in. Net-new log points: none |
| A2.5 | Order SLA dashboard | 🧪 layout + per-panel alert spec in [SLA_SLO.md](./SLA_SLO.md) §3 (p95/p99 per service, burn-rate, RED, SLA timers); Grafana panel provisioning deferred — no Grafana service in compose |

### A3. Real PSP

| # | Check | How |
| --- | --- | --- |
| A3.1 | PSP behind existing seam | Razorpay (checkout role) implementing the `mock-psp.ts` interface. `[gap-fill: Razorpay = India q-commerce default, UPI-native; seam already exists, no new abstraction]` |
| A3.2 | Webhook auth | Reuse `webhook-auth.ts` HMAC verification with real PSP secret; `ProcessedWebhook` dedup unchanged |
| A3.3 | Sandbox e2e | Full lifecycle: create → checkout → webhook → `PAYMENT_CONFIRMED` → stock `CONSUMED` |
| A3.4 | Failure path smoke | Webhook replay (dedup hit), bad signature (401/403), PSP timeout (order stays `PENDING_PAYMENT`, stock HARD → released by TTL job) |
| A3.5 | Refund via PSP | `refund-engine.ts` (exists) wired to Razorpay refund API; assert `REFUNDED` transition + `OrderEvent` row |

### A4. Push notifications

| # | Check | How |
| --- | --- | --- |
| A4.1 | Device tokens | ✅ `DeviceToken` Prisma model (userId, platform, token, lastSeenAt); `POST /notifications/devices` register/unregister |
| A4.2 | FCM sender | ✅ `fcmPushProvider` in `packages/modules/notification/src/providers.ts` — FCM HTTP v1 API, service-account JSON from `FCM_SERVICE_ACCOUNT` env. `[gap-fill: FCM first — Android-dominant market; APNs when iOS app ships, same sender interface]` |
| A4.3 | Fan-out rule | ✅ `deliverChannels` — notification store write → channel providers (WS push when online, FCM offline/background, console fallback). One function, both paths |
| A4.4 | Rider offer push | ✅ `POST /dispatch/assign` + offer-accept push to rider via `notifyRiderOnAssign` seam: inbox notification + `deliverChannels` (FCM with `android.priority: 'high'`, WS online) + WS `dispatch.assigned` event; fresh-assignment-only (no re-assign double-push); push failure never fails the assignment |
| A4.5 | Smoke | ✅ demo-e2e registers FCM device token (`PUT /notifications/devices`) then asserts ws-gateway `order.status` push payload (Redis fan-out; real FCM needs creds — dev = console fallback) |

### A5. Stage A gate

`pnpm verify` green + A1–A4 smokes green against a deployed (not localhost) environment. Sign-off: Eng.

---

## Stage B — Real dispatch (Delivery Time Equation owners)

_Maps to ROADMAP Phase 2 geo items + ❌ "Delivery matching (H3)" / "Location ingestion" rows. Target: Assignment Delay p99 < 60s._

### B1. Location ingestion

| # | Check | How |
| --- | --- | --- |
| B1.1 | Ping endpoint hardened | ✅ `POST /dispatch/location` + batch ingest (`POST /dispatch/location/batch`, up to 20 pings, 10s throttle) — max staleness guards, future timestamps rejected |
| B1.2 | Hot storage | ✅ Rider positions in existing Redis geo-index (`geo-index.ts`); TTL per rider key; stale-rider sweeper (60s interval timer in monolith) |
| B1.3 | Rider-app loop | ✅ delivery-app `startLocationPing` (default 15s, best-effort, stop() to end) → POST `/dispatch/location`; foreground-only helper; retained rider UI is delivery-mobile, and device-level background/permission behavior remains an acceptance gate |
| B1.4 | Privacy | ✅ Location readable only by dispatch internals + admin; rider history not persisted beyond TTL `[gap-fill: matches PRIVACY.md intent; persistent trip history is Stage C+ decision]` |

### B2. H3 candidate selection

| # | Check | How |
| --- | --- | --- |
| B2.1 | H3 indexing | ✅ `h3-js` dep; `h3IndexUpsert` at res 9 (`H3_DISPATCH_RESOLUTION`), `findNearestRidersH3` kRing query (max ring 4), wired in dispatch routes |
| B2.2 | Fallback | ✅ `findNearestRidersH3WithFallback` — ring widen, haversine fallback, empty geo returns [] (no 500) |
| B2.3 | Boundary test | ✅ 10 unit tests incl. edge/boundary + fallback (`h3-index.test.ts`) |

### B3. Scoring + DispatchOffer lifecycle

| # | Check | How |
| --- | --- | --- |
| B3.1 | RiderScore v1 | ✅ Weighted sum already live (load + haversine, `scoreRider`); full DISPATCH_SCORING_V2 factor set deferred until rider history exists |
| B3.2 | DispatchOffer model | ✅ Prisma `DispatchOffer` (orderId+riderId unique, status OFFERED/ACCEPTED/DECLINED/EXPIRED/WITHDRAWN, expiresAt). `prisma generate` + db:push applied |
| B3.3 | Offer flow | ✅ `POST /dispatch/offers` (top-N ranked to pool), `POST /dispatch/offers/:orderId/accept` (first-accept wins, rivals WITHDRAWN, order→ASSIGNED), `GET /dispatch/my-offers` |
| B3.4 | Expiry | ✅ **lazy expiry** (`expireStaleOffers` on any read), 30s OFFER_TTL_MS — no timer job. Revisit with a scheduler when fleet > 100 |
| B3.5 | Rider UI + push | 🧪 Historical rider-web UI retired; delivery-mobile includes an Offers tab and dark-store-web retains dispatch-offer controls. Real offer, notification, expiry and offline behavior must pass native/device tests before this stage can be called complete |
| B3.6 | Metrics | ✅ `assignment_delay_seconds` histogram on `/metrics`, observed at ASSIGNED transition — `updatedAt` as PACKED-time proxy (see ponytail note in `server.ts`); assert p99 < 60s in load test |

Test: `offers.test.ts` (8 cases: create/rank/withdraw, non-PACKED reject, accept win + rival withdraw + assignment + transition, expired/closed rejects, my-offers scope). API client: `createDispatchOffers` / `listMyDispatchOffers` / `acceptDispatchOffer`.

### B4. Stage B gate

`scripts/chaos-dispatch.mjs` (exists) green with offers enabled + B3.6 latency assertion. Sign-off: Eng + Ops.

---

## Stage C — Money depth

_Maps to ROADMAP Phase 2/4 financial items. Refund engine already exists — this stage is settlement + reconciliation._

### C1. Payout Settlement

| # | Check | How |
| --- | --- | --- |
| C1.1 | Models | ✅ `PayoutSettlement`, `Payout`, `PayoutClawback` Prisma models (names per CONTEXT §5 — not `Settlement`) |
| C1.2 | Weekly batch | ✅ `POST /payouts/weekly` — aggregate delivered orders per rider/partner → settlement report (`updatedAt`-keyed → `Order.deliveredAt` keyed) `[gap-fill: manual endpoint, not cron; extract worker if run > 5 min]` |
| C1.3 | State flow | ✅ Order `SETTLEMENT_PENDING → SETTLED` transitions + `OrderEvent` rows (states already canonical) |
| C1.4 | Earnings read | ✅ `GET /payouts/earnings/me` rider/partner read-only accrual (real-time display, not money movement — CONTEXT §5) |
| C1.5 | Clawback path | ✅ Fraud clawback: deduct from next payout; `payout_clawbacks` table, original payout immutable (`POST /payouts/clawbacks` + `:id/apply`) |
| C1.6 | PSP payout role | ⛔ Live payout execution is disabled: payout routes have no PSP client injection and create only `PENDING` ledger items; caller-supplied `razorpayFundAccountId` returns `PAYOUT_DESTINATION_UNVERIFIED`. Re-enable only after verified beneficiary lifecycle, atomic settlement claim, sandbox/integration tests and Finance/Compliance sign-off |

### C2. Financial Settlement (reconciliation)

| # | Check | How |
| --- | --- | --- |
| C2.1 | PSP report ingest | ✅ Daily Razorpay settlement report (CSV/API) parsed → matched against `Transaction` rows (`POST /payouts/financial-settlement` — MATCHED ≤₹10 / MISMATCH_OVER/UNDER vs CONFIRMED internal by day+provider) |
| C2.2 | Mismatch queue | ✅ `GET /payouts/mismatches` (unmatched/over/under amounts, per-transaction `discrepancies`); admin-web reconciliation list surface pending — no auto-correction |
| C2.3 | Smoke | ✅ `lifecycle.integration.test.ts` — seeded CONFIRMED payment + synthetic report ₹5 short → `MISMATCH_UNDER` flagged in `GET /payouts/mismatches` (live-server smoke, skips when down) |

### C3. Stage C gate

Full-cycle test: order → pay → deliver → weekly batch → payout (sandbox) → reconcile clean. Sign-off: Eng + Finance-adjacent reviewer.

---

## Stage D — AI on real rails

_Maps to ROADMAP Phase 2.5. Gate: Stage A live (cost tracking needs real traffic baseline)._

| # | Check | How |
| --- | --- | --- |
| D1 | Real provider | ✅ `OpenAiCompatibleProvider` in `packages/ai-gateway/providers.ts` (interface `LlmProvider` exists; Mock/Ollama/OpenAI-compatible all present). `[gap-fill: OpenAI-compatible API, not vendor SDK — keeps Ollama/any-provider swappable, zero new dep shape]` |
| D2 | Budgets live | ✅ `GET /ai/costs` (admin) — per-feature rows from wired `onCall` hook (calls, costPaisa, tokens, avg latency, cached/degraded); in-memory, resets on restart. `BudgetExceededError` path remains test-covered |
| D3 | Semantic cache | ✅ Redis cache in gateway config exists (`cacheKv`); assert hit-rate metric on repeated assistant queries |
| D4 | AI reorder | ✅ Degraded deterministic reorder output (`reorder` in ai-gateway degraded registry — no `pickReorderOrder` symbol; buyer-app reorder-card consumes it) |
| D5 | RRF search | ✅ `rrf.ts` (BM25 + vector, k=60) + Typesense live: `make typesense-up` + reindex → `/catalog/search` returns `backend: typesense` (flag `typesense_search` gates; hybrid needs Ollama embeddings) |
| D6 | Assistant stays heuristic | ✅ 7-stage graph NOT wired to LLM until 50K+ historical orders (ROADMAP's own gate). Assert heuristics path still default |

Gate: D1–D5 green, per-feature daily cost < configured budget in staging for 7 days.

---

## Stage E — Event backbone (conditional)

_Do NOT start on schedule. Start only when a trigger fires. Maps to ROADMAP Phase 3._

| Trigger | Signal |
| --- | --- |
| T1 | WS pub/sub fan-out measurably drops messages under load (chaos test) |
| T2 | ≥2 modules need the same cross-module event (e.g. order transition → notification + analytics + fraud) |
| T3 | Refund/multi-vendor saga choreography has ≥3 compensating paths and debugging hurts |

| # | Check | How |
| --- | --- | --- |
| E1 | Redpanda in compose | ✅ single broker, `platform` profile (host 19092→29092); verified live (`rpk cluster info`) |
| E2 | Outbox from PG | ✅ polling publisher in monolith (`startOrderEventsBusPublisher`): order_events → BUS_TOPIC `order.transitions` every 5s, batch 200, Redis cursor (`faltu:bus:order-events-cursor`) — restart-safe, duplicate-tolerant mirror. Debezium only when lag matters |
| E3 | Consumers | ✅ analytics leg: `order:placed`/`order:delivered` on ANALYTICS_TOPIC + monitor consumers (map-match daemon already live). Notification leg intentionally not on bus — Redis pub/sub stays authoritative for WS fanout (bus = mirror by design) |
| E4 | Temporal decision | Only if T3 fired: refund saga first workflow; workflow code lives in owning module per CONTEXT §8 Saga rule |

---

## Explicitly deferred (do not build — docs agree)

| Item | Source |
| --- | --- |
| Subscriptions / loyalty | ROADMAP Phase 5 — Zepto killed 2/3 models |
| Dark store robotics / AMR | Phase 6 — needs 10+ stores |
| ONDC integration | Deferred — 22% seller activation |
| Social listening | Deferred — lowest ROI |
| Restaurant marketplace | Phase 7 gate: city profitability + 500+ dark stores first |
| Full ReBAC (OpenFGA) / SCIM product | Phase 3.5 seams exist; product only on enterprise demand |
| Multi-region DR | `dr` module is KV prototype; real DR needs production traffic to justify |
| Microservices split / API gateway process | Monolith is the edge until Stage E triggers |

## Cross-stage quality gate (every stage)

```bash
pnpm verify              # typecheck + lint + test + build
pnpm check:api-contract  # openapi ↔ routes ↔ docs
pnpm demo:e2e && pnpm ws:smoke
```

New HTTP surface in any stage → update `docs/openapi.yml` + `docs/API.md` in the same PR or `check:api-contract` fails.

## Sign-off

| Stage | Eng | Date | Notes |
| --- | --- | --- | --- |
| A — Productionize | | | A1–A5 green vs deployed env |
| B — Real dispatch | | | Assignment delay p99 < 60s proven |
| C — Money depth | | | Full cycle reconciles clean |
| D — AI rails | | | Budgets hold 7 days |
| E — Events | | | Only on trigger T1/T2/T3 |
