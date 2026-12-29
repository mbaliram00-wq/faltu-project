- **Server-authoritative buyer checkout quote:** JWT `POST /cart/quote` returns a buyer/cart/options-bound quote with 120s expiry and no order or HARD stock reservation; `POST /cart/checkout` requires its `quoteId` and revalidates stock, promo, fee and pricing before order/payment. Buyer web/mobile review the quoted total; stock trim is a separate action followed by a new quote.
# Changelog

**Last Updated:** 2026-12-29
**Status: Implemented** (release notes — spine honesty; not stage theater)

Keep a Changelog style. Only real releases / honesty fixes.

Historical micro-stage spam (Stages 6–530 narrative): superseded — the full record is in git history (commit before `archive/` was removed 2026-10-18).
  Checklists: Stage 1–5 only (stage-theater archive removed 2026-08-08, recoverable from git history).

## [Unreleased]

- **Buyer carts and delivery area** — Restaurant carts recheck menu availability. Grocery carts count the buyer’s own active holds and refresh stale stock. Both services compare the unrounded distance against the tightest city or outlet limit, capped at 5 km.
- **Rider assignment** — A successful claim records the rider, accepts the applicable offer and appends the `PACKED` → `ASSIGNED` order event in one transaction. After commit the server attempts to notify only the winner. Retrying the same claim does not send a second notification.

- **Payout release hardening (2026-11-06):** removed the payout method from the Razorpay payment provider and removed PSP injection from payout routes/service. The payout endpoint is ledger-only (`PENDING`); caller-supplied `razorpayFundAccountId` continues to fail closed with `PAYOUT_DESTINATION_UNVERIFIED`. Live transfers stay disabled until the beneficiary lifecycle, atomic claim and Finance/Compliance review are complete.

### Added

- **buyer-web UI:** React owns `/` `/search` `/store/:id` `/cart` `/checkout` `/orders`. Vanilla `main.ts` is actions only (`enableReactShell`, `syncReactState`). Deleted `VanillaHost`, `HomeRoute`, `/glass`. Search intent, unit price, cart-conflict dialog.
- **buyer-mobile UI:** guest Home/Search/Cart (Orders/Profile → Auth). Local `parseSearchIntent`. `LocationProvider` mounted. Sticky cart no longer double-counts nav inset (`useBottomChrome`). Guest cart cache. Orientation unlocked; Android keyboard `resize`.

- **Outbound webhook outbox (webhooks, WEBHOOKS_REFERENCE.md §4):** `WebhookDelivery` table — every order transition enqueues one row per enabled partner webhook; monolith worker sweeps due rows every 2s (single POST per attempt, exponential backoff via `nextAttemptAt`, auto-disable at 5 consecutive failures, dead-letter on disabled/deleted webhook). Retries now survive restarts (the old in-process chain lost them); delivery stays best-effort and never blocks the transition.
- **Payout settlement (`@faltu/modules/payout-settlement`, CONTEXT.md C1/C2):** weekly rider + partner settlement calc (`POST /payouts/weekly` — DELIVERED orders per ISO week, 15% platform fee, READY upserts, READY/PAYOUT_CREATED never overwritten; partner leg groups delivered orders by `Store.partnerId` in the same batch); idempotent payout ledger items (`POST /payouts/payout`, `idempotencyKey`, settlement → PAYOUT_CREATED while the payout row remains PENDING; this endpoint itself performs no disbursement); live PSP transfer is disabled and must not be inferred from ledger creation; fraud clawbacks (`POST /payouts/clawbacks` + `:id/apply` — atomic single-transaction apply, recipient must match the original payout, original payout immutable, 409 guards); earnings (`GET /payouts/earnings/me`); PSP report reconciliation (`POST /payouts/financial-settlement` — MATCHED ≤₹10 / MISMATCH_OVER/UNDER vs CONFIRMED internal by day+provider; `GET /payouts/mismatches`). Models `PayoutSettlement`/`Payout`/`PayoutClawback`/`FinancialSettlement` durable.
- **Payout settlement hardening (review round 2):** weekly calc aggregation is now 2 queries total (was 2N+1 per-rider fan-out); keying moved from `updatedAt` to new `Order.deliveredAt` (set on the DELIVERED transition — status later moves to RETURNED/SETTLED without shifting the settlement week); `GET /payouts/settlements?attention=stale&staleDays=7` lists READY settlements with no payout older than the cutoff; clawbacks above ₹10,000 require `demandNoticeRef` (409 `CLAWBACK_DEMAND_REQUIRED` — legal demand-notice gate); reconciliation beyond tolerance with an array `rawReport` now records per-transaction `discrepancies` (`unmatchedInternal`/`unmatchedPsp` line IDs).
- **Real Razorpay refunds (payment A3.5):** `createRazorpayProvider` (orders/payments/refunds + webhook HMAC verify/parse); `markRefunded` calls PSP refund when configured (`RAZORPAY_KEY_ID`/`KEY_SECRET`), deterministic idempotency key (`refund_<paymentId>`) so retries never double-refund, `pending` refund → retryable 409 `REFUND_PENDING` (ledger stays CONFIRMED until money is back), failure → 409 `REFUND_FAILED` with ledger untouched; webhook accepts `x-razorpay-signature` (verified against `RAZORPAY_WEBHOOK_SECRET`, falling back to `PAYMENT_WEBHOOK_SECRET`); `payment.failed` webhook now marks the payment FAILED and cancels the order instead of confirming it.
- **Refund retry backoff (payment):** `Payment.refundRetryCount` (atomic bump on CONFIRMED); a `REFUND_PENDING` retry past 3 attempts escalates to 409 `REFUND_ESCALATED` (manual ops) instead of looping the same idempotent PSP call; counter resets on processed refund.
- **Batch location ingest (dispatch, LOCATION_INGESTION.md B1.1):** `POST /dispatch/location/batch` — up to 20 pings/call, rider self only, per-ping staleness guard, 10s batch throttle (spec rate table).
- **Nearest-rider kRing widening + fallback (dispatch B2.2):** `findNearestRidersH3WithFallback` — kRing 2→4 widening, geo-index haversine fallback, location-KV last resort, never 500 on empty geo; `GET /dispatch/nearest` consumes it.
- **Stale-rider sweeper (monolith):** 60s interval scans `faltu:rider:loc:*`; expired keys clean their geo-index + H3 membership entries.
- **Razorpay env (env):** `RAZORPAY_KEY_ID` / `RAZORPAY_KEY_SECRET` / `RAZORPAY_API_BASE` / `RAZORPAY_WEBHOOK_SECRET` — optional; absent = mock PSP (dev).
- **Refund-advice verdict counter (monolith):** `refund_verdicts_total{verdict}` counted on `GET /payments/:id/refund-advice`; `HighManualReviewQueue` alert fires past 100 MANUAL_REVIEW/day — the measurable trigger for the refund-engine ML model layer (static rules remain the fallback).

### Changed

- **Partial-line returns (returns, REVERSE_LOGISTICS.md):** `POST /returns` accepts `orderItemIds` (validated ⊆ order, 400 `INVALID_RETURN_ITEMS` otherwise); verified inspection refunds only the returned lines' purchase value — `Payment.refundedAmountPaisa` records the partial amount on the ledger (null = full refund), `resolutionAmountPaisa` persisted on the return; `POST /orders/:id/return` reason codes widened to the full 7 (`UNDERWEIGHT`/`MISSING`).
- **Flag invalidation pub/sub (config):** `updateFlag` publishes to `faltu:flags:invalidate` (injectable `deps.pub`); monolith subscribes on a dedicated connection and drops its 60s DB-row flag cache — cross-process coherence for future replicas/consumers.
- **Feature-flag client SDK (`@faltu/feature-flags`):** `createFeatureFlagClient({ baseUrl, headers })` → `isEnabled(key, ctx)` with server-identical local evaluation (rollout FNV-1a bucketing, userIds/cohorts/devices/geoAreas targeting), 60s list cache with stale-cache fail-open, `refresh()`, admin `patch(key, body)` (invalidates cache). Auth via headers.
- **Moderation SLA scan (moderation):** `POST /moderation/sla-scan` (admin) — PENDING reviews past priority SLA (P0 24h / P2 48h) escalate to `ESCALATED` + `escalatedAt` for ops; optional `olderThanMs` override; idempotent, only PENDING rows move.
- **DB policy rules (moderation):** `ModerationRule` table — admin-managed regex rules (name, pattern, BLOCK/FLAG, reason, `excludeCategories`, enabled) merged with code rules in `moderateText`; `GET/POST /moderation/rules` + `PATCH/DELETE /moderation/rules/:id` (admin); invalid regexes rejected at write, skipped at eval.
- **Geo/device flag targeting (config):** `FeatureFlag.devices` (string allowlist, `ctx.device`) and `geoAreas` (haversine circles, `ctx.geo`) — both bypass rollout; admin `PATCH /config/flags/:key` accepts/validates them; persisted in Postgres (`devices String[]`, `geoAreas Json`).
- **require_pin checkout gate (serviceability):** when the `require_pin` feature flag is on, `/cart/checkout` without `lat`/`lng` (and no saved pin) → 400 `PIN_REQUIRED`; kills the city-anchor bypass of the range check. Saved delivery pin still honored. e2e: flag on → no-pin checkout rejected → flag restored.
- **GeoHash store-serviceability index (config):** BFS tile covers (`coveringCells` — center within radius + half-diag), lookup = point cell + 8 neighbors, res 7 fallback 6; Redis `faltu:geo:store:{cell}` TTL 24h; admin `POST /config/serviceability/reload` → `{cities, tiles, at}`; fail-open scan on miss. Helpers in `packages/utils/src/geo.ts`.
- **Content moderation lite (moderation):** Stage 1 pre-filter (PII phone/email/UPI + HTML/script injection BLOCK; spam + >5 emoji FLAG), blocklist + policy rules, `moderateText` → `ModerationResult` + `ModerationReview` queue; admin `/moderation` CRUD + `PATCH /moderation/reviews/:id/decision` (APPROVE overrules → ALLOW; ESCALATE; REJECT).
- **Header API versioning (spine):** multi-version registry — `2026-07-01` deprecated (sunset 2027-08-01), `2026-08-01` current; omitted `Accept-Version` → oldest active; `Faltu-Latest-Version` header; per-version handler fork live on `GET /orders` (v2 `{ orders, meta:{count,version} }` shape).
- **Peak-window batch collector (dispatch):** 500ms buffer gated by surge ≥ 1.5 (injectable `isPeakHour`); peak = offers withheld (`POST /dispatch/offers` → `[]`, queued) and flush assigns via Hungarian `solveBatchAssignment`; admin `GET /dispatch/batch/status` · `POST /dispatch/batch/flush` · `PATCH /dispatch/batch/peak` (ops override).
- **Delivery-fee itemization (pricing):** surge multiplier (rule engine, cap 3.0) applied to the city delivery fee at checkout; `deliveryFeePaisa` (charged, 0 = free), `surgeMultiplier`, `surgeFeePaisa` (uplift) persisted on `Order`; skipped when promo-free; returned on `/cart/checkout`.
- **Per-store serviceability coords (config):** `PATCH /config/stores/:storeId/geo` (admin) sets per-store lat/lng/radius — overrides the city anchor for `GET /config/serviceability` distance checks and GeoHash index tiles (reload re-indexes); stores with coords but no city linkage still get covered.
- **Valhalla ETA module (new `@faltu/modules/eta`):** `createEtaProvider` — road-network ETA via Valhalla `sources_to_targets` when `VALHALLA_URL` set (1.5s timeout), haversine fail-open on engine error, straight-line fallback otherwise; feeds dispatch `etaToStoreMin`/`etaToBuyerMin` RiderScore factors through the injectable `etaProvider` seam (haversine proxy remains default).
- **Surge zone detection (dispatch, CONTEXT.md SurgeEvent):** `GET /dispatch/surge/zones` — active demand (orders per store coords via `getStoreLocation` seam, anchor-cell fallback) × idle-rider supply (live fixes) bucketed into H3 res-7 cells, rule-based per-zone multiplier (same caps as city-wide), sorted by intensity; offer path consumes the store's zone via `getZoneSurgeMultiplier` seam (global multiplier remains fallback); 5-min precompute cache live (`precomputeZoneSurgeCache` — startup + 5-min interval writer, cache-first `getZoneSurgeMultiplier` read).
- **Preference center (notification, NOTIFICATIONS.md §4):** `GET/PUT /notifications/preferences` — per-user channel toggles (`push`/`sms`/`email`, default all on) + quiet hours (`quietStart`/`quietEnd` "HH:MM" in `timezone`, overnight windows wrap, equal/null = none); `NotificationPreference` model; fan-out filtered via `filterChannelsFor`/`isQuietHour` (disabled channels dropped, all suppressed in quiet hours).
- **Device-token registry + idempotent fan-out (notification):** `PUT /notifications/devices` registers FCM push tokens (`DeviceToken` model, per-user latest-updated wins, `PUSH_DEVICE_TOKEN` mock fallback); every monolith delivery keys a Redis SETNX (`faltu:notif:delivered:{id}`, 24h) before any send — duplicate ORDER_STATUS events cannot double-push. `fcmPushProvider` now resolves the token for the actual userId.
- **Outbound notification providers (notification):** `deliverChannels` best-effort fan-out from the monolith on order-status + substitution events — FCM HTTP v1 push (`FCM_SERVICE_ACCOUNT` JSON path/inline, JWT bearer from service-account key), SMS/email via generic webhooks (`SMS_WEBHOOK_URL`/`EMAIL_WEBHOOK_URL`, 3s timeout), console fallback; failure never breaks the flow (in-app inbox stays the source of truth).

### Changed

- **Delivery matching (spine):** 6-factor weighted RiderScore on `POST /dispatch/offers` (ETA-to-store/buyer via Haversine proxy, surge, rating, idle fairness, store familiarity; scores + factors persisted on `DispatchOffer`); H3 res-9 hex membership index + kRing nearest-rider query on `GET /dispatch/nearest` (k_ring ≤ 4); Hungarian batch solver `solveBatchAssignment` (O(n³) Kuhn–Munkres, greedy fallback >100 riders, brute-force-verified). Coarse geohash buckets keep serving 25km pool scans.
- **Location ingestion (spine):** speed/heading/accuracy/battery telemetry; 422 `SPEED_ANOMALY` (>250 km/h) / `HEX_JUMP_ANOMALY` (derived teleport) guards — bad fixes never stored; per-rider 1 ping/5s throttle → 429 `RATE_LIMITED` + `Retry-After`.
- **Dynamic pricing (spine):** rule-based surge multiplier (`GET /dispatch/surge` — demand/supply × peak-hour × rain, cap 3.0) feeding the offer-path surge factor.
- **Recommendations (spine):** co-purchase + popularity on OrderItem history (`GET /stores/:id/recommendations`).
- **Fraud (spine):** `FraudScore` audit row per order — temporal-anomaly, amount-spike (3σ/7-day), device/address velocity (Redis TTL windows; `deviceId`/`deliveryAddress` now persisted on `Order`); Tier-3 LLM advisory (rules > 0.6 → Ollama via `@faltu/ai-gateway`, `LLM_ENABLED=1`, logged, never decides).
- **Header API versioning (spine):** `Accept-Version` negotiation, `Faltu-Version`/`Faltu-Latest-Version`, RFC 9745 `Deprecation` + RFC 8594 `Sunset`, 410 `version_sunset` / 400 `unknown_version` — global middleware in monolith.
- **`@faltu/ai-gateway` fixed:** was `noEmit` (never built, zero consumers); composite build + providers exported — first consumer: fraud Tier-3.
- **`AppError` headers:** error middleware forwards `Retry-After` etc.; `rateLimited()` helper (429).

### Truth freeze updates

- Status rows above moved 🧪; remaining ❌ = external infra (Redpanda/Temporal/Scylla/HTTPS/PSP/ONNX/Valhalla server, ML models) + deliberate deferrals (API GW per ADR-036). Per-version handler forks, the peak-window collector, the Valhalla ETA client seam, and outbound notification providers are no longer deferred — live since 2026-08-05/06.

### Changed

- **Truth freeze:** `IMPLEMENTATION_STATUS.md` rewritten — ✅ only for durable spine; prototypes marked 🧪.
- **Stage theater removed:** `docs/archive/stage-theater/` deleted 2026-08-08 (525 generated files; recoverable from git history). Active checklists: Stage 1–5 only.
- **CHANGELOG slimmed:** prior mega-log moved to archive; stop claiming “39/39 roadmap shipped”.
- **`ENABLE_PROTOTYPES`** (default off): monolith mounts spine only; B2B/AI/DR/passkey/security-center behind flag. Health `checks.prototypes` = `on`|`off`.
- **`POST /auth/dev-login`**: local JWT for seeded users (404 in production).
- **Mock PSP helpers** (`mockPspWebhook` / `mockGatewayTxId`) for webhook auth demos.
- **Inventory reserve**: atomic `updateMany` with `quantity >= n` (no oversell race).
- **buyer-web**: spine mode hides prototype cards; Dev login button; prototypes badge from health.
- **`docs/PROTOTYPES.md`**: promotion / quarantine policy.

### Fixed

- **demo:e2e SEED** was missing `adminId`, `product2Id`, `product3Id`, and both
  substitute prices — admin tokens signed with `sub: undefined` (broke
  `POST /returns/:id/inspect` with a 500) and the cross-category substitute
  call dropped its id. All ids/prises now match `seed-ids.ts`.
- **Seed substitute price**: cheese 9000 → 5000 paisa — inside the documented
  1.3× substitution cap (butter 4500 → ≤5850). The old price made the
  `substitute` smoke 409 `SUBSTITUTE_TOO_EXPENSIVE` on a fresh seed.
- **demo:e2e returns assertion**: verified approved-return auto-refund via the
  payment ledger (`GET /payments/by-order/:id`) instead of `order.refund`,
  which only exists on the return/cancel POST responses, not the GET order model.
- **docs**: `demo:e2e` header + `IMPLEMENTATION_STATUS.md` smoke section note
  that the monolith needs `RATE_LIMIT_MAX=100000` for the suite.
- Docs no longer present Map/KV prototypes and heuristic AI as production-complete.
