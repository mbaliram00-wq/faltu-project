## 2026-08-02 — Docs accuracy pass

- `IMPLEMENTATION_STATUS.md` fully refreshed: 29 modules + 3 platform packages mapped; 9 ADRs flipped ❌→✅ (021, 023–028, 037, 039); HTTP surface table now covers all 16 route groups including /auth, /supplier, /kitchen, /pharmacy, /subscriptions, /gourmet, /assistant, /images, /pickpath, /dr, /experiments; docs-accuracy rows corrected (apps/* live, API.md/openapi partial, security/auth partial).
- ROADMAP: Redpanda Integration re-ticked ❌ (was [x] with no code — Redis pub/sub is the live bus; correction documented).

## 2026-08-02 — All modules wired + buyer-web smart card

- Monolith mounts `/subscriptions`, `/gourmet`, `/assistant`, `/images`, `/pickpath`, `/dr`, `/experiments` — every one of the 22 packages now has a live HTTP surface (routes exported from package indexes, dists rebuilt).
- buyer-web Smart card: AI plan (query + budget → 7-stage graph → cart lines added), gourmet curated section (badges + premium prices), Pro membership (claim invite code, status, Z-Coins balance).
- Tests: 565 unchanged (routes covered by typecheck + node --check).

## 2026-08-02 — Agentic Experimentation Pipeline (Phase 5) — roadmap complete

- `@faltu/modules/experiments`: 7-agent loop — Signal (z≥3 anomaly) → Hypothesis (LLM seam, deterministic fallback) → Design (sample size α=0.05/β=0.20/MDE, FNV bucketing) → Integrity (SRM chi-square, auto-pause p<0.01) → Results (CUPED variance reduction, z-test) → Decision (promote only p<α AND margin>5%) → Content (deploy seam).
- Wald SPRT early stopping with β=0.20 boundaries; pure-TS stats internals (normCdf, normInv, incomplete gamma).
- Tests: 552 → 565.

## Roadmap complete — all 39 items shipped**

## 2026-08-02 — Multi-Region DR controller (Phase 3)

- `@faltu/modules/dr`: active-passive failover decision logic — infra (replicated secondaries, DNS) is the seam.
- Quorum failure detection (3 consecutive probe failures → PRIMARY_DOWN); DEGRADED below quorum.
- Split-brain guard: fencing the old primary MUST succeed before promotion; fence failure aborts with reason.
- Replay-offset checkpointing on failover (bounded replay, e.g. 10K events).
- Recovery: old primary healthy → RECOVERING → STANDBY; pre-promotion recovery stands down; `reset` for post-incident ops.
- Tests: 546 → 552.

## 2026-08-02 — AI Shopping Assistant (Phase 4, ADR-021)

- `@faltu/modules/shopping-assistant`: 7-stage state graph — Plan (LLM) → Retrieve (deterministic) → Judge (LLM rubric) → Price/Deal Enforcement → Quantity Selection → Guardrails → Cart Assembly → Content Refinement (LLM).
- LLM stages injectable (ai-gateway seam); deterministic fallbacks keep the graph completing without a model.
- Timeout budgets per spec: plan <1s, retrieve <500ms, judge <2s, total <5s; timeout marks `abortedStage` and falls through.
- Quantity selection = min(budget, stock, 10); veg guardrail; budget never exceeded.
- Tests: 540 → 546.

## 2026-08-02 — Dark Store pick-path + Subscriptions (Phase 5 cores)

- `@faltu/modules/pickpath`: nearest-neighbor pick sequencing over zone-grid layout, zone-clustered runs (frozen→chilled→ambient, cold-chain walking), greedy order batching by zone overlap with savings metric. AMR/gRPC control plane deferred (transport seam); drives manual picker worklists now.
- `@faltu/modules/subscriptions`: Zepto-Club-pattern invite-only membership (₹99/mo), renewal extends from current expiry, cancel; PRO benefits 5% cashback + priority delivery with checkout entitlement check; Z-Coins paisa-exact ledger (accrue 5%, redeem capped, never negative); invite codes case-insensitive with maxUses + audit.
- Tests: 534 → 540.

## 2026-08-02 — Image Pipeline + Premium Gourmet (Phase 2 + 3 complete)

- `@faltu/modules/images`: responsive variant ladder (160/320/480/640/1024 webp), versioned CDN URLs (`/products/{id}/{version}/{width}.webp` → immutable max-age, SWR), `srcset` builder, `aspectBox` dimension metadata for CLS-free layouts. WebP codec (sharp) + Cloudflare edge = infra seams.
- `@faltu/modules/gourmet`: curation overlay (rank/badge/premium price), `curatedSection` ordering (overlay rank, fallback sales×rating), `premiumPrice` 20–30% above mass-market, AOV cohort stats + lift tracking (gourmet vs standard, target ₹550→₹700+).
- Tests: 518 → 528.

## 2026-08-02 — B2B verticals wired into monolith

- `/supplier`: supplier registration (ops/admin), supply-order create (ops/store), transition (supplier/ops), statements generate + markPaid (finance), listing.
- `/kitchen`: kitchens + menu (ops/kitchen), order route (ops), confirm/prep/ready/pickup transitions + view (kitchen roles).
- `/pharmacy`: pharmacies + Rx catalog (ops/staff), prescription submit (buyer) + review (pharmacist), Rx-gated orders (buyer, 422 `RX_GATE_BLOCKED`) + dispensing transitions.
- Role guards via `actor`/`allowRoles` seams from the expressAuth payload; all three mount after the auth stack.
- Tests: 518 unchanged (routes covered by typecheck + node --check).

## 2026-08-02 — BFF Pattern for API Gateway (ADR-024)

- `@faltu/utils/bff`: web auth via HttpOnly session cookies — `setSessionCookie`/`clearSessionCookie`/`readSessionToken` (SameSite Strict default, Secure flag, Max-Age).
- Double-submit CSRF: `issueCsrf` readable cookie echoed in `X-CSRF-Token` header on POST/PUT/PATCH/DELETE (403 mismatch).
- `bffAuth` middleware: session cookie JWT → `req.user` (anonymous fallback; `requireAuth` mode).
- Hand-rolled RFC 6265 cookie parse/serialize — zero new deps.
- Tests: 508 → 518.

## 2026-08-02 — Security Center complete (Phase 3.5)

- `GET /auth/history` — login history from risk-engine auth events (last 20).
- buyer-web security card now shows: active sessions (revoke), passkeys (remove), login history timeline.
- Covers the Security Center surface: passkey list ✓, active sessions ✓, login history ✓ (trusted devices + recovery codes + emergency lock deferred — no device attestation infra).

## 2026-08-02 — LLM-Enhanced Substitution V2 (deterministic fallback)

- `dietaryRerank` in order module: dietary fit (veg-preference buyer −0.3 non-veg, veg original −0.15), price comfort band (+0.05 within ±25%), >1.3× original −0.1.
- `vegFit` keyword classifier (veg/nonveg/unknown).
- Plugs into the `rerankCandidates` seam as the deterministic default — Qwen3-8B/GPT-4o-mini adapter replaces it later with no seam change; cohort acceptance still blended via `rankCandidates`.
- Tests: 504 → 508.

## 2026-08-02 — Pharmacy Delivery Module (Phase 4)

- New `@faltu/modules/pharmacy`: pharmacy accounts, Rx catalog (schedule H/S/OTC), prescription lifecycle.
- Rx gate: H/S items require an APPROVED + unexpired prescription covering the item; blocks with item-level missing/expired/rejected lists (`RX_GATE_BLOCKED`).
- Prescription review flow (PENDING → APPROVED/REJECTED) with upload ref seam.
- Order lifecycle CREATED → DISPENSING → READY → PICKED_UP / REJECTED with hop guards.
- Tests: 498 → 504.

## 2026-08-02 — Micro-Kitchen (restaurant aggregation, Phase 4)

- New `@faltu/modules/kitchen`: kitchen partners (hours, prep SLA, commission), menus with availability toggles, routed kitchen orders.
- `routeOrder`: closed/paused/unavailable guards; commission % on order total (paisa-exact).
- Lifecycle ROUTED → CONFIRMED (sets SLA dueAt) → PREPARING → READY (fires `onReady` → rider dispatch seam) → PICKED_UP; illegal hops throw.
- `isLate` SLA breach check (ops alerting seam).
- Tests: 492 → 498.

## 2026-08-02 — B2B Supply Chain core (Supplier App, Phase 3 §3.3.3)

- New `@faltu/modules/supplier`: supplier accounts (payout cycle, commission %, per-order deduction), supply-order lifecycle, settlement engine.
- Bulk pricing: MOQ tiers applied per line (`base`/`moq10`/`moq50`…), tier label on order.
- Lifecycle guards: CREATED → ACCEPTED/REJECTED → FULFILLED (illegal hops throw).
- Settlements: Monday-aligned weekly/fortnightly windows; statement = fulfilled orders in window with gross/commission/deduction/net per line; `markPaid` idempotent. Paisa-exact (commission = round(gross·pct/100), net floored at 0).
- Route-optimized delivery + QC queue sharing deferred (rides dispatch infra, Phase 4); supplier-web/mobile shells consume this module next.
- Tests: 484 → 492.

## 2026-08-02 — Auth stack wired into monolith

- `POST /auth/passkey/register|login/options|verify` mounted: login verify → RiskEngine evaluate (block-kill/block-flag rejects with `RISK_BLOCKED` 403) → SessionManager.create (device-bound, 24h absolute / 30min idle) → `signToken` JWT.
- `GET /auth/sessions` (enumerate own sessions) + `DELETE /auth/sessions/:id` (revoke) — Security Center lite surface.
- `@faltu/modules/passkey`, `@faltu/modules/risk-engine`, `@faltu/session-manager` now emit dist (composite tsconfigs) and are monolith workspace deps; browser ceremony client + full account registration deferred (no user store yet).
- Tests: 484 unchanged (monolith covered by typecheck + node --check).

## 2026-08-02 — Retail Media / Ad Platform lite (Phase 3)

- New `@faltu/modules/ads`: sponsored search + brand campaigns, KV-backed.
- `boostSponsored`: sponsored products ranked above organic by CPC bid (cap 3/page), organic dedupe, `sponsored` flag for buyer UI — boost stage plugs between RRF fusion and final ranking in catalog search.
- `matchCampaigns`: category + keyword targeting; paused/exhausted/spent-out campaigns excluded.
- Billing: `recordClick` (CPC ₹2–₹22 band) and `recordImpressions` (CPM ₹120–₹850, charged per full 1000); budget exhaustion freezes campaign; top-up revives.
- Cart injection + brand shelves deferred (scale gate: 100K+ orders/month).
- Tests: 473 → 484.

## 2026-08-02 — Private Labels Launch (Phase 3 CRITICAL)

- New `@faltu/modules/private-label`: margin math + assortment planning for house brand.
- `recommendListPrice`: paisa-exact list price for a target margin (default 35%); `marginOn` round-trip verified.
- `planPrivateLabelAssortment`: top-selling products in launch categories (staples, home-cleaning, dairy), cost factor 0.7 default, margin lift over current list price, target count.
- `privateLabelMix`: share of assortment vs 25% Instamart benchmark.
- KV overlay for brand/cost metadata (`werone:pl:meta:{productId}`) — no schema migration; contract manufacturing network deferred (data/ops).
- Tests: 465 → 473.

## 2026-08-02 — BNPL / Pay Later at checkout (Phase 4)

- New `@faltu/modules/bnpl`: deterministic credit engine — eligibility (30+ day account age, <2 delinquent installments), credit line (₹5,000 base + ₹500/account-year, cap ₹20,000), 3x/6x installment schedules (paisa-exact, remainder to last).
- Lifecycle: `approve` (pre-checkout, checks limit headroom) → `lockCredit` + `saveSchedule` (post-checkout) → `payInstallment` (reduces outstanding; double-pay rejected) → `recordMissedInstallment` (delinquency gates future approval).
- Checkout seam: payment `provider: 'bnpl'`; monolith wires approve→checkout→lock.
- Tests: 456 → 465.

## 2026-08-02 — Semantic Search RRF Fusion (Phase 2.5)

- New `@faltu/modules/search-rrf`: pure-TS Reciprocal Rank Fusion over BM25 lexical + vector ANN semantic rankings.
- RRF(k=60) per SEARCH_ARCHITECTURE: doc score = Σ engine_weight · 1/(k + rank); docs in both engines rank first.
- Query-type weights: navigational 70% lexical / 30% semantic; exploratory 40% / 60% — configurable per experiment.
- `classifyQueryType` deterministic heuristic (brand/short → navigational, natural-language → exploratory); `hybridSearch` orchestration with injected retrievers — Typesense + HNSW wiring lands in catalog when embedding infra is up.
- Tests: 447 → 456.

## 2026-08-02 — Authorization: ABAC + ReBAC lite (ADR-026, Phase 3.5)

- New `@faltu/modules/policy`: pure-TS `PolicyEngine` — no OPA/Cedar/OpenFGA dependency; `Pdp` seam for later engine swap.
- Static role×resource matrix with first-match-wins; explicit deny rules override allow.
- ABAC conditions: eq/neq/in/lt/lte/gt/gte on user/resource attrs + `same-store` + `same-org` helpers.
- ReBAC: `requireOwnership` rules — direct resource owner OR org-ancestor chain (hierarchy traversal).
- Tests: 436 → 447.

## 2026-08-02 — Passkey-First Authentication (ADR-023, Phase 3.5)

- New `@faltu/modules/passkey`: WebAuthn ceremonies over `@simplewebauthn/server` — registration (attestation, `attestationType: none`) + login (assertion, `userVerification: preferred`).
- One-shot challenges in KV (5min TTL, delete-on-verify) — replay of a verify call fails with `CHALLENGE_MISSING`.
- Credential store: id, publicKey, counter, transports per user; counter bumped on every login (replay protection); `excludeCredentials`/`allowCredentials` scoped to registered passkeys.
- Routes: `POST /auth/passkey/register|login/options|verify`; `issueToken` seam for monolith to compose JWT + SessionManager + RiskEngine.
- Tests: 430 → 436.

## 2026-08-02 — SCIM 2.0 Enterprise Provisioning (ADR-028, Phase 3.5)

- New `@faltu/modules/scim`: RFC 7643/7644 `/Users` `/Groups` `/Schemas`, inbound IdP provisioning (Okta/Entra/Google).
- User lifecycle: create (duplicate userName/externalId → 409), get, list with `eq` filters, PATCH replace (active deactivate fires `onDeactivate`), DELETE.
- Group lifecycle: create, list, PATCH member add/remove (`members[value eq "…"]`), DELETE; membership reflected on user `groups`.
- Deprovisioning: `onDeactivate` (suspend + revoke sessions within 5 min), `onDeleted` hooks; `onProvisioned` maps external → internal userId for audit.
- State in string KV (Redis in prod) — no Prisma migration; bearer auth via `SCIM_TOKEN`.
- Tests: 423 → 430.

## 2026-08-02 — Adaptive Risk Engine (Phase 3.5)

- New `@faltu/modules/risk-engine`: deterministic weighted scoring on every login/high-value action.
- Signals: new device +25, impossible travel +45, geo velocity +25, auth burst +5/attempt (cap 20); third-party IP reputation feed seam (AbuseIPDB/VirusTotal adapter).
- Response tiers (per ECOSYSTEM_FUTURE_PROOF): ≤30 allow, ≤60 step-up (OTP/biometric), ≤85 block+flag admin review, >85 block + invalidate all sessions (feeds SessionManager termination).
- `RiskEngine.evaluate` records auth history (Redis list in prod, memory in tests) — labelled data for Phase 5 fraud ML.
- Tests: 415 → 423.

## 2026-08-02 — DPoP Sender-Constrained Tokens (RFC 9449, Phase 3.5)

- `@faltu/utils/dpop`: proof creation + verification — ES256, jwk-in-header, typ=DPoP enforced.
- Request binding: htm/htu exact match; iat within ±5min tolerance.
- Token binding: `ath` (sha-256 of access token) checked when bound; `cnf.jkt` via RFC 7638 thumbprint.
- Replay guard (`seenJti`) + challenge nonce validator seams — monolith wires Redis SETNX / nonce store.
- Tests: 408 → 415.

## 2026-08-02 — Session Manager Service (ADR-027, Phase 3.5)

- New `@faltu/session-manager` package: pure TS session lifecycle over a string KV (Redis in prod, memory in tests).
- 24h absolute lifetime (never extended by refresh), 30min idle sliding window — two-timer pattern (Redis TTL = idle window, absolute check on record).
- Device binding: one session per device type+device (mobile + web coexist); old session auto-revoked on re-login.
- Token family revocation (`terminateFamily`), per-user enumeration (`listActive`/`listDevices`), scoped force-kill (`terminateAll` with excludeSessionId).
- Indexes as JSON-array keys (ponytail: Redis SET if counts grow 4+ digits).
- Tests: 399 → 408.

## 2026-08-02 — Geospatial Indexing (geohash buckets)

- `packages/modules/dispatch/src/geohash.ts`: pure-TS base32 geohash encode/decode + fixed-precision radius cells (25km radius @ p4 → ≤9 bucket lookups).
- `geo-index.ts`: `geoIndexUpsert` (moves cells on drift, 24h TTL), `findNearbyRiders` (bucket scan + exact haversine filter, nearest-first).
- `autoDispatch` hot path: geo-candidate ranking via index when `geoIndexKv` injected; per-rider KV fallback for pool members the index missed (no GPS / beyond 25km) — behavior identical to old path, just fewer reads.
- `updateRiderLocation` upserts index (best-effort, index failure never fails the ping).
- Monolith: Redis HASH `werone:geo:{cell}` + tracker `werone:geo:idx:{riderId}`, `expire` refresh per bucket.
- Tests: 395 → 399.

## 2026-08-02 — Substitution V2 (acceptance learning)

- `packages/modules/order/src/acceptance.ts`: `rankCandidates` (price proximity 70% + cohort acceptance 30%), `memPairStatsKv` (test/memory KV).
- `suggestSubstituteCandidates`: GET `/orders/:id/substitute-candidates?productId=` (picker role; PICKING only), bumps `offered`; optional `rerankCandidates` LLM seam.
- `pairStatsKv` dep on `OrderServiceDeps`; `substituteOrderItem` bumps `accepted` on successful swap.
- Monolith: Redis hash `werone:subst:{fromProductId}` → `{toProductId: {offered, accepted}}`, 90-day cohort window.
- picker-web swap select: ✓ suggested badge + `% accepted` on ranked candidates.
- Tests: 391 → 395.

# Ecosystem Changelog

**Last Updated:** 2026-07-25
**Status: Partial**

> Unified history of breaking changes and major feature releases.
> Prefer linked live contracts when describing runtime behavior.

## [Unreleased]

### Ops fixes + dispatch metric — 2026-08-02

- Fix: manager console 30s poll moved out of render() — setStatus re-runs render, leaked one timer per update.
- Fix: render() rebinds click listeners — `on()` helper dedupes per node+type; repeated renders (polls, ws events, actions) no longer stack duplicate handlers across all 9 consoles.
- `dispatch_assigns_total` counter (auto + manual assignments).

### Roadmap: Category Expansion Platform primitives — 2026-08-02

- New `@faltu/modules/partners`: HMAC webhook verify, tiered rate limits, Accept-Version negotiation, 3σ anomaly detection. 4 tests (391 total).

### Roadmap: Chaos dispatch surge — 2026-08-02

- `scripts/chaos-dispatch.mjs`: N-concurrent auto-assign + order-create surge, asserts zero 5xx.

### Roadmap 2.5: AI Gateway core — 2026-08-02

- New package `@faltu/ai-gateway`: `AiGateway` (interface + provider routing + semantic cache + budgets), `MockProvider`/`OllamaProvider` adapters. 4 unit tests (387 total).

### Roadmap: MCP Consumer Gateway — 2026-08-02

- New package `@faltu/mcp-gateway`: stdio JSON-RPC server (initialize / tools/list / tools/call), read-only tools proxying monolith: `search_products`, `get_product`, `get_order_status`.
- `MCP_MONOLITH_URL` + `MCP_TOKEN` env; injectable http for tests. 4 unit tests (383 total).

### Roadmap 2.5: AI Reorder — 2026-08-02

- `POST /cart/reorder-ai`: best candidate among last 5 orders (status weight × recency × items), fills cart, reports source.
- Deterministic fallback `pickBestReorderCandidate` + injectable LLM seam `pickReorderCandidate` dep.
- `reorderBest` service, route, monolith wiring (`listRecentOrdersForReorder`), api-client method.
- buyer-web + buyer-mobile "AI Reorder" buttons. 5 new unit tests (379 total).

### Mobile refund status — 2026-08-02

- buyer-mobile: cancel status reports refund amount when refunded.

### Mobile store ratings — 2026-08-02

- buyer-mobile: store rating (avg★ count) on store switcher buttons.

### Mobile product images — 2026-08-02

- buyer-mobile: product thumbnails on catalog cards (web parity; Image typed in shims).

### Admin note display — 2026-08-02

- admin-web: delivery note on lookup card (parity with support).

### Partner delivery note — 2026-08-02

- partner-web: delivery note snippet on order rows.

### Ops cancel reasons — 2026-08-02

- admin/support-web: cancel prompts for reason, annotated on CANCELLED event (audit trail; matches buyer/web cancel).

### Mobile notify→track — 2026-08-02

- buyer-mobile: Track button on notifications carrying orderId (opens timeline).

### Rider items column — 2026-08-02

- rider-web: item lines (qty + product, ⇄ for substituted) on active orders — rider must verify package at pickup.

### Admin welfare quarter view — 2026-08-02

- admin-web: quarter selector (last 4 quarters) for welfare summary; Mark filed applies to viewed quarter.

### Mobile note display — 2026-08-02

- buyer-mobile: delivery note shown on order cards.

### Mobile cart qty — 2026-08-02

- buyer-mobile: +/- quantity on cart lines (web parity; − at 0 removes; cap 99).

### Mobile rating — 2026-08-02

- buyer-mobile: Rate button on delivered/returned orders, star picker via Alert (web parity).

### Mobile favorites — 2026-08-02

- buyer-mobile: save/unsave hearts on product cards + status counts (web parity).

### Support delivery note — 2026-08-02

- support-web: delivery note shown on order lookup card.

### Mobile store switcher — 2026-08-02

- buyer-mobile: store selector row (web parity); switching reloads catalog.

### Mobile city-switch reload — 2026-08-02

- buyer-mobile: switching city reloads catalog for the new store (web parity; stale products before).

### Mobile promo + tip — 2026-08-02

- buyer-mobile: promo-code and tip inputs on cart checkout (web parity; tip ₹→paisa, clamp ₹500).

### Mobile delivery note — 2026-08-02

- buyer-mobile: delivery-note input on cart (passed to checkoutCart; web parity).

### Rider delivery note — 2026-08-02

- rider-web: delivery-note column on active orders (rider needs note at door).

### Partner substituted badge — 2026-08-02

- partner-web: substituted count on order rows (parity with admin/support/buyer).

### Returns observability — 2026-08-02

- `returns_stuck_total` scrape-time gauge (PENDING >2h) + `ReturnsBacklog` alert.

### Return-window UX parity — 2026-08-02

- buyer-web: Return button hidden once window expired (matches mobile; backend still enforces).

### Mobile pull-to-refresh — 2026-08-02

- buyer-mobile: RefreshControl on catalog/orders/cart/inbox lists (reuses load()).

### Partner buyer filter — 2026-08-02

- Partner console: buyer-id filter on store orders (parity with admin/support; empty = all).

### CS/ops search parity — 2026-08-02

- Support console: buyer-ID filter on recent orders (empty = all).
- Admin console: buyer filter combinable with status filter.
- Buyer mobile: explicit Refresh button (full reload: inbox/cart/orders/catalog).

### Returns observability + rider transparency — 2026-08-02

- `returns_created_total` counter (return request creation) + `HighReturnRate` alert (returns vs delivered >20%/1h).
- Rider console: per-ride welfare accrual rows (order, fee, state — latest 8) under the quarter table.

### Security hardening — 2026-08-02

- Return evidence URLs and welfare filing `receiptUrl` restricted to http(s) — `javascript:`/`data:`/`file:` schemes rejected (zod refine); 4 tests.

### Console parity + cancel annotations — 2026-08-02

- Manager console: order line items column, low-stock badge (<=5), 30s auto-refresh — partner parity.
- Admin console: 'stuck' badge on non-terminal orders >45min (same window as `orders_stuck_total` gauge).
- Picker console: swap candidate options show stock qty + LOW marker (<=5).
- Support console: order lookup gains advance-to-delivered (NEXT map like admin) + live return window; rider welfare lookup panel.
- Buyer mobile: Return hidden when window expired; inbox shows unread count.
- `Order.returnWindowMsRemaining`/`returnExpiresAt` now typed in api-client (were untyped since return-window launch).
- Cancel reason annotated on CANCELLED timeline event (`OrderEvent.note`, via `transitionOrder` opts.note); e2e asserts note.

### Circuit breaker (Catalog → Typesense) — 2026-08-02

- Search-path circuit breaker: 10 consecutive failures → open 15s → single half-open trial (per ARCHITECTURE 18.3 Search→Catalog row). Fast-fails while open; search falls back to Postgres as before. `getBreakerState()`/`resetBreakerForTests()` exported; 2 unit tests.

### Console UX batch 2 — 2026-08-02

- 30s auto-refresh polls in partner/picker/admin/support/rider consoles (buyer keeps WebSocket push).
- Order lookup cards in admin (advance-to-delivered) and support (line items) consoles.
- Support console: rider welfare lookup panel (`GET /compliance/accruals?riderId=`).
- Buyer mobile: Return (reason-code picker), Cancel, order timeline (Track) actions — web parity.

### Rider welfare transparency + returns evidence — 2026-08-01

- `GET /compliance/welfare/me` — any JWT sees own accruals (totals + per-quarter); rider-web "Welfare fund" card.
- Buyer return flow posts `/returns` with optional evidence photo URL; support/partner/admin consoles render evidence thumbnails.
- Live return window on order reads (`returnWindowMsRemaining`/`returnExpiresAt`, DELIVERED only) + buyer web/mobile countdown.
- Observability: `orders_total`, `orders_substituted_total` counters + `HighSubstitutionRate` alert; `orders_stuck_total` gauge + `StuckOrders` alert; `OrderEvent.note` timeline annotations for substitutions.
- UI: partner/picker order line items, nearest-price substitute candidate first, low-stock + scarcity badges.

### Stage 530 lite — promos excludeCode freeze note — 2026-07-30

- Complements Stage 501 `excludeCode=`.
- [`docs/STAGE530_CHECKLIST.md`](./STAGE530_CHECKLIST.md).

### Stage 529 lite — notif excludeTitle freeze note — 2026-07-30

- Complements Stage 496 `excludeTitle=`.
- [`docs/STAGE529_CHECKLIST.md`](./STAGE529_CHECKLIST.md).

### Stage 528 lite — inventory exactConsumed freeze note — 2026-07-30

- Complements Stage 485 `exactConsumed=`.
- [`docs/STAGE528_CHECKLIST.md`](./STAGE528_CHECKLIST.md).

### Stage 527 lite — cities slug exact — 2026-07-30

- `GET /config/cities?slug=`.
- [`docs/STAGE527_CHECKLIST.md`](./STAGE527_CHECKLIST.md).

### Stage 526 lite — my-assignments buyerIdSuffix — 2026-07-30

- `GET /dispatch/my-assignments?buyerIdSuffix=`.
- [`docs/STAGE526_CHECKLIST.md`](./STAGE526_CHECKLIST.md).

### Stage 525 lite — my-assignments buyerIdPrefix — 2026-07-30

- `GET /dispatch/my-assignments?buyerIdPrefix=`.
- [`docs/STAGE525_CHECKLIST.md`](./STAGE525_CHECKLIST.md).

### Stage 524 lite — my-assignments buyerIdContains — 2026-07-30

- `GET /dispatch/my-assignments?buyerIdContains=`.
- [`docs/STAGE524_CHECKLIST.md`](./STAGE524_CHECKLIST.md).

### Stage 523 lite — my-assignments excludeBuyerId — 2026-07-30

- `GET /dispatch/my-assignments?excludeBuyerId=`.
- [`docs/STAGE523_CHECKLIST.md`](./STAGE523_CHECKLIST.md).

### Stage 522 lite — queue excludeStoreId — 2026-07-30

- `GET /dispatch/queue?excludeStoreId=`.
- [`docs/STAGE522_CHECKLIST.md`](./STAGE522_CHECKLIST.md).

### Stage 521 lite — catalog excludeDescription exact — 2026-07-30

- `GET /stores/{id}/products?excludeDescription=`.
- [`docs/STAGE521_CHECKLIST.md`](./STAGE521_CHECKLIST.md).

### Stage 520 lite — cities exactDeliveryFeePaisa — 2026-07-30

- `GET /config/cities?exactDeliveryFeePaisa=`.
- [`docs/STAGE520_CHECKLIST.md`](./STAGE520_CHECKLIST.md).

### Stage 519 lite — cities exactRadiusKm — 2026-07-30

- `GET /config/cities?exactRadiusKm=`.
- [`docs/STAGE519_CHECKLIST.md`](./STAGE519_CHECKLIST.md).

### Stage 518 lite — cities exactSlaMinutes — 2026-07-30

- `GET /config/cities?exactSlaMinutes=`.
- [`docs/STAGE518_CHECKLIST.md`](./STAGE518_CHECKLIST.md).

### Stage 517 lite — stores excludeLocation exact — 2026-07-30

- `GET /stores?excludeLocation=`.
- [`docs/STAGE517_CHECKLIST.md`](./STAGE517_CHECKLIST.md).

### Stage 516 lite — flags excludeDescription exact — 2026-07-30

- `GET /config/flags?excludeDescription=`.
- [`docs/STAGE516_CHECKLIST.md`](./STAGE516_CHECKLIST.md).

### Stage 515 lite — payments excludeOrderId — 2026-07-30

- `GET /payments?excludeOrderId=`.
- [`docs/STAGE515_CHECKLIST.md`](./STAGE515_CHECKLIST.md).

### Stage 514 lite — orders excludeStoreIdSuffix — 2026-07-30

- `GET /orders?excludeStoreIdSuffix=`.
- [`docs/STAGE514_CHECKLIST.md`](./STAGE514_CHECKLIST.md).

### Stage 513 lite — orders excludeStoreIdPrefix — 2026-07-30

- `GET /orders?excludeStoreIdPrefix=`.
- [`docs/STAGE513_CHECKLIST.md`](./STAGE513_CHECKLIST.md).

### Stage 512 lite — orders excludeBuyerId — 2026-07-30

- `GET /orders?excludeBuyerId=`.
- [`docs/STAGE512_CHECKLIST.md`](./STAGE512_CHECKLIST.md).

### Stage 511 lite — orders excludeStoreId — 2026-07-30

- `GET /orders?excludeStoreId=`.
- [`docs/STAGE511_CHECKLIST.md`](./STAGE511_CHECKLIST.md).


### Stage 510 lite — catalog excludeName (product) freeze note — 2026-07-29

- Complements Stage 499 product `excludeName=`.
- [`docs/STAGE510_CHECKLIST.md`](./STAGE510_CHECKLIST.md).

### Stage 509 lite — pins excludeLabel freeze note — 2026-07-29

- Complements Stage 500 `excludeLabel=`.
- [`docs/STAGE509_CHECKLIST.md`](./STAGE509_CHECKLIST.md).

### Stage 508 lite — notif excludeTitle freeze note — 2026-07-29

- Complements Stage 496.
- [`docs/STAGE508_CHECKLIST.md`](./STAGE508_CHECKLIST.md).

### Stage 507 lite — cities freeDelivery exact freeze note — 2026-07-29

- Complements Stage 505.
- [`docs/STAGE507_CHECKLIST.md`](./STAGE507_CHECKLIST.md).

### Stage 506 lite — stores location exact — 2026-07-29

- `GET /stores?location=`.
- [`docs/STAGE506_CHECKLIST.md`](./STAGE506_CHECKLIST.md).

### Stage 505 lite — cities exactFreeDeliveryAbovePaisa — 2026-07-29

- `GET /config/cities?exactFreeDeliveryAbovePaisa=`.
- [`docs/STAGE505_CHECKLIST.md`](./STAGE505_CHECKLIST.md).

### Stage 504 lite — payments excludeGatewayTxId — 2026-07-29

- `GET /payments?excludeGatewayTxId=`.
- [`docs/STAGE504_CHECKLIST.md`](./STAGE504_CHECKLIST.md).

### Stage 503 lite — queue excludeBuyerId — 2026-07-29

- `GET /dispatch/queue?excludeBuyerId=`.
- [`docs/STAGE503_CHECKLIST.md`](./STAGE503_CHECKLIST.md).

### Stage 502 lite — my-assignments excludeStoreId — 2026-07-29

- `GET /dispatch/my-assignments?excludeStoreId=`.
- [`docs/STAGE502_CHECKLIST.md`](./STAGE502_CHECKLIST.md).

### Stage 501 lite — promos excludeCode — 2026-07-29

- `GET /config/promos?excludeCode=`.
- [`docs/STAGE501_CHECKLIST.md`](./STAGE501_CHECKLIST.md).

### Stage 500 lite — pins excludeLabel — 2026-07-29

- `GET /cart/pins?excludeLabel=`.
- [`docs/STAGE500_CHECKLIST.md`](./STAGE500_CHECKLIST.md).

### Stage 499 lite — catalog excludeName exact — 2026-07-29

- `GET /stores/{id}/products?excludeName=`.
- [`docs/STAGE499_CHECKLIST.md`](./STAGE499_CHECKLIST.md).

### Stage 498 lite — payments gatewayTxId exact — 2026-07-29

- `GET /payments?gatewayTxId=`.
- [`docs/STAGE498_CHECKLIST.md`](./STAGE498_CHECKLIST.md).

### Stage 497 lite — notifications excludeBody — 2026-07-29

- `GET /notifications?excludeBody=`.
- [`docs/STAGE497_CHECKLIST.md`](./STAGE497_CHECKLIST.md).

### Stage 496 lite — notifications excludeTitle — 2026-07-29

- `GET /notifications?excludeTitle=`.
- [`docs/STAGE496_CHECKLIST.md`](./STAGE496_CHECKLIST.md).

### Stage 495 lite — cities excludeName — 2026-07-29

- `GET /config/cities?excludeName=`.
- [`docs/STAGE495_CHECKLIST.md`](./STAGE495_CHECKLIST.md).

### Stage 494 lite — loads excludeRiderId — 2026-07-29

- `GET /dispatch/loads?excludeRiderId=`.
- [`docs/STAGE494_CHECKLIST.md`](./STAGE494_CHECKLIST.md).

### Stage 493 lite — my-assignments excludeStatusSuffix — 2026-07-29

- `GET /dispatch/my-assignments?excludeStatusSuffix=`.
- [`docs/STAGE493_CHECKLIST.md`](./STAGE493_CHECKLIST.md).

### Stage 492 lite — catalog product name exact — 2026-07-29

- `GET /stores/{id}/products?name=`.
- [`docs/STAGE492_CHECKLIST.md`](./STAGE492_CHECKLIST.md).

### Stage 491 lite — promos code exact — 2026-07-29

- `GET /config/promos?code=`.
- [`docs/STAGE491_CHECKLIST.md`](./STAGE491_CHECKLIST.md).


### Stage 490 lite — catalog productId exact — 2026-07-29

- `GET /stores/{id}/products?productId=`.
- [`docs/STAGE490_CHECKLIST.md`](./STAGE490_CHECKLIST.md).

### Stage 489 lite — cities name exact — 2026-07-29

- `GET /config/cities?name=`.
- [`docs/STAGE489_CHECKLIST.md`](./STAGE489_CHECKLIST.md).

### Stage 488 lite — payments excludeStatusSuffix — 2026-07-29

- `GET /payments?excludeStatusSuffix=`.
- [`docs/STAGE488_CHECKLIST.md`](./STAGE488_CHECKLIST.md).

### Stage 487 lite — notifications body exact — 2026-07-29

- `GET /notifications?body=`.
- [`docs/STAGE487_CHECKLIST.md`](./STAGE487_CHECKLIST.md).

### Stage 486 lite — notifications title exact — 2026-07-29

- `GET /notifications?title=`.
- [`docs/STAGE486_CHECKLIST.md`](./STAGE486_CHECKLIST.md).

### Stage 485 lite — inventory exactConsumed — 2026-07-29

- `GET /inventory/{storeId}?exactConsumed=`.
- [`docs/STAGE485_CHECKLIST.md`](./STAGE485_CHECKLIST.md).

### Stage 484 lite — inventory exactAvailable — 2026-07-29

- `GET /inventory/{storeId}?exactAvailable=`.
- [`docs/STAGE484_CHECKLIST.md`](./STAGE484_CHECKLIST.md).

### Stage 483 lite — inventory exactReserved — 2026-07-29

- `GET /inventory/{storeId}?exactReserved=`.
- [`docs/STAGE483_CHECKLIST.md`](./STAGE483_CHECKLIST.md).

### Stage 482 lite — promos description exact — 2026-07-29

- `GET /config/promos?description=`.
- [`docs/STAGE482_CHECKLIST.md`](./STAGE482_CHECKLIST.md).

### Stage 481 lite — pins label exact — 2026-07-29

- `GET /cart/pins?label=`.
- [`docs/STAGE481_CHECKLIST.md`](./STAGE481_CHECKLIST.md).

### Stage 480 lite — my-assignments excludeStatusContains — 2026-07-29

- `GET /dispatch/my-assignments?excludeStatusContains=`.
- [`docs/STAGE480_CHECKLIST.md`](./STAGE480_CHECKLIST.md).

### Stage 479 lite — my-assignments statusContains — 2026-07-29

- `GET /dispatch/my-assignments?statusContains=`.
- [`docs/STAGE479_CHECKLIST.md`](./STAGE479_CHECKLIST.md).

### Stage 478 lite — inventory exactTotal — 2026-07-29

- `GET /inventory/{storeId}?exactTotal=`.
- [`docs/STAGE478_CHECKLIST.md`](./STAGE478_CHECKLIST.md).

### Stage 477 lite — cities freeDelivery sort — 2026-07-29

- `GET /config/cities?sort=freeDelivery_asc|freeDelivery_desc`.
- [`docs/STAGE477_CHECKLIST.md`](./STAGE477_CHECKLIST.md).

### Stage 476 lite — notifications excludeStatusContains — 2026-07-29

- `GET /notifications?excludeStatusContains=`.
- [`docs/STAGE476_CHECKLIST.md`](./STAGE476_CHECKLIST.md).

### Stage 475 lite — catalog excludeDescriptionSuffix — 2026-07-29

- `GET /stores/{id}/products?excludeDescriptionSuffix=`.
- [`docs/STAGE475_CHECKLIST.md`](./STAGE475_CHECKLIST.md).

### Stage 474 lite — catalog excludeDescriptionPrefix — 2026-07-29

- `GET /stores/{id}/products?excludeDescriptionPrefix=`.
- [`docs/STAGE474_CHECKLIST.md`](./STAGE474_CHECKLIST.md).

### Stage 473 lite — favorites excludeProductIdSuffix — 2026-07-29

- `GET /favorites?excludeProductIdSuffix=`.
- [`docs/STAGE473_CHECKLIST.md`](./STAGE473_CHECKLIST.md).

### Stage 472 lite — favorites excludeProductIdPrefix — 2026-07-29

- `GET /favorites?excludeProductIdPrefix=`.
- [`docs/STAGE472_CHECKLIST.md`](./STAGE472_CHECKLIST.md).

### Stage 471 lite — payments excludeStatusContains — 2026-07-29

- `GET /payments?excludeStatusContains=`.
- [`docs/STAGE471_CHECKLIST.md`](./STAGE471_CHECKLIST.md).


### Stage 470 lite — inventory total sort — 2026-07-29

- `GET /inventory/{storeId}?sort=total_asc|total_desc`.
- [`docs/STAGE470_CHECKLIST.md`](./STAGE470_CHECKLIST.md).

### Stage 469 lite — loads exactDistanceKm — 2026-07-29

- `GET /dispatch/loads?exactDistanceKm=`.
- [`docs/STAGE469_CHECKLIST.md`](./STAGE469_CHECKLIST.md).

### Stage 468 lite — cities currencySuffix — 2026-07-29

- `GET /config/cities?currencySuffix=`.
- [`docs/STAGE468_CHECKLIST.md`](./STAGE468_CHECKLIST.md).

### Stage 467 lite — cities currencyPrefix — 2026-07-29

- `GET /config/cities?currencyPrefix=`.
- [`docs/STAGE467_CHECKLIST.md`](./STAGE467_CHECKLIST.md).

### Stage 466 lite — cities timezoneSuffix — 2026-07-29

- `GET /config/cities?timezoneSuffix=`.
- [`docs/STAGE466_CHECKLIST.md`](./STAGE466_CHECKLIST.md).

### Stage 465 lite — cities timezonePrefix — 2026-07-29

- `GET /config/cities?timezonePrefix=`.
- [`docs/STAGE465_CHECKLIST.md`](./STAGE465_CHECKLIST.md).

### Stage 464 lite — catalog description exact — 2026-07-29

- `GET /stores/{id}/products?description=`.
- [`docs/STAGE464_CHECKLIST.md`](./STAGE464_CHECKLIST.md).

### Stage 463 lite — catalog excludeDescriptionContains — 2026-07-29

- `GET /stores/{id}/products?excludeDescriptionContains=`.
- [`docs/STAGE463_CHECKLIST.md`](./STAGE463_CHECKLIST.md).

### Stage 462 lite — payments statusContains — 2026-07-29

- `GET /payments?statusContains=`.
- [`docs/STAGE462_CHECKLIST.md`](./STAGE462_CHECKLIST.md).

### Stage 461 lite — orders excludeBuyerIdContains — 2026-07-29

- `GET /orders?excludeBuyerIdContains=`.
- [`docs/STAGE461_CHECKLIST.md`](./STAGE461_CHECKLIST.md).

### Stage 460 lite — notifications title/body sort — 2026-07-29

- `GET /notifications?sort=title_asc|title_desc|body_asc|body_desc`.
- [`docs/STAGE460_CHECKLIST.md`](./STAGE460_CHECKLIST.md).

### Stage 459 lite — locations excludeRiderIdPrefix — 2026-07-29

- `GET /dispatch/locations?excludeRiderIdPrefix=`.
- [`docs/STAGE459_CHECKLIST.md`](./STAGE459_CHECKLIST.md).

### Stage 458 lite — loads exactActive — 2026-07-29

- `GET /dispatch/loads?exactActive=`.
- [`docs/STAGE458_CHECKLIST.md`](./STAGE458_CHECKLIST.md).

### Stage 457 lite — queue statusContains — 2026-07-29

- `GET /dispatch/queue?statusContains=`.
- [`docs/STAGE457_CHECKLIST.md`](./STAGE457_CHECKLIST.md).

### Stage 456 lite — cities slug/currency/timezone sorts — 2026-07-29

- `GET /config/cities?sort=slug_*|currency_*|timezone_*`.
- [`docs/STAGE456_CHECKLIST.md`](./STAGE456_CHECKLIST.md).

### Stage 455 lite — flags exact description — 2026-07-29

- `GET /config/flags?description=`.
- [`docs/STAGE455_CHECKLIST.md`](./STAGE455_CHECKLIST.md).

### Stage 454 lite — favorites addedAt sort — 2026-07-29

- `GET /favorites?sort=addedAt_asc|addedAt_desc`.
- [`docs/STAGE454_CHECKLIST.md`](./STAGE454_CHECKLIST.md).

### Stage 453 lite — inventory notInStock — 2026-07-29

- `GET /inventory/{storeId}?notInStock=true`.
- [`docs/STAGE453_CHECKLIST.md`](./STAGE453_CHECKLIST.md).

### Stage 452 lite — payments userId/orderId/gatewayTxId sorts — 2026-07-29

- `GET /payments?sort=userId_*|orderId_*|gatewayTxId_*`.
- [`docs/STAGE452_CHECKLIST.md`](./STAGE452_CHECKLIST.md).

### Stage 451 lite — orders excludeStoreIdContains — 2026-07-29

- `GET /orders?excludeStoreIdContains=`.
- [`docs/STAGE451_CHECKLIST.md`](./STAGE451_CHECKLIST.md).


### Stage 450 lite — orders statusContains — 2026-07-29

- `GET /orders?statusContains=`.
- [`docs/STAGE450_CHECKLIST.md`](./STAGE450_CHECKLIST.md).

### Stage 449 lite — stores excludeNameContains — 2026-07-29

- `GET /stores?excludeNameContains=`.
- [`docs/STAGE449_CHECKLIST.md`](./STAGE449_CHECKLIST.md).

### Stage 448 lite — catalog descriptionContains/excludeNameContains — 2026-07-29

- `?descriptionContains= / excludeNameContains=`.
- [`docs/STAGE448_CHECKLIST.md`](./STAGE448_CHECKLIST.md).

### Stage 447 lite — queue storeIdContains — 2026-07-29

- `GET /dispatch/queue?storeIdContains=`.
- [`docs/STAGE447_CHECKLIST.md`](./STAGE447_CHECKLIST.md).

### Stage 446 lite — my-assignments storeIdContains — 2026-07-29

- `GET /dispatch/my-assignments?storeIdContains=`.
- [`docs/STAGE446_CHECKLIST.md`](./STAGE446_CHECKLIST.md).

### Stage 445 lite — cities excludeCurrencySuffix/excludeTimezoneContains — 2026-07-29

- `GET /config/cities?excludeCurrencySuffix=`.
- [`docs/STAGE445_CHECKLIST.md`](./STAGE445_CHECKLIST.md).

### Stage 444 lite — promos descriptionContains — 2026-07-29

- `GET /config/promos?descriptionContains=`.
- [`docs/STAGE444_CHECKLIST.md`](./STAGE444_CHECKLIST.md).

### Stage 443 lite — pins excludeCitySlugContains — 2026-07-29

- `GET /cart/pins?excludeCitySlugContains=`.
- [`docs/STAGE443_CHECKLIST.md`](./STAGE443_CHECKLIST.md).

### Stage 442 lite — payments orderId/userId/gatewayTxId Contains — 2026-07-29

- `GET /payments?orderIdContains=`.
- [`docs/STAGE442_CHECKLIST.md`](./STAGE442_CHECKLIST.md).

### Stage 441 lite — orders buyerIdContains — 2026-07-29

- `GET /orders?buyerIdContains=`.
- [`docs/STAGE441_CHECKLIST.md`](./STAGE441_CHECKLIST.md).

### Stage 440 lite — notifications statusContains — 2026-07-29

- `GET /notifications?statusContains=`.
- [`docs/STAGE440_CHECKLIST.md`](./STAGE440_CHECKLIST.md).

### Stage 439 lite — locations withoutUpdatedAt — 2026-07-29

- `GET /dispatch/locations?withoutUpdatedAt=true`.
- [`docs/STAGE439_CHECKLIST.md`](./STAGE439_CHECKLIST.md).

### Stage 438 lite — loads zeroDistance — 2026-07-29

- `GET /dispatch/loads?zeroDistance=true`.
- [`docs/STAGE438_CHECKLIST.md`](./STAGE438_CHECKLIST.md).

### Stage 437 lite — queue buyerIdContains — 2026-07-29

- `GET /dispatch/queue?buyerIdContains=`.
- [`docs/STAGE437_CHECKLIST.md`](./STAGE437_CHECKLIST.md).

### Stage 436 lite — cities timezoneContains — 2026-07-29

- `GET /config/cities?timezoneContains=`.
- [`docs/STAGE436_CHECKLIST.md`](./STAGE436_CHECKLIST.md).

### Stage 435 lite — flags descriptionContains — 2026-07-29

- `GET /config/flags?descriptionContains=`.
- [`docs/STAGE435_CHECKLIST.md`](./STAGE435_CHECKLIST.md).

### Stage 434 lite — favorites storeIdContains — 2026-07-29

- `GET /favorites?storeIdContains=`.
- [`docs/STAGE434_CHECKLIST.md`](./STAGE434_CHECKLIST.md).

### Stage 433 lite — inventory productIdContains — 2026-07-29

- `GET /inventory/:storeId?productIdContains=`.
- [`docs/STAGE433_CHECKLIST.md`](./STAGE433_CHECKLIST.md).

### Stage 432 lite — payments providerContains — 2026-07-29

- `GET /payments?providerContains=`.
- [`docs/STAGE432_CHECKLIST.md`](./STAGE432_CHECKLIST.md).

### Stage 431 lite — orders storeIdContains — 2026-07-29

- `GET /orders?storeIdContains=`.
- [`docs/STAGE431_CHECKLIST.md`](./STAGE431_CHECKLIST.md).

### Stage 430 lite — cities currencyContains — 2026-07-29

- `GET /config/cities?currencyContains=`.
- [`docs/STAGE430_CHECKLIST.md`](./STAGE430_CHECKLIST.md).

### Stage 429 lite — stores nameContains/locationContains — 2026-07-29

- `GET /stores?nameContains= / locationContains=`.
- [`docs/STAGE429_CHECKLIST.md`](./STAGE429_CHECKLIST.md).

### Stage 428 lite — catalog nameContains/categoryContains — 2026-07-29

- `?nameContains= / categoryContains= on catalog`.
- [`docs/STAGE428_CHECKLIST.md`](./STAGE428_CHECKLIST.md).

### Stage 427 lite — queue excludeStatusContains — 2026-07-29

- `GET /dispatch/queue?excludeStatusContains=`.
- [`docs/STAGE427_CHECKLIST.md`](./STAGE427_CHECKLIST.md).

### Stage 426 lite — my-assignments storeId sort — 2026-07-29

- `GET /dispatch/my-assignments?sort=storeId_asc|storeId_desc`.
- [`docs/STAGE426_CHECKLIST.md`](./STAGE426_CHECKLIST.md).

### Stage 425 lite — cities nameContains — 2026-07-29

- `GET /config/cities?nameContains=`.
- [`docs/STAGE425_CHECKLIST.md`](./STAGE425_CHECKLIST.md).

### Stage 424 lite — promos codeContains/kindContains — 2026-07-29

- `GET /config/promos?codeContains= / kindContains=`.
- [`docs/STAGE424_CHECKLIST.md`](./STAGE424_CHECKLIST.md).

### Stage 423 lite — pins labelContains/citySlugContains — 2026-07-29

- `GET /cart/pins?labelContains= / citySlugContains=`.
- [`docs/STAGE423_CHECKLIST.md`](./STAGE423_CHECKLIST.md).

### Stage 422 lite — inventory maxTotal — 2026-07-29

- `GET /inventory/:storeId?maxTotal=`.
- [`docs/STAGE422_CHECKLIST.md`](./STAGE422_CHECKLIST.md).

### Stage 421 lite — payments excludeGatewayTxIdContains — 2026-07-29

- `GET /payments?excludeGatewayTxIdContains=`.
- [`docs/STAGE421_CHECKLIST.md`](./STAGE421_CHECKLIST.md).

### Stage 420 lite — notifications excludeStatus — 2026-07-29

- `GET /notifications?excludeStatus=`.
- [`docs/STAGE420_CHECKLIST.md`](./STAGE420_CHECKLIST.md).

### Stage 419 lite — locations hasUpdatedAt — 2026-07-29

- `GET /dispatch/locations?hasUpdatedAt=true`.
- [`docs/STAGE419_CHECKLIST.md`](./STAGE419_CHECKLIST.md).

### Stage 418 lite — loads withoutDistance — 2026-07-29

- `GET /dispatch/loads?withoutDistance=true`.
- [`docs/STAGE418_CHECKLIST.md`](./STAGE418_CHECKLIST.md).

### Stage 417 lite — queue status sort — 2026-07-29

- `GET /dispatch/queue?sort=status_asc|status_desc`.
- [`docs/STAGE417_CHECKLIST.md`](./STAGE417_CHECKLIST.md).

### Stage 416 lite — cities slugContains — 2026-07-29

- `GET /config/cities?slugContains=`.
- [`docs/STAGE416_CHECKLIST.md`](./STAGE416_CHECKLIST.md).

### Stage 415 lite — flags keyContains — 2026-07-29

- `GET /config/flags?keyContains=`.
- [`docs/STAGE415_CHECKLIST.md`](./STAGE415_CHECKLIST.md).

### Stage 414 lite — favorites productIdContains — 2026-07-29

- `GET /favorites?productIdContains=`.
- [`docs/STAGE414_CHECKLIST.md`](./STAGE414_CHECKLIST.md).

### Stage 413 lite — inventory minTotal — 2026-07-29

- `GET /inventory/:storeId?minTotal=`.
- [`docs/STAGE413_CHECKLIST.md`](./STAGE413_CHECKLIST.md).

### Stage 412 lite — payments provider sort — 2026-07-29

- `GET /payments?sort=provider_asc|provider_desc`.
- [`docs/STAGE412_CHECKLIST.md`](./STAGE412_CHECKLIST.md).

### Stage 411 lite — orders storeId sort — 2026-07-29

- `GET /orders?sort=storeId_asc|storeId_desc`.
- [`docs/STAGE411_CHECKLIST.md`](./STAGE411_CHECKLIST.md).

### Stage 410 lite — notifications status — 2026-07-29

- `GET /notifications?status=`.
- [`docs/STAGE410_CHECKLIST.md`](./STAGE410_CHECKLIST.md).

### Stage 409 lite — stores excludeLocationContains — 2026-07-29

- `GET /stores?excludeLocationContains=`.
- [`docs/STAGE409_CHECKLIST.md`](./STAGE409_CHECKLIST.md).

### Stage 408 lite — catalog excludeCategoryContains — 2026-07-29

- `?excludeCategoryContains= on catalog search + products`.
- [`docs/STAGE408_CHECKLIST.md`](./STAGE408_CHECKLIST.md).

### Stage 407 lite — queue storeId sort — 2026-07-29

- `GET /dispatch/queue?sort=storeId_asc|storeId_desc`.
- [`docs/STAGE407_CHECKLIST.md`](./STAGE407_CHECKLIST.md).

### Stage 406 lite — my-assignments excludeStoreIdContains — 2026-07-29

- `GET /dispatch/my-assignments?excludeStoreIdContains=`.
- [`docs/STAGE406_CHECKLIST.md`](./STAGE406_CHECKLIST.md).

### Stage 405 lite — cities excludeCurrencyPrefix — 2026-07-29

- `GET /config/cities?excludeCurrencyPrefix=`.
- [`docs/STAGE405_CHECKLIST.md`](./STAGE405_CHECKLIST.md).

### Stage 404 lite — promos excludeCodeContains — 2026-07-29

- `GET /config/promos?excludeCodeContains=`.
- [`docs/STAGE404_CHECKLIST.md`](./STAGE404_CHECKLIST.md).

### Stage 403 lite — pins excludeLabelContains — 2026-07-29

- `GET /cart/pins?excludeLabelContains=`.
- [`docs/STAGE403_CHECKLIST.md`](./STAGE403_CHECKLIST.md).

### Stage 402 lite — payments excludeUserIdContains — 2026-07-29

- `GET /payments?excludeUserIdContains=`.
- [`docs/STAGE402_CHECKLIST.md`](./STAGE402_CHECKLIST.md).

### Stage 401 lite — inventory positiveReserved — 2026-07-29

- `GET /inventory/:storeId?positiveReserved=true`.
- [`docs/STAGE401_CHECKLIST.md`](./STAGE401_CHECKLIST.md).

### Stage 400 lite — notifications bodyContains — 2026-07-29

- `GET /notifications?bodyContains=`.
- [`docs/STAGE400_CHECKLIST.md`](./STAGE400_CHECKLIST.md).

### Stage 399 lite — locations riderIdContains — 2026-07-29

- `GET /dispatch/locations?riderIdContains=`.
- [`docs/STAGE399_CHECKLIST.md`](./STAGE399_CHECKLIST.md).

### Stage 398 lite — loads withDistance — 2026-07-29

- `GET /dispatch/loads?withDistance=true`.
- [`docs/STAGE398_CHECKLIST.md`](./STAGE398_CHECKLIST.md).

### Stage 397 lite — queue buyerId sort — 2026-07-29

- `GET /dispatch/queue?sort=buyerId_asc|buyerId_desc`.
- [`docs/STAGE397_CHECKLIST.md`](./STAGE397_CHECKLIST.md).

### Stage 396 lite — cities excludeNameContains — 2026-07-29

- `GET /config/cities?excludeNameContains=`.
- [`docs/STAGE396_CHECKLIST.md`](./STAGE396_CHECKLIST.md).

### Stage 395 lite — flags excludeDescriptionPrefix/Suffix — 2026-07-29

- `GET /config/flags?excludeDescriptionPrefix=`.
- [`docs/STAGE395_CHECKLIST.md`](./STAGE395_CHECKLIST.md).

### Stage 394 lite — favorites excludeProductIdContains — 2026-07-29

- `GET /favorites?excludeProductIdContains=`.
- [`docs/STAGE394_CHECKLIST.md`](./STAGE394_CHECKLIST.md).

### Stage 393 lite — inventory positiveAvailable — 2026-07-29

- `GET /inventory/:storeId?positiveAvailable=true`.
- [`docs/STAGE393_CHECKLIST.md`](./STAGE393_CHECKLIST.md).

### Stage 392 lite — payments excludeUserIdSuffix — 2026-07-29

- `GET /payments?excludeUserIdSuffix=`.
- [`docs/STAGE392_CHECKLIST.md`](./STAGE392_CHECKLIST.md).

### Stage 391 lite — orders buyerId sort — 2026-07-29

- `GET /orders?sort=buyerId_asc|buyerId_desc`.
- [`docs/STAGE391_CHECKLIST.md`](./STAGE391_CHECKLIST.md).

### Stage 390 lite — notifications titleContains — 2026-07-29

- `GET /notifications?titleContains=`.
- [`docs/STAGE390_CHECKLIST.md`](./STAGE390_CHECKLIST.md).

### Stage 389 lite — stores excludeLocationSuffix — 2026-07-29

- `GET /stores?excludeLocationSuffix=`.
- [`docs/STAGE389_CHECKLIST.md`](./STAGE389_CHECKLIST.md).

### Stage 388 lite — catalog excludeCategorySuffix — 2026-07-29

- `?excludeCategorySuffix= on catalog search + products`.
- [`docs/STAGE388_CHECKLIST.md`](./STAGE388_CHECKLIST.md).

### Stage 387 lite — queue excludeBuyerIdContains — 2026-07-29

- `GET /dispatch/queue?excludeBuyerIdContains=`.
- [`docs/STAGE387_CHECKLIST.md`](./STAGE387_CHECKLIST.md).

### Stage 386 lite — my-assignments excludeStoreIdSuffix — 2026-07-29

- `GET /dispatch/my-assignments?excludeStoreIdSuffix=`.
- [`docs/STAGE386_CHECKLIST.md`](./STAGE386_CHECKLIST.md).

### Stage 385 lite — cities excludeTimezoneSuffix — 2026-07-29

- `GET /config/cities?excludeTimezoneSuffix=`.
- [`docs/STAGE385_CHECKLIST.md`](./STAGE385_CHECKLIST.md).

### Stage 384 lite — promos excludeKindSuffix — 2026-07-29

- `GET /config/promos?excludeKindSuffix=`.
- [`docs/STAGE384_CHECKLIST.md`](./STAGE384_CHECKLIST.md).

### Stage 383 lite — pins excludeCitySlugSuffix — 2026-07-29

- `GET /cart/pins?excludeCitySlugSuffix=`.
- [`docs/STAGE383_CHECKLIST.md`](./STAGE383_CHECKLIST.md).

### Stage 382 lite — payments excludeUserIdPrefix — 2026-07-29

- `GET /payments?excludeUserIdPrefix=`.
- [`docs/STAGE382_CHECKLIST.md`](./STAGE382_CHECKLIST.md).

### Stage 381 lite — payments excludeOrderIdContains — 2026-07-29

- `GET /payments?excludeOrderIdContains=`.
- [`docs/STAGE381_CHECKLIST.md`](./STAGE381_CHECKLIST.md).

### Stage 380 lite — notifications typeContains — 2026-07-29

- `GET /notifications?typeContains=`.
- [`docs/STAGE380_CHECKLIST.md`](./STAGE380_CHECKLIST.md).

### Stage 379 lite — locations excludeRiderIdContains — 2026-07-29

- `GET /dispatch/locations?excludeRiderIdContains=`.
- [`docs/STAGE379_CHECKLIST.md`](./STAGE379_CHECKLIST.md).

### Stage 378 lite — loads hasActive — 2026-07-29

- `GET /dispatch/loads?hasActive=true`.
- [`docs/STAGE378_CHECKLIST.md`](./STAGE378_CHECKLIST.md).

### Stage 377 lite — queue excludeStoreIdContains — 2026-07-29

- `GET /dispatch/queue?excludeStoreIdContains=`.
- [`docs/STAGE377_CHECKLIST.md`](./STAGE377_CHECKLIST.md).

### Stage 376 lite — cities excludeSlugContains — 2026-07-29

- `GET /config/cities?excludeSlugContains=`.
- [`docs/STAGE376_CHECKLIST.md`](./STAGE376_CHECKLIST.md).

### Stage 375 lite — flags excludeDescriptionContains — 2026-07-29

- `GET /config/flags?excludeDescriptionContains=`.
- [`docs/STAGE375_CHECKLIST.md`](./STAGE375_CHECKLIST.md).

### Stage 374 lite — favorites excludeStoreIdContains — 2026-07-29

- `GET /favorites?excludeStoreIdContains=`.
- [`docs/STAGE374_CHECKLIST.md`](./STAGE374_CHECKLIST.md).

### Stage 373 lite — inventory hasStock — 2026-07-29

- `GET /inventory/:storeId?hasStock=true`.
- [`docs/STAGE373_CHECKLIST.md`](./STAGE373_CHECKLIST.md).

### Stage 372 lite — payments excludeProviderContains — 2026-07-29

- `GET /payments?excludeProviderContains=`.
- [`docs/STAGE372_CHECKLIST.md`](./STAGE372_CHECKLIST.md).

### Stage 371 lite — orders excludeStatusContains — 2026-07-29

- `GET /orders?excludeStatusContains=`.
- [`docs/STAGE371_CHECKLIST.md`](./STAGE371_CHECKLIST.md).

### Stage 370 lite — notifications excludeBodyContains — 2026-07-29

- `GET /notifications?excludeBodyContains=`.
- [`docs/STAGE370_CHECKLIST.md`](./STAGE370_CHECKLIST.md).

### Stage 369 lite — stores excludeLocationPrefix — 2026-07-29

- `GET /stores?excludeLocationPrefix=`.
- [`docs/STAGE369_CHECKLIST.md`](./STAGE369_CHECKLIST.md).

### Stage 368 lite — catalog excludeCategoryPrefix — 2026-07-29

- `?excludeCategoryPrefix= on catalog search + products`.
- [`docs/STAGE368_CHECKLIST.md`](./STAGE368_CHECKLIST.md).

### Stage 367 lite — queue excludeStoreIdSuffix — 2026-07-29

- `GET /dispatch/queue?excludeStoreIdSuffix=`.
- [`docs/STAGE367_CHECKLIST.md`](./STAGE367_CHECKLIST.md).

### Stage 366 lite — my-assignments excludeStoreIdPrefix — 2026-07-29

- `GET /dispatch/my-assignments?excludeStoreIdPrefix=`.
- [`docs/STAGE366_CHECKLIST.md`](./STAGE366_CHECKLIST.md).

### Stage 365 lite — cities excludeNameSuffix — 2026-07-29

- `GET /config/cities?excludeNameSuffix=`.
- [`docs/STAGE365_CHECKLIST.md`](./STAGE365_CHECKLIST.md).

### Stage 364 lite — promos excludeKindPrefix — 2026-07-29

- `GET /config/promos?excludeKindPrefix=`.
- [`docs/STAGE364_CHECKLIST.md`](./STAGE364_CHECKLIST.md).

### Stage 363 lite — pins excludeCitySlugPrefix — 2026-07-29

- `GET /cart/pins?excludeCitySlugPrefix=`.
- [`docs/STAGE363_CHECKLIST.md`](./STAGE363_CHECKLIST.md).

### Stage 362 lite — payments excludeGatewayTxIdSuffix — 2026-07-29

- `GET /payments?excludeGatewayTxIdSuffix=`.
- [`docs/STAGE362_CHECKLIST.md`](./STAGE362_CHECKLIST.md).

### Stage 360 lite — notifications excludeTitleContains — 2026-07-29

- `GET /notifications?excludeTitleContains=`.
- [`docs/STAGE360_CHECKLIST.md`](./STAGE360_CHECKLIST.md).

### Stage 359 lite — locations withoutGps — 2026-07-29

- `GET /dispatch/locations?withoutGps=true`.
- [`docs/STAGE359_CHECKLIST.md`](./STAGE359_CHECKLIST.md).

### Stage 358 lite — loads zeroActive — 2026-07-29

- `GET /dispatch/loads?zeroActive=true`.
- [`docs/STAGE358_CHECKLIST.md`](./STAGE358_CHECKLIST.md).

### Stage 357 lite — queue excludeStoreIdPrefix — 2026-07-29

- `GET /dispatch/queue?excludeStoreIdPrefix=`.
- [`docs/STAGE357_CHECKLIST.md`](./STAGE357_CHECKLIST.md).

### Stage 356 lite — cities excludeNamePrefix — 2026-07-29

- `GET /config/cities?excludeNamePrefix=`.
- [`docs/STAGE356_CHECKLIST.md`](./STAGE356_CHECKLIST.md).

### Stage 355 lite — flags excludeKeyContains — 2026-07-29

- `GET /config/flags?excludeKeyContains=`.
- [`docs/STAGE355_CHECKLIST.md`](./STAGE355_CHECKLIST.md).

### Stage 354 lite — favorites excludeStoreIdSuffix — 2026-07-29

- `GET /favorites?excludeStoreIdSuffix=`.
- [`docs/STAGE354_CHECKLIST.md`](./STAGE354_CHECKLIST.md).

### Stage 353 lite — inventory zeroTotal — 2026-07-29

- `GET /inventory/:storeId?zeroTotal=true`.
- [`docs/STAGE353_CHECKLIST.md`](./STAGE353_CHECKLIST.md).

### Stage 352 lite — payments excludeOrderIdSuffix — 2026-07-29

- `GET /payments?excludeOrderIdSuffix=`.
- [`docs/STAGE352_CHECKLIST.md`](./STAGE352_CHECKLIST.md).

### Stage 351 lite — orders excludeBuyerIdSuffix — 2026-07-29

- `GET /orders?excludeBuyerIdSuffix=`.
- [`docs/STAGE351_CHECKLIST.md`](./STAGE351_CHECKLIST.md).

### Stage 350 lite — notifications excludeTypeContains — 2026-07-29

- `GET /notifications?excludeTypeContains=`.
- [`docs/STAGE350_CHECKLIST.md`](./STAGE350_CHECKLIST.md).

### Stage 349 lite — stores excludeNameSuffix — 2026-07-29

- `GET /stores?excludeNameSuffix=`.
- [`docs/STAGE349_CHECKLIST.md`](./STAGE349_CHECKLIST.md).

### Stage 348 lite — catalog excludeNameSuffix — 2026-07-29

- `?excludeNameSuffix= on catalog search + products`.
- [`docs/STAGE348_CHECKLIST.md`](./STAGE348_CHECKLIST.md).

### Stage 347 lite — queue excludeBuyerIdSuffix — 2026-07-29

- `GET /dispatch/queue?excludeBuyerIdSuffix=`.
- [`docs/STAGE347_CHECKLIST.md`](./STAGE347_CHECKLIST.md).

### Stage 346 lite — my-assignments excludeStatusPrefix — 2026-07-29

- `GET /dispatch/my-assignments?excludeStatusPrefix=`.
- [`docs/STAGE346_CHECKLIST.md`](./STAGE346_CHECKLIST.md).

### Stage 345 lite — cities excludeTimezonePrefix — 2026-07-29

- `GET /config/cities?excludeTimezonePrefix=`.
- [`docs/STAGE345_CHECKLIST.md`](./STAGE345_CHECKLIST.md).

### Stage 344 lite — promos excludeCodeSuffix — 2026-07-29

- `GET /config/promos?excludeCodeSuffix=`.
- [`docs/STAGE344_CHECKLIST.md`](./STAGE344_CHECKLIST.md).

### Stage 343 lite — pins excludeLabelSuffix — 2026-07-29

- `GET /cart/pins?excludeLabelSuffix=`.
- [`docs/STAGE343_CHECKLIST.md`](./STAGE343_CHECKLIST.md).

### Stage 342 lite — payments excludeGatewayTxIdPrefix — 2026-07-29

- `GET /payments?excludeGatewayTxIdPrefix=`.
- [`docs/STAGE342_CHECKLIST.md`](./STAGE342_CHECKLIST.md).

### Stage 340 lite — notifications excludeTitleSuffix — 2026-07-29

- `GET /notifications?excludeTitleSuffix=`.
- [`docs/STAGE340_CHECKLIST.md`](./STAGE340_CHECKLIST.md).

### Stage 339 lite — locations excludeRiderIdSuffix — 2026-07-29

- `GET /dispatch/locations?excludeRiderIdSuffix=`.
- [`docs/STAGE339_CHECKLIST.md`](./STAGE339_CHECKLIST.md).

### Stage 338 lite — loads excludeRiderIdSuffix — 2026-07-29

- `GET /dispatch/loads?excludeRiderIdSuffix=`.
- [`docs/STAGE338_CHECKLIST.md`](./STAGE338_CHECKLIST.md).

### Stage 337 lite — queue excludeBuyerIdPrefix — 2026-07-29

- `GET /dispatch/queue?excludeBuyerIdPrefix=`.
- [`docs/STAGE337_CHECKLIST.md`](./STAGE337_CHECKLIST.md).

### Stage 336 lite — cities excludeSlugSuffix — 2026-07-29

- `GET /config/cities?excludeSlugSuffix=`.
- [`docs/STAGE336_CHECKLIST.md`](./STAGE336_CHECKLIST.md).

### Stage 335 lite — flags excludeKeySuffix — 2026-07-29

- `GET /config/flags?excludeKeySuffix=`.
- [`docs/STAGE335_CHECKLIST.md`](./STAGE335_CHECKLIST.md).

### Stage 334 lite — favorites excludeStoreIdPrefix — 2026-07-29

- `GET /favorites?excludeStoreIdPrefix=`.
- [`docs/STAGE334_CHECKLIST.md`](./STAGE334_CHECKLIST.md).

### Stage 333 lite — inventory excludeProductIdContains — 2026-07-29

- `GET /inventory/:storeId?excludeProductIdContains=`.
- [`docs/STAGE333_CHECKLIST.md`](./STAGE333_CHECKLIST.md).

### Stage 332 lite — payments excludeOrderIdPrefix — 2026-07-29

- `GET /payments?excludeOrderIdPrefix=`.
- [`docs/STAGE332_CHECKLIST.md`](./STAGE332_CHECKLIST.md).

### Stage 331 lite — orders excludeBuyerIdPrefix — 2026-07-29

- `GET /orders?excludeBuyerIdPrefix=`.
- [`docs/STAGE331_CHECKLIST.md`](./STAGE331_CHECKLIST.md).

### Stage 330 lite — notifications excludeBodySuffix — 2026-07-29

- `GET /notifications?excludeBodySuffix=`.
- [`docs/STAGE330_CHECKLIST.md`](./STAGE330_CHECKLIST.md).

### Stage 329 lite — stores excludeNamePrefix — 2026-07-29

- `GET /stores?excludeNamePrefix=`.
- [`docs/STAGE329_CHECKLIST.md`](./STAGE329_CHECKLIST.md).

### Stage 328 lite — catalog excludeNamePrefix — 2026-07-29

- `?excludeNamePrefix= on catalog search + products`.
- [`docs/STAGE328_CHECKLIST.md`](./STAGE328_CHECKLIST.md).

### Stage 326 lite — my-assignments excludeStatus — 2026-07-29

- `GET /dispatch/my-assignments?excludeStatus=`.
- [`docs/STAGE326_CHECKLIST.md`](./STAGE326_CHECKLIST.md).

### Stage 325 lite — cities excludeSlug — 2026-07-29

- `GET /config/cities?excludeSlug=`.
- [`docs/STAGE325_CHECKLIST.md`](./STAGE325_CHECKLIST.md).

### Stage 324 lite — promos excludeCodePrefix — 2026-07-29

- `GET /config/promos?excludeCodePrefix=`.
- [`docs/STAGE324_CHECKLIST.md`](./STAGE324_CHECKLIST.md).

### Stage 323 lite — pins excludeLabelPrefix — 2026-07-29

- `GET /cart/pins?excludeLabelPrefix=`.
- [`docs/STAGE323_CHECKLIST.md`](./STAGE323_CHECKLIST.md).

### Stage 322 lite — payments excludeUserId — 2026-07-29

- `GET /payments?excludeUserId=`.
- [`docs/STAGE322_CHECKLIST.md`](./STAGE322_CHECKLIST.md).

### Stage 321 lite — inventory excludeProductIdSuffix — 2026-07-29

- `GET /inventory/:storeId?excludeProductIdSuffix=`.
- [`docs/STAGE321_CHECKLIST.md`](./STAGE321_CHECKLIST.md).

### Stage 320 lite — notifications excludeBodyPrefix — 2026-07-29

- `GET /notifications?excludeBodyPrefix=`.
- [`docs/STAGE320_CHECKLIST.md`](./STAGE320_CHECKLIST.md).

### Stage 319 lite — locations excludeRiderId — 2026-07-29

- `GET /dispatch/locations?excludeRiderId=`.
- [`docs/STAGE319_CHECKLIST.md`](./STAGE319_CHECKLIST.md).

### Stage 318 lite — loads excludeRiderIdPrefix — 2026-07-29

- `GET /dispatch/loads?excludeRiderIdPrefix=`.
- [`docs/STAGE318_CHECKLIST.md`](./STAGE318_CHECKLIST.md).

### Stage 317 lite — queue excludeStatusSuffix — 2026-07-29

- `GET /dispatch/queue?excludeStatusSuffix=`.
- [`docs/STAGE317_CHECKLIST.md`](./STAGE317_CHECKLIST.md).

### Stage 316 lite — cities excludeSlugPrefix — 2026-07-29

- `GET /config/cities?excludeSlugPrefix=`.
- [`docs/STAGE316_CHECKLIST.md`](./STAGE316_CHECKLIST.md).

### Stage 315 lite — flags excludeKeyPrefix — 2026-07-29

- `GET /config/flags?excludeKeyPrefix=`.
- [`docs/STAGE315_CHECKLIST.md`](./STAGE315_CHECKLIST.md).

### Stage 314 lite — favorites excludeStoreId — 2026-07-29

- `GET /favorites?excludeStoreId=`.
- [`docs/STAGE314_CHECKLIST.md`](./STAGE314_CHECKLIST.md).

### Stage 313 lite — inventory excludeProductIdPrefix — 2026-07-29

- `GET /inventory/:storeId?excludeProductIdPrefix=`.
- [`docs/STAGE313_CHECKLIST.md`](./STAGE313_CHECKLIST.md).

### Stage 312 lite — payments excludeProviderSuffix — 2026-07-29

- `GET /payments?excludeProviderSuffix=`.
- [`docs/STAGE312_CHECKLIST.md`](./STAGE312_CHECKLIST.md).

### Stage 311 lite — orders excludeStatusSuffix — 2026-07-29

- `GET /orders?excludeStatusSuffix=`.
- [`docs/STAGE311_CHECKLIST.md`](./STAGE311_CHECKLIST.md).

### Stage 310 lite — notifications excludeTitlePrefix — 2026-07-29

- `GET /notifications?excludeTitlePrefix=`.
- [`docs/STAGE310_CHECKLIST.md`](./STAGE310_CHECKLIST.md).

### Stage 309 lite — stores name exact — 2026-07-29

- `GET /stores?name=`.
- [`docs/STAGE309_CHECKLIST.md`](./STAGE309_CHECKLIST.md).

### Stage 308 lite — catalog excludeCategory — 2026-07-29

- `?excludeCategory=` on catalog search + products.
- [`docs/STAGE308_CHECKLIST.md`](./STAGE308_CHECKLIST.md).

### Stage 307 lite — queue excludeStatusPrefix — 2026-07-29

- `GET /dispatch/queue?excludeStatusPrefix=`.
- [`docs/STAGE307_CHECKLIST.md`](./STAGE307_CHECKLIST.md).

### Stage 306 lite — my-assignments statusSuffix — 2026-07-29

- `GET /dispatch/my-assignments?statusSuffix=`.
- [`docs/STAGE306_CHECKLIST.md`](./STAGE306_CHECKLIST.md).

### Stage 305 lite — cities excludeCurrency — 2026-07-29

- `GET /config/cities?excludeCurrency=`.
- [`docs/STAGE305_CHECKLIST.md`](./STAGE305_CHECKLIST.md).

### Stage 304 lite — promos kindPrefix — 2026-07-29

- `GET /config/promos?kindPrefix=`.
- [`docs/STAGE304_CHECKLIST.md`](./STAGE304_CHECKLIST.md).

### Stage 303 lite — pins excludeCitySlug — 2026-07-29

- `GET /cart/pins?excludeCitySlug=`.
- [`docs/STAGE303_CHECKLIST.md`](./STAGE303_CHECKLIST.md).

### Stage 302 lite — payments excludeStatusPrefix — 2026-07-29

- `GET /payments?excludeStatusPrefix=`.
- [`docs/STAGE302_CHECKLIST.md`](./STAGE302_CHECKLIST.md).

### Stage 301 lite — inventory excludeProductId — 2026-07-29

- `GET /inventory/:storeId?excludeProductId=`.
- [`docs/STAGE301_CHECKLIST.md`](./STAGE301_CHECKLIST.md).

### Stage 300 lite — notifications excludeTypeSuffix — 2026-07-29

- `GET /notifications?excludeTypeSuffix=`.
- [`docs/STAGE300_CHECKLIST.md`](./STAGE300_CHECKLIST.md).

### Stage 299 lite — locations riderIdSuffix — 2026-07-29

- `GET /dispatch/locations?riderIdSuffix=`.
- [`docs/STAGE299_CHECKLIST.md`](./STAGE299_CHECKLIST.md).

### Stage 298 lite — loads riderId exact — 2026-07-29

- `GET /dispatch/loads?riderId=`.
- [`docs/STAGE298_CHECKLIST.md`](./STAGE298_CHECKLIST.md).

### Stage 297 lite — queue buyerIdSuffix — 2026-07-29

- `GET /dispatch/queue?buyerIdSuffix=`.
- [`docs/STAGE297_CHECKLIST.md`](./STAGE297_CHECKLIST.md).

### Stage 296 lite — cities excludeTimezone — 2026-07-29

- `GET /config/cities?excludeTimezone=`.
- [`docs/STAGE296_CHECKLIST.md`](./STAGE296_CHECKLIST.md).

### Stage 295 lite — flags excludeKey — 2026-07-29

- `GET /config/flags?excludeKey=`.
- [`docs/STAGE295_CHECKLIST.md`](./STAGE295_CHECKLIST.md).

### Stage 294 lite — favorites excludeProductId — 2026-07-29

- `GET /favorites?excludeProductId=`.
- [`docs/STAGE294_CHECKLIST.md`](./STAGE294_CHECKLIST.md).

### Stage 293 lite — inventory zeroConsumed — 2026-07-29

- `GET /inventory/:storeId?zeroConsumed=true`.
- [`docs/STAGE293_CHECKLIST.md`](./STAGE293_CHECKLIST.md).

### Stage 292 lite — payments excludeProviderPrefix — 2026-07-29

- `GET /payments?excludeProviderPrefix=`.
- [`docs/STAGE292_CHECKLIST.md`](./STAGE292_CHECKLIST.md).

### Stage 291 lite — orders excludeStatusPrefix — 2026-07-29

- `GET /orders?excludeStatusPrefix=`.
- [`docs/STAGE291_CHECKLIST.md`](./STAGE291_CHECKLIST.md).

### Stage 290 lite — notifications excludeTypePrefix — 2026-07-29

- `GET /notifications?excludeTypePrefix=`.
- [`docs/STAGE290_CHECKLIST.md`](./STAGE290_CHECKLIST.md).

### Stage 289 lite — stores nameSuffix — 2026-07-29

- `GET /stores?nameSuffix=`.
- [`docs/STAGE289_CHECKLIST.md`](./STAGE289_CHECKLIST.md).

### Stage 288 lite — catalog productIdSuffix — 2026-07-29

- `?productIdSuffix=` on catalog search + products.
- [`docs/STAGE288_CHECKLIST.md`](./STAGE288_CHECKLIST.md).

### Stage 287 lite — queue buyerIdPrefix — 2026-07-29

- `GET /dispatch/queue?buyerIdPrefix=`.
- [`docs/STAGE287_CHECKLIST.md`](./STAGE287_CHECKLIST.md).

### Stage 286 lite — my-assignments storeIdSuffix — 2026-07-29

- `GET /dispatch/my-assignments?storeIdSuffix=`.
- [`docs/STAGE286_CHECKLIST.md`](./STAGE286_CHECKLIST.md).

### Stage 285 lite — cities currency — 2026-07-29

- `GET /config/cities?currency=`.
- [`docs/STAGE285_CHECKLIST.md`](./STAGE285_CHECKLIST.md).

### Stage 284 lite — promos excludeKind — 2026-07-29

- `GET /config/promos?excludeKind=`.
- [`docs/STAGE284_CHECKLIST.md`](./STAGE284_CHECKLIST.md).

### Stage 283 lite — pins hasCitySlug — 2026-07-29

- `GET /cart/pins?hasCitySlug=`.
- [`docs/STAGE283_CHECKLIST.md`](./STAGE283_CHECKLIST.md).

### Stage 282 lite — payments status sort — 2026-07-29

- `GET /payments?sort=status_asc|status_desc`.
- [`docs/STAGE282_CHECKLIST.md`](./STAGE282_CHECKLIST.md).

### Stage 281 lite — inventory zeroReserved — 2026-07-29

- `GET /inventory/:storeId?zeroReserved=true`.
- [`docs/STAGE281_CHECKLIST.md`](./STAGE281_CHECKLIST.md).

### Stage 280 lite — notifications excludeType — 2026-07-29

- `GET /notifications?excludeType=`.
- [`docs/STAGE280_CHECKLIST.md`](./STAGE280_CHECKLIST.md).

### Stage 279 lite — locations riderId — 2026-07-29

- `GET /dispatch/locations?riderId=`.
- [`docs/STAGE279_CHECKLIST.md`](./STAGE279_CHECKLIST.md).

### Stage 278 lite — loads riderId sort — 2026-07-29

- `GET /dispatch/loads?sort=riderId_asc|riderId_desc`.
- [`docs/STAGE278_CHECKLIST.md`](./STAGE278_CHECKLIST.md).

### Stage 277 lite — queue excludeStatus — 2026-07-29

- `GET /dispatch/queue?excludeStatus=`.
- [`docs/STAGE277_CHECKLIST.md`](./STAGE277_CHECKLIST.md).

### Stage 276 lite — cities timezone — 2026-07-29

- `GET /config/cities?timezone=`.
- [`docs/STAGE276_CHECKLIST.md`](./STAGE276_CHECKLIST.md).

### Stage 275 lite — flags key exact — 2026-07-29

- `GET /config/flags?key=`.
- [`docs/STAGE275_CHECKLIST.md`](./STAGE275_CHECKLIST.md).

### Stage 274 lite — favorites productId — 2026-07-29

- `GET /favorites?productId=`.
- [`docs/STAGE274_CHECKLIST.md`](./STAGE274_CHECKLIST.md).

### Stage 273 lite — inventory zeroAvailable — 2026-07-29

- `GET /inventory/:storeId?zeroAvailable=true`.
- [`docs/STAGE273_CHECKLIST.md`](./STAGE273_CHECKLIST.md).

### Stage 272 lite — payments excludeProvider — 2026-07-29

- `GET /payments?excludeProvider=`.
- [`docs/STAGE272_CHECKLIST.md`](./STAGE272_CHECKLIST.md).

### Stage 271 lite — orders status sort — 2026-07-29

- `GET /orders?sort=status_asc|status_desc`.
- [`docs/STAGE271_CHECKLIST.md`](./STAGE271_CHECKLIST.md).

### Stage 270 lite — stores locationSuffix — 2026-07-29

- `GET /stores?locationSuffix=`.
- [`docs/STAGE270_CHECKLIST.md`](./STAGE270_CHECKLIST.md).

### Stage 269 lite — catalog productIdPrefix — 2026-07-29

- `?productIdPrefix=` on catalog search + products.
- [`docs/STAGE269_CHECKLIST.md`](./STAGE269_CHECKLIST.md).

### Stage 268 lite — queue statusPrefix — 2026-07-29

- `GET /dispatch/queue?statusPrefix=`.
- [`docs/STAGE268_CHECKLIST.md`](./STAGE268_CHECKLIST.md).

### Stage 267 lite — my-assignments storeIdPrefix — 2026-07-29

- `GET /dispatch/my-assignments?storeIdPrefix=`.
- [`docs/STAGE267_CHECKLIST.md`](./STAGE267_CHECKLIST.md).

### Stage 266 lite — cities hasFreeDelivery — 2026-07-29

- `GET /config/cities?hasFreeDelivery=`.
- [`docs/STAGE266_CHECKLIST.md`](./STAGE266_CHECKLIST.md).

### Stage 265 lite — promos kind sort — 2026-07-29

- `GET /config/promos?sort=kind_asc|kind_desc`.
- [`docs/STAGE265_CHECKLIST.md`](./STAGE265_CHECKLIST.md).

### Stage 264 lite — pins citySlug sort — 2026-07-29

- `GET /cart/pins?sort=citySlug_asc|citySlug_desc`.
- [`docs/STAGE264_CHECKLIST.md`](./STAGE264_CHECKLIST.md).

### Stage 263 lite — inventory productId — 2026-07-29

- `GET /inventory/:storeId?productId=`.
- [`docs/STAGE263_CHECKLIST.md`](./STAGE263_CHECKLIST.md).

### Stage 262 lite — payments gatewayTxIdSuffix — 2026-07-29

- `GET /payments?gatewayTxIdSuffix=`.
- [`docs/STAGE262_CHECKLIST.md`](./STAGE262_CHECKLIST.md).

### Stage 261 lite — payments excludeStatus — 2026-07-29

- `GET /payments?excludeStatus=`.
- [`docs/STAGE261_CHECKLIST.md`](./STAGE261_CHECKLIST.md).

### Stage 260 lite — notifications type sort — 2026-07-29

- `GET /notifications?sort=type_asc|type_desc`.
- [`docs/STAGE260_CHECKLIST.md`](./STAGE260_CHECKLIST.md).

### Stage 259 lite — locations updatedUntil — 2026-07-29

- `GET /dispatch/locations?updatedUntil=`.
- [`docs/STAGE259_CHECKLIST.md`](./STAGE259_CHECKLIST.md).

### Stage 258 lite — loads riderIdSuffix — 2026-07-29

- `GET /dispatch/loads?riderIdSuffix=`.
- [`docs/STAGE258_CHECKLIST.md`](./STAGE258_CHECKLIST.md).

### Stage 257 lite — queue storeIdSuffix — 2026-07-29

- `GET /dispatch/queue?storeIdSuffix=`.
- [`docs/STAGE257_CHECKLIST.md`](./STAGE257_CHECKLIST.md).

### Stage 256 lite — cities fee sort — 2026-07-29

- `GET /config/cities?sort=fee_asc|fee_desc`.
- [`docs/STAGE256_CHECKLIST.md`](./STAGE256_CHECKLIST.md).

### Stage 255 lite — flags enabled sort — 2026-07-29

- `GET /config/flags?sort=enabled_asc|enabled_desc`.
- [`docs/STAGE255_CHECKLIST.md`](./STAGE255_CHECKLIST.md).

### Stage 254 lite — favorites productIdSuffix — 2026-07-29

- `GET /favorites?productIdSuffix=`.
- [`docs/STAGE254_CHECKLIST.md`](./STAGE254_CHECKLIST.md).

### Stage 253 lite — inventory maxConsumed — 2026-07-29

- `GET /inventory/:storeId?maxConsumed=`.
- [`docs/STAGE253_CHECKLIST.md`](./STAGE253_CHECKLIST.md).

### Stage 252 lite — payments orderIdSuffix — 2026-07-29

- `GET /payments?orderIdSuffix=`.
- [`docs/STAGE252_CHECKLIST.md`](./STAGE252_CHECKLIST.md).

### Stage 251 lite — orders excludeStatus — 2026-07-29

- `GET /orders?excludeStatus=`.
- [`docs/STAGE251_CHECKLIST.md`](./STAGE251_CHECKLIST.md).

### Stage 250 lite — stores maxRating — 2026-07-29

- `GET /stores?maxRating=`.
- [`docs/STAGE250_CHECKLIST.md`](./STAGE250_CHECKLIST.md).

### Stage 249 lite — catalog descriptionSuffix — 2026-07-29

- `?descriptionSuffix=` on catalog search + store products.
- [`docs/STAGE249_CHECKLIST.md`](./STAGE249_CHECKLIST.md).

### Stage 248 lite — queue statusSuffix — 2026-07-29

- `GET /dispatch/queue?statusSuffix=`.
- [`docs/STAGE248_CHECKLIST.md`](./STAGE248_CHECKLIST.md).

### Stage 247 lite — my-assignments statusPrefix — 2026-07-29

- `GET /dispatch/my-assignments?statusPrefix=`.
- [`docs/STAGE247_CHECKLIST.md`](./STAGE247_CHECKLIST.md).

### Stage 246 lite — cities radius sort — 2026-07-29

- `GET /config/cities?sort=radius_asc|radius_desc`.
- [`docs/STAGE246_CHECKLIST.md`](./STAGE246_CHECKLIST.md).

### Stage 245 lite — promos hasFixedDiscount — 2026-07-29

- `GET /config/promos?hasFixedDiscount=true|false`.
- [`docs/STAGE245_CHECKLIST.md`](./STAGE245_CHECKLIST.md).

### Stage 244 lite — pins citySlugSuffix — 2026-07-29

- `GET /cart/pins?citySlugSuffix=`.
- [`docs/STAGE244_CHECKLIST.md`](./STAGE244_CHECKLIST.md).

### Stage 243 lite — inventory minConsumed — 2026-07-29

- `GET /inventory/:storeId?minConsumed=`.
- [`docs/STAGE243_CHECKLIST.md`](./STAGE243_CHECKLIST.md).

### Stage 242 lite — payments userIdSuffix — 2026-07-29

- `GET /payments?userIdSuffix=`.
- [`docs/STAGE242_CHECKLIST.md`](./STAGE242_CHECKLIST.md).

### Stage 241 lite — orders buyerIdSuffix — 2026-07-29

- `GET /orders?buyerIdSuffix=` (admin list).
- [`docs/STAGE241_CHECKLIST.md`](./STAGE241_CHECKLIST.md).

### Stage 240 lite — notifications bodySuffix — 2026-07-29

- `GET /notifications?bodySuffix=`.
- [`docs/STAGE240_CHECKLIST.md`](./STAGE240_CHECKLIST.md).

### Stage 239 lite — locations updatedSince — 2026-07-29

- `GET /dispatch/locations?updatedSince=`.
- [`docs/STAGE239_CHECKLIST.md`](./STAGE239_CHECKLIST.md).

### Stage 238 lite — loads riderIdPrefix — 2026-07-29

- `GET /dispatch/loads?riderIdPrefix=`.
- [`docs/STAGE238_CHECKLIST.md`](./STAGE238_CHECKLIST.md).

### Stage 237 lite — queue total sort — 2026-07-29

- `GET /dispatch/queue?sort=total_asc|total_desc`.
- [`docs/STAGE237_CHECKLIST.md`](./STAGE237_CHECKLIST.md).

### Stage 236 lite — cities nameSuffix — 2026-07-29

- `GET /config/cities?nameSuffix=`.
- [`docs/STAGE236_CHECKLIST.md`](./STAGE236_CHECKLIST.md).

### Stage 235 lite — flags description sort — 2026-07-29

- `GET /config/flags?sort=description_asc|description_desc`.
- [`docs/STAGE235_CHECKLIST.md`](./STAGE235_CHECKLIST.md).

### Stage 234 lite — favorites storeIdSuffix — 2026-07-29

- `GET /favorites?storeIdSuffix=`.
- [`docs/STAGE234_CHECKLIST.md`](./STAGE234_CHECKLIST.md).

### Stage 233 lite — inventory consumed sort — 2026-07-29

- `GET /inventory/:storeId?sort=consumed_asc|consumed_desc`.
- [`docs/STAGE233_CHECKLIST.md`](./STAGE233_CHECKLIST.md).

### Stage 232 lite — payments updatedAt window — 2026-07-29

- `GET /payments?updatedSince=` / `?updatedUntil=`.
- [`docs/STAGE232_CHECKLIST.md`](./STAGE232_CHECKLIST.md).

### Stage 231 lite — orders storeIdSuffix — 2026-07-29

- `GET /orders?storeIdSuffix=`.
- [`docs/STAGE231_CHECKLIST.md`](./STAGE231_CHECKLIST.md).

### Stage 230 lite — catalog descriptionPrefix — 2026-07-29

- `?descriptionPrefix=` on catalog search + store products.
- [`docs/STAGE230_CHECKLIST.md`](./STAGE230_CHECKLIST.md).

### Stage 229 lite — notifications titleSuffix — 2026-07-29

- `GET /notifications?titleSuffix=`.
- [`docs/STAGE229_CHECKLIST.md`](./STAGE229_CHECKLIST.md).

### Stage 228 lite — my-assignments maxTotalPaisa — 2026-07-29

- `GET /dispatch/my-assignments?maxTotalPaisa=`.
- [`docs/STAGE228_CHECKLIST.md`](./STAGE228_CHECKLIST.md).

### Stage 227 lite — loads distance sort — 2026-07-29

- `GET /dispatch/loads?sort=distance_asc|distance_desc`.
- [`docs/STAGE227_CHECKLIST.md`](./STAGE227_CHECKLIST.md).

### Stage 226 lite — cities slugSuffix — 2026-07-29

- `GET /config/cities?slugSuffix=`.
- [`docs/STAGE226_CHECKLIST.md`](./STAGE226_CHECKLIST.md).

### Stage 225 lite — promos hasPercentDiscount — 2026-07-29

- `GET /config/promos?hasPercentDiscount=true|false`.
- [`docs/STAGE225_CHECKLIST.md`](./STAGE225_CHECKLIST.md).

### Stage 224 lite — pins labelSuffix — 2026-07-29

- `GET /cart/pins?labelSuffix=`.
- [`docs/STAGE224_CHECKLIST.md`](./STAGE224_CHECKLIST.md).

### Stage 223 lite — inventory consumedOnly — 2026-07-29

- `GET /inventory/:storeId?consumedOnly=true`.
- [`docs/STAGE223_CHECKLIST.md`](./STAGE223_CHECKLIST.md).

### Stage 222 lite — payments statusSuffix — 2026-07-29

- `GET /payments?statusSuffix=`.
- [`docs/STAGE222_CHECKLIST.md`](./STAGE222_CHECKLIST.md).

### Stage 221 lite — orders statusSuffix — 2026-07-29

- `GET /orders?statusSuffix=`.
- [`docs/STAGE221_CHECKLIST.md`](./STAGE221_CHECKLIST.md).

### Stage 220 lite — notifications bodyPrefix — 2026-07-29

- `GET /notifications?bodyPrefix=`.
- [`docs/STAGE220_CHECKLIST.md`](./STAGE220_CHECKLIST.md).

### Stage 219 lite — locations riderId sort — 2026-07-29

- `GET /dispatch/locations?sort=riderId_asc|riderId_desc`.
- [`docs/STAGE219_CHECKLIST.md`](./STAGE219_CHECKLIST.md).

### Stage 218 lite — my-assignments minTotalPaisa — 2026-07-29

- `GET /dispatch/my-assignments?minTotalPaisa=`.
- [`docs/STAGE218_CHECKLIST.md`](./STAGE218_CHECKLIST.md).

### Stage 217 lite — queue storeIdPrefix — 2026-07-29

- `GET /dispatch/queue?storeIdPrefix=`.
- [`docs/STAGE217_CHECKLIST.md`](./STAGE217_CHECKLIST.md).

### Stage 216 lite — cities namePrefix — 2026-07-29

- `GET /config/cities?namePrefix=`.
- [`docs/STAGE216_CHECKLIST.md`](./STAGE216_CHECKLIST.md).

### Stage 215 lite — flags descriptionSuffix — 2026-07-29

- `GET /config/flags?descriptionSuffix=`.
- [`docs/STAGE215_CHECKLIST.md`](./STAGE215_CHECKLIST.md).

### Stage 214 lite — favorites storeId_desc — 2026-07-29

- `GET /favorites?sort=storeId_desc`.
- [`docs/STAGE214_CHECKLIST.md`](./STAGE214_CHECKLIST.md).

### Stage 213 lite — inventory productIdSuffix — 2026-07-29

- `GET /inventory/:storeId?productIdSuffix=`.
- [`docs/STAGE213_CHECKLIST.md`](./STAGE213_CHECKLIST.md).

### Stage 212 lite — payments providerSuffix — 2026-07-29

- `GET /payments?providerSuffix=`.
- [`docs/STAGE212_CHECKLIST.md`](./STAGE212_CHECKLIST.md).

### Stage 211 lite — orders buyerIdPrefix — 2026-07-29

- `GET /orders?buyerIdPrefix=` (admin all-list).
- [`docs/STAGE211_CHECKLIST.md`](./STAGE211_CHECKLIST.md).

### Stage 210 lite — catalog nameSuffix — 2026-07-29

- `?nameSuffix=` on catalog search + store products.
- [`docs/STAGE210_CHECKLIST.md`](./STAGE210_CHECKLIST.md).

### Stage 209 lite — stores locationPrefix — 2026-07-29

- `GET /stores?locationPrefix=`.
- [`docs/STAGE209_CHECKLIST.md`](./STAGE209_CHECKLIST.md).

### Stage 208 lite — notifications titlePrefix — 2026-07-29

- `GET /notifications?titlePrefix=`.
- [`docs/STAGE208_CHECKLIST.md`](./STAGE208_CHECKLIST.md).

### Stage 207 lite — loads minDistanceKm — 2026-07-29

- `GET /dispatch/loads?minDistanceKm=`.
- [`docs/STAGE207_CHECKLIST.md`](./STAGE207_CHECKLIST.md).

### Stage 206 lite — cities slugPrefix — 2026-07-29

- `GET /config/cities?slugPrefix=`.
- [`docs/STAGE206_CHECKLIST.md`](./STAGE206_CHECKLIST.md).

### Stage 205 lite — promos codeSuffix — 2026-07-29

- `GET /config/promos?codeSuffix=`.
- [`docs/STAGE205_CHECKLIST.md`](./STAGE205_CHECKLIST.md).

### Stage 204 lite — pins citySlugPrefix — 2026-07-29

- `GET /cart/pins?citySlugPrefix=`.
- [`docs/STAGE204_CHECKLIST.md`](./STAGE204_CHECKLIST.md).

### Stage 203 lite — inventory productId_desc — 2026-07-29

- `GET /inventory/:storeId?sort=productId_desc`.
- [`docs/STAGE203_CHECKLIST.md`](./STAGE203_CHECKLIST.md).

### Stage 202 lite — payments gatewayTxIdPrefix — 2026-07-29

- `GET /payments?gatewayTxIdPrefix=`.
- [`docs/STAGE202_CHECKLIST.md`](./STAGE202_CHECKLIST.md).

### Stage 201 lite — orders updatedAt sort — 2026-07-29

- `GET /orders?sort=updated_asc|updated_desc`.
- [`docs/STAGE201_CHECKLIST.md`](./STAGE201_CHECKLIST.md).

### Stage 200 lite — catalog categorySuffix — 2026-07-29

- `?categorySuffix=` on catalog search + store products.
- [`docs/STAGE200_CHECKLIST.md`](./STAGE200_CHECKLIST.md).

### Stage 199 lite — locations riderIdPrefix — 2026-07-29

- `GET /dispatch/locations?riderIdPrefix=`.
- [`docs/STAGE199_CHECKLIST.md`](./STAGE199_CHECKLIST.md).

### Stage 198 lite — my-assignments storeId — 2026-07-29

- `GET /dispatch/my-assignments?storeId=`.
- [`docs/STAGE198_CHECKLIST.md`](./STAGE198_CHECKLIST.md).

### Stage 197 lite — queue maxTotalPaisa — 2026-07-29

- `GET /dispatch/queue?maxTotalPaisa=`.
- [`docs/STAGE197_CHECKLIST.md`](./STAGE197_CHECKLIST.md).

### Stage 196 lite — cities minFreeDeliveryAbovePaisa — 2026-07-29

- `GET /config/cities?minFreeDeliveryAbovePaisa=`.
- [`docs/STAGE196_CHECKLIST.md`](./STAGE196_CHECKLIST.md).

### Stage 195 lite — flags descriptionPrefix — 2026-07-29

- `GET /config/flags?descriptionPrefix=`.
- [`docs/STAGE195_CHECKLIST.md`](./STAGE195_CHECKLIST.md).

### Stage 194 lite — favorites productId_desc — 2026-07-29

- `GET /favorites?sort=productId_desc`.
- [`docs/STAGE194_CHECKLIST.md`](./STAGE194_CHECKLIST.md).

### Stage 193 lite — inventory reserved_asc — 2026-07-29

- `GET /inventory/:storeId?sort=reserved_asc`.
- [`docs/STAGE193_CHECKLIST.md`](./STAGE193_CHECKLIST.md).

### Stage 192 lite — payments userIdPrefix — 2026-07-29

- `GET /payments?userIdPrefix=`.
- [`docs/STAGE192_CHECKLIST.md`](./STAGE192_CHECKLIST.md).

### Stage 191 lite — orders storeIdPrefix — 2026-07-29

- `GET /orders?storeIdPrefix=`.
- [`docs/STAGE191_CHECKLIST.md`](./STAGE191_CHECKLIST.md).

### Stage 190 lite — catalog hasDescription — 2026-07-29

- `?hasDescription=true|false` on catalog search + store products.
- [`docs/STAGE190_CHECKLIST.md`](./STAGE190_CHECKLIST.md).

### Stage 189 lite — stores namePrefix — 2026-07-29

- `GET /stores?namePrefix=`.
- [`docs/STAGE189_CHECKLIST.md`](./STAGE189_CHECKLIST.md).

### Stage 188 lite — payments orderIdPrefix — 2026-07-29

- `GET /payments?orderIdPrefix=`.
- [`docs/STAGE188_CHECKLIST.md`](./STAGE188_CHECKLIST.md).

### Stage 187 lite — notifications typeSuffix — 2026-07-29

- `GET /notifications?typeSuffix=`.
- [`docs/STAGE187_CHECKLIST.md`](./STAGE187_CHECKLIST.md).

### Stage 186 lite — loads maxDistanceKm — 2026-07-29

- `GET /dispatch/loads?maxDistanceKm=`.
- [`docs/STAGE186_CHECKLIST.md`](./STAGE186_CHECKLIST.md).

### Stage 185 lite — cities maxFreeDeliveryAbovePaisa — 2026-07-29

- `GET /config/cities?maxFreeDeliveryAbovePaisa=`.
- [`docs/STAGE185_CHECKLIST.md`](./STAGE185_CHECKLIST.md).

### Stage 184 lite — promos maxDiscountPercent — 2026-07-29

- `GET /config/promos?maxDiscountPercent=`.
- [`docs/STAGE184_CHECKLIST.md`](./STAGE184_CHECKLIST.md).

### Stage 183 lite — pins hasLabel — 2026-07-29

- `GET /cart/pins?hasLabel=true|false`.
- [`docs/STAGE183_CHECKLIST.md`](./STAGE183_CHECKLIST.md).

### Stage 182 lite — inventory productId_asc sort — 2026-07-29

- `GET /inventory/:storeId?sort=productId_asc`.
- [`docs/STAGE182_CHECKLIST.md`](./STAGE182_CHECKLIST.md).

### Stage 181 lite — flags keySuffix — 2026-07-29

- `GET /config/flags?keySuffix=`.
- [`docs/STAGE181_CHECKLIST.md`](./STAGE181_CHECKLIST.md).

### Stage 180 lite — stores hasLocation — 2026-07-29

- `GET /stores?hasLocation=true|false`.
- [`docs/STAGE180_CHECKLIST.md`](./STAGE180_CHECKLIST.md).

### Stage 179 lite — unread-count until — 2026-07-29

- `GET /notifications/unread-count?until=`.
- [`docs/STAGE179_CHECKLIST.md`](./STAGE179_CHECKLIST.md).

### Stage 178 lite — locations updated sort — 2026-07-29

- `GET /dispatch/locations?sort=updated_asc|updated_desc`.
- [`docs/STAGE178_CHECKLIST.md`](./STAGE178_CHECKLIST.md).

### Stage 177 lite — queue minTotalPaisa — 2026-07-29

- `GET /dispatch/queue?minTotalPaisa=`.
- [`docs/STAGE177_CHECKLIST.md`](./STAGE177_CHECKLIST.md).

### Stage 176 lite — cities minDeliveryFeePaisa — 2026-07-29

- `GET /config/cities?minDeliveryFeePaisa=`.
- [`docs/STAGE176_CHECKLIST.md`](./STAGE176_CHECKLIST.md).

### Stage 175 lite — promos codePrefix — 2026-07-29

- `GET /config/promos?codePrefix=`.
- [`docs/STAGE175_CHECKLIST.md`](./STAGE175_CHECKLIST.md).

### Stage 174 lite — favorites storeIdPrefix — 2026-07-29

- `GET /favorites?storeIdPrefix=`.
- [`docs/STAGE174_CHECKLIST.md`](./STAGE174_CHECKLIST.md).

### Stage 173 lite — inventory productId q — 2026-07-29

- `GET /inventory/:storeId?q=` productId contains.
- [`docs/STAGE173_CHECKLIST.md`](./STAGE173_CHECKLIST.md).

### Stage 172 lite — payments statusPrefix — 2026-07-29

- `GET /payments?statusPrefix=`.
- [`docs/STAGE172_CHECKLIST.md`](./STAGE172_CHECKLIST.md).

### Stage 171 lite — orders updatedAt window — 2026-07-29

- `GET /orders?updatedSince=` / `?updatedUntil=`.
- [`docs/STAGE171_CHECKLIST.md`](./STAGE171_CHECKLIST.md).

### Stage 170 lite — inventory minReserved — 2026-07-29

- `GET /inventory/:storeId?minReserved=`.
- [`docs/STAGE170_CHECKLIST.md`](./STAGE170_CHECKLIST.md).

### Stage 169 lite — stores hasRating — 2026-07-29

- `GET /stores?hasRating=true|false`.
- [`docs/STAGE169_CHECKLIST.md`](./STAGE169_CHECKLIST.md).

### Stage 168 lite — payments hasGatewayTx — 2026-07-29

- `GET /payments?hasGatewayTx=true|false`.
- [`docs/STAGE168_CHECKLIST.md`](./STAGE168_CHECKLIST.md).

### Stage 167 lite — notifications readOnly — 2026-07-29

- `GET /notifications?readOnly=true`.
- [`docs/STAGE167_CHECKLIST.md`](./STAGE167_CHECKLIST.md).

### Stage 166 lite — loads offset — 2026-07-29

- `GET /dispatch/loads?offset=`.
- [`docs/STAGE166_CHECKLIST.md`](./STAGE166_CHECKLIST.md).

### Stage 165 lite — cities maxDeliveryFeePaisa — 2026-07-29

- `GET /config/cities?maxDeliveryFeePaisa=`.
- [`docs/STAGE165_CHECKLIST.md`](./STAGE165_CHECKLIST.md).

### Stage 164 lite — promos minDiscountPercent — 2026-07-29

- `GET /config/promos?minDiscountPercent=`.
- [`docs/STAGE164_CHECKLIST.md`](./STAGE164_CHECKLIST.md).

### Stage 163 lite — pins labelPrefix — 2026-07-29

- `GET /cart/pins?labelPrefix=`.
- [`docs/STAGE163_CHECKLIST.md`](./STAGE163_CHECKLIST.md).

### Stage 162 lite — inventory maxReserved — 2026-07-29

- `GET /inventory/:storeId?maxReserved=`.
- [`docs/STAGE162_CHECKLIST.md`](./STAGE162_CHECKLIST.md).

### Stage 161 lite — my-assignments sort — 2026-07-29

- `GET /dispatch/my-assignments?sort=created_asc|created_desc`.
- [`docs/STAGE161_CHECKLIST.md`](./STAGE161_CHECKLIST.md).

### Stage 160 lite — catalog hasCategory — 2026-07-29

- `?hasCategory=true|false` on catalog search + store products.
- [`docs/STAGE160_CHECKLIST.md`](./STAGE160_CHECKLIST.md).

### Stage 159 lite — payments providerPrefix — 2026-07-29

- `GET /payments?providerPrefix=`.
- [`docs/STAGE159_CHECKLIST.md`](./STAGE159_CHECKLIST.md).

### Stage 158 lite — unread-count since — 2026-07-29

- `GET /notifications/unread-count?since=`.
- [`docs/STAGE158_CHECKLIST.md`](./STAGE158_CHECKLIST.md).

### Stage 157 lite — locations offset — 2026-07-29

- `GET /dispatch/locations?offset=`.
- [`docs/STAGE157_CHECKLIST.md`](./STAGE157_CHECKLIST.md).

### Stage 156 lite — loads active sort — 2026-07-29

- `GET /dispatch/loads?sort=active_asc|active_desc`.
- [`docs/STAGE156_CHECKLIST.md`](./STAGE156_CHECKLIST.md).

### Stage 155 lite — cities hasDefaultStore — 2026-07-29

- `GET /config/cities?hasDefaultStore=true|false`.
- [`docs/STAGE155_CHECKLIST.md`](./STAGE155_CHECKLIST.md).

### Stage 154 lite — promos maxDiscountPaisa — 2026-07-29

- `GET /config/promos?maxDiscountPaisa=`.
- [`docs/STAGE154_CHECKLIST.md`](./STAGE154_CHECKLIST.md).

### Stage 153 lite — pin book offset — 2026-07-29

- `GET /cart/pins?offset=`.
- [`docs/STAGE153_CHECKLIST.md`](./STAGE153_CHECKLIST.md).

### Stage 152 lite — inventory offset — 2026-07-29

- `GET /inventory/:storeId?offset=`.
- [`docs/STAGE152_CHECKLIST.md`](./STAGE152_CHECKLIST.md).

### Stage 151 lite — favorites productIdPrefix — 2026-07-29

- `GET /favorites?productIdPrefix=`.
- [`docs/STAGE151_CHECKLIST.md`](./STAGE151_CHECKLIST.md).

### Stage 150 lite — stores rating sort — 2026-07-29

- `GET /stores?sort=rating_asc|rating_desc`.
- [`docs/STAGE150_CHECKLIST.md`](./STAGE150_CHECKLIST.md).

### Stage 149 lite — orders statusPrefix — 2026-07-29

- `GET /orders?statusPrefix=`.
- [`docs/STAGE149_CHECKLIST.md`](./STAGE149_CHECKLIST.md).

### Stage 148 lite — notifications q — 2026-07-29

- `GET /notifications?q=` title/body contains.
- [`docs/STAGE148_CHECKLIST.md`](./STAGE148_CHECKLIST.md).

### Stage 147 lite — queue sort — 2026-07-29

- `GET /dispatch/queue?sort=created_asc|created_desc`.
- [`docs/STAGE147_CHECKLIST.md`](./STAGE147_CHECKLIST.md).

### Stage 146 lite — cities sort — 2026-07-29

- `GET /config/cities?sort=name_asc|name_desc|sla_asc|sla_desc`.
- [`docs/STAGE146_CHECKLIST.md`](./STAGE146_CHECKLIST.md).

### Stage 145 lite — flags keyPrefix — 2026-07-29

- `GET /config/flags?keyPrefix=`.
- [`docs/STAGE145_CHECKLIST.md`](./STAGE145_CHECKLIST.md).

### Stage 144 lite — promos minDiscountPaisa — 2026-07-29

- `GET /config/promos?minDiscountPaisa=`.
- [`docs/STAGE144_CHECKLIST.md`](./STAGE144_CHECKLIST.md).

### Stage 143 lite — pin book limit — 2026-07-29

- `GET /cart/pins?limit=`.
- [`docs/STAGE143_CHECKLIST.md`](./STAGE143_CHECKLIST.md).

### Stage 142 lite — inventory sort — 2026-07-29

- `GET /inventory/:storeId?sort=available_asc|available_desc|reserved_desc`.
- [`docs/STAGE142_CHECKLIST.md`](./STAGE142_CHECKLIST.md).

### Stage 141 lite — payments orderId — 2026-07-29

- `GET /payments?orderId=`.
- [`docs/STAGE141_CHECKLIST.md`](./STAGE141_CHECKLIST.md).

### Stage 140 lite — catalog namePrefix — 2026-07-29

- `?namePrefix=` on catalog search + store products.
- [`docs/STAGE140_CHECKLIST.md`](./STAGE140_CHECKLIST.md).

### Stage 139 lite — orders total sort — 2026-07-29

- `GET /orders?sort=total_asc|total_desc`.
- [`docs/STAGE139_CHECKLIST.md`](./STAGE139_CHECKLIST.md).

### Stage 138 lite — notifications sort — 2026-07-29

- `GET /notifications?sort=created_asc|created_desc`.
- [`docs/STAGE138_CHECKLIST.md`](./STAGE138_CHECKLIST.md).

### Stage 137 lite — loads withGps — 2026-07-29

- `GET /dispatch/loads?withGps=true`.
- [`docs/STAGE137_CHECKLIST.md`](./STAGE137_CHECKLIST.md).

### Stage 136 lite — cities minSlaMinutes — 2026-07-29

- `GET /config/cities?minSlaMinutes=`.
- [`docs/STAGE136_CHECKLIST.md`](./STAGE136_CHECKLIST.md).

### Stage 135 lite — flags key sort — 2026-07-29

- `GET /config/flags?sort=key_asc|key_desc`.
- [`docs/STAGE135_CHECKLIST.md`](./STAGE135_CHECKLIST.md).

### Stage 134 lite — promos code sort — 2026-07-29

- `GET /config/promos?sort=code_asc|code_desc`.
- [`docs/STAGE134_CHECKLIST.md`](./STAGE134_CHECKLIST.md).

### Stage 133 lite — favorites storeId sort — 2026-07-29

- `GET /favorites?sort=storeId_asc`.
- [`docs/STAGE133_CHECKLIST.md`](./STAGE133_CHECKLIST.md).

### Stage 132 lite — inventory productIdPrefix — 2026-07-29

- `GET /inventory/:storeId?productIdPrefix=`.
- [`docs/STAGE132_CHECKLIST.md`](./STAGE132_CHECKLIST.md).

### Stage 131 lite — payments createdAt window — 2026-07-29

- `GET /payments?since=` / `?until=` ISO filters.
- [`docs/STAGE131_CHECKLIST.md`](./STAGE131_CHECKLIST.md).

### Stage 130 lite — cities radius filter — 2026-07-29

- `GET /config/cities?minRadiusKm=` / `?maxRadiusKm=`.
- [`docs/STAGE130_CHECKLIST.md`](./STAGE130_CHECKLIST.md).

### Stage 129 lite — flags killSwitch filter — 2026-07-29

- `GET /config/flags?killSwitch=true|false`.
- [`docs/STAGE129_CHECKLIST.md`](./STAGE129_CHECKLIST.md).

### Stage 128 lite — unread-count type filter — 2026-07-29

- `GET /notifications/unread-count?type=` / `?typePrefix=`.
- [`docs/STAGE128_CHECKLIST.md`](./STAGE128_CHECKLIST.md).

### Stage 127 lite — my-assignments offset — 2026-07-29

- `GET /dispatch/my-assignments?offset=`.
- [`docs/STAGE127_CHECKLIST.md`](./STAGE127_CHECKLIST.md).

### Stage 126 lite — stores name sort — 2026-07-29

- `GET /stores?sort=name_asc|name_desc`.
- [`docs/STAGE126_CHECKLIST.md`](./STAGE126_CHECKLIST.md).

### Stage 125 lite — cart includeStock — 2026-07-29

- `GET /cart?includeStock=true` embeds stock-check.
- [`docs/STAGE125_CHECKLIST.md`](./STAGE125_CHECKLIST.md).

### Stage 124 lite — orders createdAt window — 2026-07-29

- `GET /orders?since=` / `?until=` ISO filters.
- [`docs/STAGE124_CHECKLIST.md`](./STAGE124_CHECKLIST.md).

### Stage 123 lite — inventory reservedOnly — 2026-07-29

- `GET /inventory/:storeId?reservedOnly=true`.
- [`docs/STAGE123_CHECKLIST.md`](./STAGE123_CHECKLIST.md).

### Stage 122 lite — catalog categoryPrefix — 2026-07-29

- `?categoryPrefix=` on catalog search + store products.
- [`docs/STAGE122_CHECKLIST.md`](./STAGE122_CHECKLIST.md).

### Stage 121 lite — locations withGps — 2026-07-29

- `GET /dispatch/locations?withGps=true`.
- [`docs/STAGE121_CHECKLIST.md`](./STAGE121_CHECKLIST.md).

### Stage 120 lite — notifications typePrefix — 2026-07-29

- `GET /notifications?typePrefix=` startsWith filter.
- [`docs/STAGE120_CHECKLIST.md`](./STAGE120_CHECKLIST.md).

### Stage 119 lite — pin book citySlug filter — 2026-07-29

- `GET /cart/pins?citySlug=`.
- [`docs/STAGE119_CHECKLIST.md`](./STAGE119_CHECKLIST.md).

### Stage 118 lite — loads maxActive — 2026-07-29

- `GET /dispatch/loads?maxActive=`.
- [`docs/STAGE118_CHECKLIST.md`](./STAGE118_CHECKLIST.md).

### Stage 117 lite — payments userId filter — 2026-07-29

- `GET /payments?userId=` (admin/support).
- [`docs/STAGE117_CHECKLIST.md`](./STAGE117_CHECKLIST.md).

### Stage 116 lite — cities maxSlaMinutes — 2026-07-29

- `GET /config/cities?maxSlaMinutes=`.
- [`docs/STAGE116_CHECKLIST.md`](./STAGE116_CHECKLIST.md).

### Stage 115 lite — promos list offset — 2026-07-29

- `GET /config/promos?offset=`.
- [`docs/STAGE115_CHECKLIST.md`](./STAGE115_CHECKLIST.md).

### Stage 114 lite — flags list offset — 2026-07-29

- `GET /config/flags?offset=`.
- [`docs/STAGE114_CHECKLIST.md`](./STAGE114_CHECKLIST.md).

### Stage 113 lite — favorites sort — 2026-07-29

- `GET /favorites?sort=newest|productId_asc`.
- [`docs/STAGE113_CHECKLIST.md`](./STAGE113_CHECKLIST.md).

### Stage 112 lite — timeline eventsLimit — 2026-07-29

- `GET /orders/:id/timeline?eventsLimit=1…200`.
- [`docs/STAGE112_CHECKLIST.md`](./STAGE112_CHECKLIST.md).

### Stage 111 lite — order includeEvents — 2026-07-29

- `GET /orders/:id?includeEvents=true` embeds event trail.
- [`docs/STAGE111_CHECKLIST.md`](./STAGE111_CHECKLIST.md).

### Stage 110 lite — dispatch queue offset — 2026-07-29

- `GET /dispatch/queue?offset=`.
- [`docs/STAGE110_CHECKLIST.md`](./STAGE110_CHECKLIST.md).

### Stage 109 lite — inventory minAvailable — 2026-07-29

- `GET /inventory/:storeId?minAvailable=`.
- [`docs/STAGE109_CHECKLIST.md`](./STAGE109_CHECKLIST.md).

### Stage 108 lite — payments amount range — 2026-07-29

- `GET /payments?minAmountPaisa=` / `?maxAmountPaisa=`.
- [`docs/STAGE108_CHECKLIST.md`](./STAGE108_CHECKLIST.md).

### Stage 107 lite — stores minRating — 2026-07-29

- `GET /stores?minRating=` (excludes unrated).
- [`docs/STAGE107_CHECKLIST.md`](./STAGE107_CHECKLIST.md).

### Stage 106 lite — pin book sort — 2026-07-29

- `GET /cart/pins?sort=label_asc|label_desc|updated_desc`.
- [`docs/STAGE106_CHECKLIST.md`](./STAGE106_CHECKLIST.md).

### Stage 105 lite — promos list limit — 2026-07-29

- `GET /config/promos?limit=1…100`.
- [`docs/STAGE105_CHECKLIST.md`](./STAGE105_CHECKLIST.md).

### Stage 104 lite — flags list limit — 2026-07-29

- `GET /config/flags?limit=1…100`.
- [`docs/STAGE104_CHECKLIST.md`](./STAGE104_CHECKLIST.md).

### Stage 103 lite — orders storeId filter — 2026-07-29

- `GET /orders?storeId=` on admin/support list.
- [`docs/STAGE103_CHECKLIST.md`](./STAGE103_CHECKLIST.md).

### Stage 102 lite — cart includeMeta — 2026-07-29

- `GET /cart?includeMeta=true` adds `lineCount` + `itemCount`.
- [`docs/STAGE102_CHECKLIST.md`](./STAGE102_CHECKLIST.md).

### Stage 101 lite — cart stock-check shortOnly — 2026-07-29

- `GET /cart/stock-check?shortOnly=true` returns only short lines.
- [`docs/STAGE101_CHECKLIST.md`](./STAGE101_CHECKLIST.md).

### Stage 100 lite — loads minActive filter — 2026-07-29

- `GET /dispatch/loads?minActive=` minimum active jobs.
- [`docs/STAGE100_CHECKLIST.md`](./STAGE100_CHECKLIST.md).

### Stage 99 lite — my-assignments status filter — 2026-07-29

- `GET /dispatch/my-assignments?status=ASSIGNED|PICKED_UP|IN_TRANSIT`.
- [`docs/STAGE99_CHECKLIST.md`](./STAGE99_CHECKLIST.md).

### Stage 98 lite — notifications until — 2026-07-29

- `GET /notifications?until=` ISO upper bound (with Stage 86 since).
- [`docs/STAGE98_CHECKLIST.md`](./STAGE98_CHECKLIST.md).

### Stage 97 lite — favorites name search — 2026-07-29

- `GET /favorites?q=` matches product name or productId.
- [`docs/STAGE97_CHECKLIST.md`](./STAGE97_CHECKLIST.md).

### Stage 96 lite — cities list offset — 2026-07-29

- `GET /config/cities?offset=`.
- [`docs/STAGE96_CHECKLIST.md`](./STAGE96_CHECKLIST.md).

### Stage 95 lite — stores list offset — 2026-07-29

- `GET /stores?offset=`.
- [`docs/STAGE95_CHECKLIST.md`](./STAGE95_CHECKLIST.md).

### Stage 94 lite — payments list sort — 2026-07-29

- `GET /payments?sort=created_asc|created_desc|amount_asc|amount_desc`.
- [`docs/STAGE94_CHECKLIST.md`](./STAGE94_CHECKLIST.md).

### Stage 93 lite — orders total range — 2026-07-29

- `GET /orders?minTotalPaisa=` / `?maxTotalPaisa=`.
- [`docs/STAGE93_CHECKLIST.md`](./STAGE93_CHECKLIST.md).

### Stage 92 lite — inventory maxAvailable — 2026-07-29

- `GET /inventory/:storeId?maxAvailable=` low-stock filter.
- [`docs/STAGE92_CHECKLIST.md`](./STAGE92_CHECKLIST.md).

### Stage 91 lite — dispatch locations limit — 2026-07-29

- `GET /dispatch/locations?limit=1…100`.
- [`docs/STAGE91_CHECKLIST.md`](./STAGE91_CHECKLIST.md).

### Stage 90 lite — payments provider filter — 2026-07-29

- `GET /payments?provider=` filter.
- [`docs/STAGE90_CHECKLIST.md`](./STAGE90_CHECKLIST.md).

### Stage 89 lite — order events offset — 2026-07-29

- `GET /orders/:id/events?offset=` with Stage 74 limit.
- [`docs/STAGE89_CHECKLIST.md`](./STAGE89_CHECKLIST.md).

### Stage 88 lite — catalog product offset — 2026-07-29

- `?offset=` on catalog search + store products.
- [`docs/STAGE88_CHECKLIST.md`](./STAGE88_CHECKLIST.md).

### Stage 87 lite — orders list sort — 2026-07-29

- `GET /orders?sort=created_asc|created_desc`.
- [`docs/STAGE87_CHECKLIST.md`](./STAGE87_CHECKLIST.md).

### Stage 86 lite — notifications since — 2026-07-29

- `GET /notifications?since=` ISO date-time filter.
- [`docs/STAGE86_CHECKLIST.md`](./STAGE86_CHECKLIST.md).

### Stage 85 lite — inventory inStock filter — 2026-07-29

- `GET /inventory/:storeId?inStock=true` (available > 0).
- [`docs/STAGE85_CHECKLIST.md`](./STAGE85_CHECKLIST.md).

### Stage 84 lite — dispatch queue status — 2026-07-29

- `GET /dispatch/queue?status=PACKED|ASSIGNED`.
- [`docs/STAGE84_CHECKLIST.md`](./STAGE84_CHECKLIST.md).

### Stage 83 lite — payments list pagination — 2026-07-29

- `GET /payments?limit=` + `?offset=`.
- [`docs/STAGE83_CHECKLIST.md`](./STAGE83_CHECKLIST.md).

### Stage 82 lite — rider loads limit — 2026-07-29

- `GET /dispatch/loads?limit=1…100`.
- [`docs/STAGE82_CHECKLIST.md`](./STAGE82_CHECKLIST.md).

### Stage 81 lite — my-assignments limit — 2026-07-29

- `GET /dispatch/my-assignments?limit=1…100`.
- [`docs/STAGE81_CHECKLIST.md`](./STAGE81_CHECKLIST.md).

### Stage 80 lite — dispatch queue limit — 2026-07-29

- `GET /dispatch/queue?limit=1…200` (default 100).
- [`docs/STAGE80_CHECKLIST.md`](./STAGE80_CHECKLIST.md).

### Stage 79 lite — inventory store list limit — 2026-07-29

- `GET /inventory/:storeId?limit=1…500`.
- [`docs/STAGE79_CHECKLIST.md`](./STAGE79_CHECKLIST.md).

### Stage 78 lite — promos kind filter — 2026-07-29

- `GET /config/promos?kind=free_delivery|fixed_discount|percent_discount`.
- [`docs/STAGE78_CHECKLIST.md`](./STAGE78_CHECKLIST.md).

### Stage 77 lite — cities list limit — 2026-07-29

- `GET /config/cities?limit=1…50`.
- [`docs/STAGE77_CHECKLIST.md`](./STAGE77_CHECKLIST.md).

### Stage 76 lite — stores list limit — 2026-07-29

- `GET /stores?limit=1…100`.
- [`docs/STAGE76_CHECKLIST.md`](./STAGE76_CHECKLIST.md).

### Stage 75 lite — catalog price range — 2026-07-29

- `?minPricePaisa=` / `?maxPricePaisa=` on catalog search + store products.
- [`docs/STAGE75_CHECKLIST.md`](./STAGE75_CHECKLIST.md).

### Stage 74 lite — order events limit — 2026-07-29

- `GET /orders/:id/events?limit=1…200` (default 100).
- [`docs/STAGE74_CHECKLIST.md`](./STAGE74_CHECKLIST.md).

### Stage 73 lite — promos search — 2026-07-29

- `GET /config/promos?q=` code/description filter.
- [`docs/STAGE73_CHECKLIST.md`](./STAGE73_CHECKLIST.md).

### Stage 72 lite — flags search — 2026-07-29

- `GET /config/flags?q=` key/description filter.
- [`docs/STAGE72_CHECKLIST.md`](./STAGE72_CHECKLIST.md).

### Stage 71 lite — catalog product limit — 2026-07-29

- `?limit=1…200` on catalog search + store products.
- [`docs/STAGE71_CHECKLIST.md`](./STAGE71_CHECKLIST.md).

### Stage 70 lite — flags enabled filter — 2026-07-29

- `GET /config/flags?enabled=true|false`.
- [`docs/STAGE70_CHECKLIST.md`](./STAGE70_CHECKLIST.md).

### Stage 69 lite — favorites list offset — 2026-07-29

- `GET /favorites?offset=` with Stage 61 limit.
- [`docs/STAGE69_CHECKLIST.md`](./STAGE69_CHECKLIST.md).

### Stage 68 lite — clear address book — 2026-07-29

- `DELETE /cart/pins` empties pin book.
- [`docs/STAGE68_CHECKLIST.md`](./STAGE68_CHECKLIST.md).

### Stage 67 lite — cities name filter — 2026-07-29

- `GET /config/cities?q=` filters slug/name.
- [`docs/STAGE67_CHECKLIST.md`](./STAGE67_CHECKLIST.md).

### Stage 66 lite — promos includeDisabled — 2026-07-29

- `GET /config/promos?includeDisabled=true` returns disabled codes.
- [`docs/STAGE66_CHECKLIST.md`](./STAGE66_CHECKLIST.md).

### Stage 65 lite — clear all notifications — 2026-07-29

- `DELETE /notifications` → `{ deleted }`.
- [`docs/STAGE65_CHECKLIST.md`](./STAGE65_CHECKLIST.md).

### Stage 64 lite — stores name filter — 2026-07-29

- `GET /stores?q=` filters name/location (ILIKE).
- [`docs/STAGE64_CHECKLIST.md`](./STAGE64_CHECKLIST.md).

### Stage 63 lite — product sort — 2026-07-29

- `?sort=name|price_asc|price_desc` on catalog search + store products.
- [`docs/STAGE63_CHECKLIST.md`](./STAGE63_CHECKLIST.md).

### Stage 62 lite — notifications list offset — 2026-07-29

- `GET /notifications?offset=0…10000` skip.
- [`docs/STAGE62_CHECKLIST.md`](./STAGE62_CHECKLIST.md).

### Stage 61 lite — favorites list limit — 2026-07-29

- `GET /favorites?limit=1…200` caps returned items.
- [`docs/STAGE61_CHECKLIST.md`](./STAGE61_CHECKLIST.md).

### Stage 60 lite — mark notification unread — 2026-07-29

- `PATCH /notifications/:id/unread` reverses read state.
- [`docs/STAGE60_CHECKLIST.md`](./STAGE60_CHECKLIST.md).

### Stage 59 lite — delete notification — 2026-07-29

- `DELETE /notifications/:id` hard-delete own row.
- [`docs/STAGE59_CHECKLIST.md`](./STAGE59_CHECKLIST.md).

### Stage 58 lite — orders list offset — 2026-07-29

- `GET /orders?offset=0…10000` skip (with Stage 52 `limit`).
- api-client `listOrders({ offset })`; demo `offset=0`.
- [`docs/STAGE58_CHECKLIST.md`](./STAGE58_CHECKLIST.md).

### Stage 57 lite — edit pin-book address — 2026-07-29

- `PATCH /cart/pins/:addressId` `{ lat?, lng?, citySlug?, label? }`.
- Unit + demo label rename.
- [`docs/STAGE57_CHECKLIST.md`](./STAGE57_CHECKLIST.md).

### Stage 56 lite — delete post-delivery tip — 2026-07-29

- `DELETE /orders/:id/tip`; timeline `canDeleteTip`; re-add allowed.
- [`docs/STAGE56_CHECKLIST.md`](./STAGE56_CHECKLIST.md).

### Stage 55 lite — edit post-delivery tip — 2026-07-29

- `PATCH /orders/:id/tip` replaces Redis tip-extra when already set.
- Timeline `canEditTip`; buyer edit presets; `demo:e2e` PATCH assert.
- [`docs/STAGE55_CHECKLIST.md`](./STAGE55_CHECKLIST.md).

### Stage 54 lite — multi-address pin book — 2026-07-29

- `GET/POST /cart/pins`, `DELETE /cart/pins/:id`, `POST /pins/:id/use` (cap 5).
- Redis `werone:buyer:pins:{userId}`; use copies into primary pin.
- [`docs/STAGE54_CHECKLIST.md`](./STAGE54_CHECKLIST.md).

### Stage 53 lite — notification type filter — 2026-07-29

- `GET /notifications?type=` exact match; composes with unreadOnly.
- api-client + buyer-web type toggle; unit + demo.
- [`docs/STAGE53_CHECKLIST.md`](./STAGE53_CHECKLIST.md).

### Stage 52 lite — orders list limit — 2026-07-29

- `GET /orders?limit=1…200` (default 200); buyer status chips + limit 20.
- [`docs/STAGE52_CHECKLIST.md`](./STAGE52_CHECKLIST.md).

### Stage 51 lite — edit order rating — 2026-07-29

- `PATCH /orders/:id/rating` updates stars/comment; re-folds store average.
- Timeline `canEditRating`; buyer edit stars UI; `demo:e2e` PATCH assert.
- [`docs/STAGE51_CHECKLIST.md`](./STAGE51_CHECKLIST.md).

### Stage 50 lite — bulk cart quantities — 2026-07-29

- `PATCH /cart/items` `{ items: [{ productId, quantity }] }` (max 50; 0 removes).
- Missing lines skipped; stock cap per line.
- [`docs/STAGE50_CHECKLIST.md`](./STAGE50_CHECKLIST.md).

### Stage 49 lite — delivery pin label — 2026-07-29

- `DeliveryPin.label` max 80; `PUT /cart/pin` optional label.
- buyer-web label field; `demo:e2e` asserts label.
- [`docs/STAGE49_CHECKLIST.md`](./STAGE49_CHECKLIST.md).

### Stage 48 lite — favorites→cart quantity — 2026-07-29

- `POST /favorites/to-cart` `{ quantity?: 1–99 }` (default 1); stock-capped add.
- [`docs/STAGE48_CHECKLIST.md`](./STAGE48_CHECKLIST.md).

### Stage 47 lite — favorites list store filter — 2026-07-29

- `GET /favorites?storeId=` filters items; buyer loads by selected store.
- [`docs/STAGE47_CHECKLIST.md`](./STAGE47_CHECKLIST.md).

### Stage 46 lite — checkout auto-trim stock — 2026-07-29

- `POST /cart/checkout` `{ trimStock: true }` trims short lines then proceeds.
- `pricing.stockTrimmed` / `stockRemoved`; buyer **Trim & checkout** when stock short.
- [`docs/STAGE46_CHECKLIST.md`](./STAGE46_CHECKLIST.md).

### Stage 45 lite — favorites→cart store picker — 2026-07-29

- `POST /favorites/to-cart` `{ storeId? }` selects store bucket; empty → `FAVORITES_STORE_EMPTY`.
- buyer-web uses selected store; `demo:e2e` passes `storeId`.
- [`docs/STAGE45_CHECKLIST.md`](./STAGE45_CHECKLIST.md).

### Stage 44 lite — stock cap on add-to-cart — 2026-07-29

- `POST /cart/items` rejects resulting qty > AVAILABLE (`409 CART_INSUFFICIENT_STOCK`).
- Same flag/hook as Stage 41; no soft-reserve yet.
- [`docs/STAGE44_CHECKLIST.md`](./STAGE44_CHECKLIST.md).

### Stage 43 lite — confirm clear favorites — 2026-07-29

- buyer-web **Clear saved** confirms before `DELETE /favorites`.
- [`docs/STAGE43_CHECKLIST.md`](./STAGE43_CHECKLIST.md).

### Stage 42 lite — clear favorites after to-cart — 2026-07-29

- `POST /favorites/to-cart` `{ clear?: true }` → response `cleared`.
- Single `productId` clears only that favorite; bulk clears all.
- buyer-web **Add → cart & clear**; `demo:e2e` asserts clear.
- [`docs/STAGE42_CHECKLIST.md`](./STAGE42_CHECKLIST.md).

### Stage 41 lite — stock cap on set cart quantity — 2026-07-29

- `PATCH /cart/items/:id` rejects qty > AVAILABLE (`409 CART_INSUFFICIENT_STOCK`).
- Same `cart_stock_check` flag as checkout; qty 0 still removes.
- [`docs/STAGE41_CHECKLIST.md`](./STAGE41_CHECKLIST.md).

### Stage 40 lite — post-delivery tip add-on — 2026-07-29

- `POST /orders/:id/tip` `{ tipPaisa }` once after delivery (Redis only; no total/PSP change).
- Timeline `tipExtraPaisa` + `actions.canAddTip`.
- buyer-web Extra tip chips; `demo:e2e` asserts tip.
- [`docs/STAGE40_CHECKLIST.md`](./STAGE40_CHECKLIST.md).

### Stage 39 lite — custom tip free-text — 2026-07-29

- buyer-web custom ₹ tip input (clamped to API max ₹500).
- `demo:e2e` uses non-preset `tipPaisa: 1250`.
- [`docs/STAGE39_CHECKLIST.md`](./STAGE39_CHECKLIST.md).

### Stage 38 lite — structured delivery note types — 2026-07-29

- Codes: `LEAVE_AT_DOOR`, `CALL_ON_ARRIVAL`, `DO_NOT_RING`, `OTHER`.
- Checkout + `PATCH /orders/:id/note` accept code; timeline `deliveryNoteCode`.
- Redis JSON meta (plain Stage 20/33 text still readable).
- [`docs/STAGE38_CHECKLIST.md`](./STAGE38_CHECKLIST.md).

### Stage 37 lite — delete order rating — 2026-07-29

- `DELETE /orders/:id/rating`; reverses store aggregate best-effort.
- Timeline `actions.canDeleteRating`; re-rate after delete.
- buyer-web **Remove rating**; `demo:e2e` delete + re-rate.
- [`docs/STAGE37_CHECKLIST.md`](./STAGE37_CHECKLIST.md).

### Stage 36 lite — favorites product names — 2026-07-29

- `GET /favorites` attaches `name` via catalog Prisma join (composition root).
- buyer-web saved chips show name; `demo:e2e` asserts seed product name.
- [`docs/STAGE36_CHECKLIST.md`](./STAGE36_CHECKLIST.md).

### Stage 35 lite — catalog inStock filter — 2026-07-29

- `GET /catalog/search` + store products: `?inStock=true` → `available > 0`.
- buyer-web **In stock** toggle; `demo:e2e` asserts filter.
- [`docs/STAGE35_CHECKLIST.md`](./STAGE35_CHECKLIST.md).

### Stage 34 lite — inbox unreadOnly filter — 2026-07-29

- `GET /notifications?unreadOnly=true` filters `status ≠ READ`.
- api-client `listNotifications({ unreadOnly })`; buyer-web All / Unread only toggle.
- [`docs/STAGE34_CHECKLIST.md`](./STAGE34_CHECKLIST.md).

### Stage 33 lite — edit delivery note post-place — 2026-07-29

- `PATCH /orders/:id/note` `{ deliveryNote }` (empty clears); pre-dispatch only.
- Timeline `actions.canEditNote`; same Redis key as Stage 20.
- buyer-web Track **Edit note**; `demo:e2e` patches note after checkout.
- [`docs/STAGE33_CHECKLIST.md`](./STAGE33_CHECKLIST.md).

### Stage 32 lite — return reason + codes on timeline — 2026-07-26

- Return body `{ reason?, code? }` with enum codes; Redis JSON meta.
- Timeline/response `returnReason` + `returnCode`.
- buyer-web return prompts; `demo:e2e` asserts both.
- [`docs/STAGE32_CHECKLIST.md`](./STAGE32_CHECKLIST.md).

### Stage 31 lite — structured cancel codes — 2026-07-26

- Cancel body `{ code?, reason? }` with enum codes; Redis JSON meta.
- Response/timeline `cancelCode` + display `cancelReason`.
- buyer-web code prompt; `demo:e2e` asserts both.
- [`docs/STAGE31_CHECKLIST.md`](./STAGE31_CHECKLIST.md).

### Stage 30 lite — clear all favorites — 2026-07-26

- `DELETE /favorites` → empty list + `cleared` count.
- buyer-web **Clear saved**; `demo:e2e` covers clear-all.
- [`docs/STAGE30_CHECKLIST.md`](./STAGE30_CHECKLIST.md).

### Stage 29 lite — cancel reason — 2026-07-26

- `POST /orders/:id/cancel` optional `{ reason }` (max 200).
- Redis `werone:order:cancel-reason:{id}`; timeline + response `cancelReason`.
- buyer-web cancel prompt; `demo:e2e` asserts reason.
- [`docs/STAGE29_CHECKLIST.md`](./STAGE29_CHECKLIST.md).

### Stage 28 lite — checkout uses saved pin — 2026-07-26

- Cart checkout fills missing `lat`/`lng`/`citySlug` from `GET /cart/pin`.
- Response `pricing.pinApplied` + resolved coords; `demo:e2e` omits lat on checkout.
- [`docs/STAGE28_CHECKLIST.md`](./STAGE28_CHECKLIST.md).

### Stage 27 lite — saved delivery pin — 2026-07-26

- `GET/PUT/DELETE /cart/pin` (lat/lng + optional citySlug).
- Redis `werone:buyer:pin:{userId}`; buyer-web load + **Save pin**.
- [`docs/STAGE27_CHECKLIST.md`](./STAGE27_CHECKLIST.md).

### Stage 26 lite — trim cart to available stock — 2026-07-26

- `POST /cart/trim-stock` reduces qtys / removes zero-stock lines.
- buyer-web **Trim stock** when short; `demo:e2e` no-op when ok.
- [`docs/STAGE26_CHECKLIST.md`](./STAGE26_CHECKLIST.md).

### Stage 25 lite — cart pre-checkout stock check — 2026-07-26

- `GET /cart/stock-check` line-level AVAILABLE vs qty.
- Checkout `409 CART_INSUFFICIENT_STOCK` when short; flag `cart_stock_check`.
- buyer-web cart stock badge; `demo:e2e` stock-check ok.
- [`docs/STAGE25_CHECKLIST.md`](./STAGE25_CHECKLIST.md).

### Stage 24 lite — catalog available stock — 2026-07-26

- `StoreProduct.available` on search/products (inventory AVAILABLE qty).
- Catalog `getAvailableByProduct` hook; monolith uses `listStoreLevels`.
- buyer-web stock badge; `demo:e2e` asserts numeric available.
- [`docs/STAGE24_CHECKLIST.md`](./STAGE24_CHECKLIST.md).

### Stage 23 lite — favorites → cart — 2026-07-26

- `POST /favorites/to-cart` optional `{ productId }` (+1 qty merge).
- buyer-web **Add saved → cart**; `demo:e2e` covers path.
- [`docs/STAGE23_CHECKLIST.md`](./STAGE23_CHECKLIST.md).

### Stage 22 lite — set cart line quantity — 2026-07-26

- `PATCH /cart/items/:productId` `{ quantity: 0–99 }` (0 removes).
- buyer-web cart **+** / **−** controls; `demo:e2e` set qty 2→1.
- [`docs/STAGE22_CHECKLIST.md`](./STAGE22_CHECKLIST.md).

### Stage 21 lite — inbox unread + mark-all — 2026-07-26

- `GET /notifications/unread-count` → `{ unread }`.
- `POST /notifications/read-all` → `{ updated }` (caller only).
- buyer-web unread badge + **Mark all read**; `demo:e2e` asserts 0 after mark-all.
- [`docs/STAGE21_CHECKLIST.md`](./STAGE21_CHECKLIST.md).

### Stage 20 lite — delivery notes — 2026-07-26

- Optional `deliveryNote` (max 200) on `POST /cart/checkout` and `POST /orders`.
- Redis `werone:order:note:{orderId}`; timeline exposes `deliveryNote`.
- buyer-web cart Note field; Track shows note; `demo:e2e` asserts.
- [`docs/STAGE20_CHECKLIST.md`](./STAGE20_CHECKLIST.md).

### Stage 19 lite — buyer favorites — 2026-07-26

- `GET/POST /favorites`, `DELETE /favorites/:productId` (JWT buyer).
- Redis `werone:favorites:{userId}` (cap 50, 90d TTL).
- buyer-web ☆ Save; `demo:e2e` add/list/remove.
- [`docs/STAGE19_CHECKLIST.md`](./STAGE19_CHECKLIST.md).

### Stage 18 lite — store rating aggregates — 2026-07-26

- On `POST /orders/:id/rating`, bump Redis `werone:store:rating:{storeId}` (`sum`/`count`/`average`).
- `GET /stores` + `GET /stores/:id` embed `rating: { average, count } | null`.
- buyer-web store picker shows average when present; `demo:e2e` asserts aggregate after rate.
- [`docs/STAGE18_CHECKLIST.md`](./STAGE18_CHECKLIST.md).

### Stage 17 lite — order ratings — 2026-07-26

- `POST /orders/:id/rating` (buyer, 1–5 stars + optional comment, once).
- `GET /orders/:id/rating`; timeline includes `rating` + `actions.canRate`.
- Redis `werone:order:rating:{orderId}` (+ memory fallback).
- buyer-web **Rate** + star chips on Track; `demo:e2e` rates delivered order.
- [`docs/STAGE17_CHECKLIST.md`](./STAGE17_CHECKLIST.md).

### Stage 16 lite — percent promos + admin write — 2026-07-26

- Promo kind `percent_discount`; built-in `PCT10` (10% off).
- `PATCH /config/promos/:code` (admin) → Redis `werone:promos`.
- buyer-web **PCT10** chip; `demo:e2e` admin promo patch.
- [`docs/STAGE16_CHECKLIST.md`](./STAGE16_CHECKLIST.md).

### Stage 15 lite — promo codes — 2026-07-26

- `GET /config/promos`, `GET /config/promos/:code` (FREEDEL, SAVE50, WELCOME20).
- `POST /cart/checkout` `{ promoCode }` — free delivery or fixed subtotal discount.
- Flag `promos_enabled`; Redis `werone:promos` overlay.
- buyer-web promo chips; `demo:e2e` FREEDEL + tip.
- [`docs/STAGE15_CHECKLIST.md`](./STAGE15_CHECKLIST.md).

### Stage 14 lite — rider tip on checkout — 2026-07-26

- `POST /cart/checkout` optional `tipPaisa` (0–50000) added to order total.
- Flag `tips_enabled`; pricing returns `tipPaisa`.
- buyer-web tip presets; `demo:e2e` asserts tip on cart checkout.
- [`docs/STAGE14_CHECKLIST.md`](./STAGE14_CHECKLIST.md).

### Stage 13 lite — timeline ETA + buyer track UI — 2026-07-26

- Timeline adds `etaMinutes` (SLA heuristic) and `phase` label.
- Monolith injects `getSlaMinutes` from city config.
- buyer-web **Track** panel (phase, ETA, events).
- [`docs/STAGE13_CHECKLIST.md`](./STAGE13_CHECKLIST.md).

### Stage 12 lite — order timeline + ops UI — 2026-07-25

- `GET /orders/:id/timeline`: status, events, role-aware action flags.
- partner-web: **Complete return**; support/admin: complete return + **Settle**.
- api-client `getOrderTimeline`; `demo:e2e` timeline assert.
- [`docs/STAGE12_CHECKLIST.md`](./STAGE12_CHECKLIST.md).

### Stage 11 lite — auto-settle after refund — 2026-07-25

- `advanceToSettled`: RETURNED/REFUNDED → SETTLEMENT_PENDING → SETTLED.
- Flag `auto_settle_on_refund` runs after return/cancel ledger refund.
- `POST /orders/:id/settle` for admin/support/manager (manual/idempotent).
- `demo:e2e` expects SETTLED after refund paths when flag on.
- [`docs/STAGE11_CHECKLIST.md`](./STAGE11_CHECKLIST.md).

### Stage 10 lite — auto-refund on cancel — 2026-07-25

- `POST /orders/:id/cancel`: pre-delivery cancel + stock release.
- Flag `auto_refund_on_cancel`: CONFIRMED payment → ledger REFUNDED; order often `REFUNDED`.
- buyer-web **Cancel** button; `demo:e2e` pay→cancel path.
- [`docs/STAGE10_CHECKLIST.md`](./STAGE10_CHECKLIST.md).

### Stage 9 lite — auto-refund on return complete — 2026-07-25

- `RETURN_REQUESTED` → `RETURNED` triggers ledger refund of CONFIRMED payment (flag `auto_refund_on_return`).
- `POST /orders/:id/return/complete` returns `refund: { paymentId, paymentStatus, amountPaisa }`.
- Order stays `RETURNED`; best-effort if no payment row.
- `demo:e2e` asserts payment REFUNDED after return complete.
- [`docs/STAGE9_CHECKLIST.md`](./STAGE9_CHECKLIST.md).

### Stage 8 lite — checkout serviceability gate — 2026-07-25

- `POST /cart/checkout` optional `lat`/`lng`; enforces open hours + range when flag on.
- Codes: `STORE_CLOSED`, `NOT_SERVICEABLE`, `CITY_NOT_FOUND` (409).
- Flag `serviceability_enforcement` (default on); cart unchanged on reject.
- buyer-web checkout sends pin; `demo:e2e` far pin 409 + near pin OK.
- [`docs/STAGE8_CHECKLIST.md`](./STAGE8_CHECKLIST.md).

### Stage 7 lite — serviceability — 2026-07-25

- City config: `lat` / `lng` / `radiusKm` anchors (Gurgaon + Bengaluru).
- `GET /config/serviceability?lat=&lng=` — haversine + open-hours; `{ serviceable, best, hits }`.
- api-client `checkServiceability`; buyer-web pin + **Check delivery**.
- `demo:e2e` asserts near Gurgaon serviceable, Mumbai not.
- [`docs/STAGE7_CHECKLIST.md`](./STAGE7_CHECKLIST.md).

### Stage 6 lite — post-delivery returns — 2026-07-25

- State graph: `DELIVERED → RETURN_REQUESTED → RETURNED`.
- `POST /orders/:id/return` (buyer, 24h window) + `POST /orders/:id/return/complete` (ops, restock AVAILABLE).
- RTO `RETURNED` still uses `releaseLines`; post-delivery uses `restockLines`.
- Flag `buyer_returns`; buyer-web **Return** button; `demo:e2e` happy-path return.
- [`docs/STAGE6_CHECKLIST.md`](./STAGE6_CHECKLIST.md).

### Stage 5 lite — feature flags — 2026-07-25

- `GET /config/flags`, `GET /config/flags/:key`: boolean flags + killSwitch (code defaults).
- `PATCH /config/flags/:key` (admin): write Redis `werone:flags` overlay (`enabled` / `killSwitch`).
- Redis overlay; fail-open; killSwitch forces `enabled: false`.
- `@faltu/api-client`: `listFlags` / `getFlag` / `updateFlag`.
- admin-web: feature flags panel (On / Off / Kill / Unkill).
- **Enforcement:** `reorder` / `add_items_after_checkout` / `auto_dispatch` → 409 `FEATURE_DISABLED`; `city_delivery_fees` skips fee; `typesense_search` forces Postgres.
- Monolith wires `isFlagEnabled` + `kv.set` for admin writes.
- `demo:e2e` asserts flags list + admin PATCH off→on.
- Stage 5 lite checklist marked **Implemented**.
- [`docs/STAGE5_CHECKLIST.md`](./STAGE5_CHECKLIST.md).

### Stage 4 lite — add after checkout — 2026-07-25

- `POST /orders/:id/items`: buyer adds lines within 5 min of `PAYMENT_CONFIRMED` (stock reserve, total bump).
- Payment ledger `amountPaisa` syncs up to order total via `syncAmountToOrderTotal` (no PSP re-capture).
- Response includes `addItemsWindowMsRemaining`, `addedPaisa`, `paymentAmountPaisa`.
- buyer-web/mobile: **Add to order** + window seconds remaining.
- `demo:e2e` asserts payment amount follows order total.
- Stage 4 lite checklist marked **Implemented**.

### Stage 3 lite — reorder + city config — 2026-07-25

- `POST /cart/reorder`: fill cart from past order (`orderId` optional → last DELIVERED).
- buyer-web / buyer-mobile: **Order again** + recent **Orders** list (per-row Again).
- `@faltu/modules/config`: `GET /config/cities`, `GET /config/cities/:slug` (Gurgaon/BLR + Redis overlay).
- Cart checkout `{ citySlug }` applies delivery fee into order total (free above threshold).
- Checkout `pricing`: `subtotalPaisa`, `appliedDeliveryFeePaisa`, `freeDeliveryApplied`.
- buyer-web/mobile: city picker + free-delivery copy; checkout status shows fee breakdown.
- `demo:e2e` reorders, cities, asserts sub+fee=total.
- Stage 3 lite checklist marked **Implemented**.
- [`docs/STAGE3_CHECKLIST.md`](./STAGE3_CHECKLIST.md).

### Typesense + auto-dispatch — 2026-07-25

- Catalog tries Typesense when `TYPESENSE_URL` is set; fail-open to Postgres.
- `GET /catalog/search` returns **`categories`** facet counts; buyer-web/mobile category chips + backend badge.
- Typesense used for empty `q` (`*`) when configured (fail-open to Postgres).
- Seed product2 category **Beverages** (product1 Dairy) for facet demo.
- `docker compose --profile search`; `pnpm typesense:reindex`; seed reindexes when URL set.
- `POST /dispatch/auto-assign`: FIFO + **least-load** across seed `riderPool` (or body.riderId).
- `GET /dispatch/my-assignments`: rider active jobs; rider-web + delivery-mobile **My jobs**.
- `GET /dispatch/loads`: active count per seed-pool rider; support/admin UIs.
- `POST /dispatch/location` (+ get/list): rider GPS stub (Redis/memory); auto-assign score = load×10 + km.
- `GET /dispatch/loads` includes optional `lat`/`lng`/`distanceKm` when GPS known.
- Seed writes demo near/far rider GPS to Redis when `REDIS_URL` set.
- rider-web / delivery-mobile: **Share location** (demo Gurgaon coords); ops loads show km.
- Support web/mobile: rider job lookup via `?riderId=` + loads table.
- partner/manager/admin web+mobile: rider loads panel (active + km) next to auto-assign.
- Stage 2 lite checklist marked **Implemented** (not full geo).
- [`docs/STAGE2_CHECKLIST.md`](./STAGE2_CHECKLIST.md) for Typesense + dispatch lite sign-off.
- Seed `rider2Id` + `pnpm mint-token rider2`; monolith injects 2-rider pool.
- partner-web / manager-web: **Auto-assign** button on dispatch queue (`autoAssignDispatch`).
- partner-mobile / manager-mobile: same Auto-assign action.
- admin-web + admin-mobile: dispatch queue + Dispatch / Auto-assign (all stores).
- `demo:e2e` fail-path least-load auto-assign; catalog facets + my-assignments smoke.

### Stage 1 freeze polish — 2026-07-25

- Root README + STAGE1_CHECKLIST refreshed for 7 modules, Expo fleet, cart/dispatch/catalog.
- `demo:e2e` covers cart checkout + catalog search envelope.

### cart module — 2026-07-25

- `@faltu/modules/cart`: Redis-backed cart (`werone:cart:{userId}`, 7d TTL) + memory fallback.
- Checkout → order (stock reserve); buyer-web / buyer-mobile UI.
- OpenAPI + api-client helpers.

### catalog module (Postgres search stub) — 2026-07-25

- `@faltu/modules/catalog`: `/stores`, products, `GET /catalog/search` → `{ backend: "postgres", products }`.
- Typesense-ready envelope; swap implementation later without API break.

### dispatch module stub — 2026-07-25

- `@faltu/modules/dispatch`: `GET /dispatch/queue`, `GET …/assignments/:orderId`, `POST /dispatch/assign`.
- Writes `DispatchAssignment` + PACKED→ASSIGNED via composition-root `transitionOrder`.
- `demo:e2e` uses dispatch assign; OpenAPI + matrix + api-client.
- partner-web / partner-mobile Assign → `assignDispatch` (not bare status PATCH).
- partner-web / partner-mobile: dispatch queue table + Dispatch action for PACKED.
- manager-web / manager-mobile: same dispatch queue + Dispatch.
- rider-web / delivery-mobile: dispatch board + assignment column / “you” badge.

### notification module (durable) + Stage 1 checklist — 2026-07-25

- `@faltu/modules/notification`: Prisma `Notification` rows (`content` JSON title/body/data/read).
- Order `onStatusChange` → DB + Redis `ws:broadcast` (`user:{buyerId}`).
- UIs: buyer/admin/support web+mobile; `demo:e2e` + `ws:smoke`.
- **`docs/STAGE1_CHECKLIST.md`**: operator sign-off for Stage 1 done-enough.

### admin-mobile Expo shell — 2026-07-25

- `apps/admin-mobile`: Expo ops (filter orders, events, cancel, advance→delivered, refund payments).
- Completes Vite role twin set on Expo (9 UIs). Makefile: `make admin-mobile`.

### supplier-mobile Expo shell — 2026-07-25

- `apps/supplier-mobile`: Expo restock shell (search, +10/+50). Completes Stage 1 role Expo set.
- Makefile: `make supplier-mobile`.

### support-mobile Expo shell — 2026-07-25

- `apps/support-mobile`: Expo CS tools (recent orders, lookup, cancel, refund, advice, events).
- Makefile: `make support-mobile`.

### manager-mobile Expo shell — 2026-07-25

- `apps/manager-mobile`: Expo store control (status filter, cancel, events, RETURNED, restock).
- Makefile: `make manager-mobile`.

### partner-mobile + demo fail→return path — 2026-07-25

- `apps/partner-mobile`: Expo store ops (accept, assign walk, restock +10).
- `pnpm demo:e2e`: second order fail-delivery → RETURNED asserts stock restore.

### kitchen-mobile + RETURNED ACL/UI — 2026-07-25

- `apps/kitchen-mobile`: Expo prep board (accept → prep → packed; focus open filter).
- Rider/manager ACL: `RETURNED` + `RE_ATTEMPT` after failed delivery (unlocks stock release path).
- rider-web, delivery-mobile, manager-web: Returned action (and re-attempt on rider-web).

### picker-mobile + RETURNED stock release — 2026-07-25

- `apps/picker-mobile`: Expo picker shell (JWT paste, store queue, STORE_ACCEPTED → PICKING → PACKED).
- Makefile: `make picker-mobile`.
- Order `RETURNED` → `releaseLines` (HARD→AVAILABLE); failed-delivery path no longer leaks reserve.

### delivery-mobile + reserve-on-create safety — 2026-07-25

- `apps/delivery-mobile`: Expo rider shell (JWT paste, list orders, pickup → transit → deliver/fail).
- Workspace + Makefile: `make delivery-mobile` / `pnpm --filter @faltu/delivery-mobile start`.
- Order create: compensating `releaseLines` if DB create fails after HARD reserve (no stock leak).
- Buyer web/mobile: product search via `?q=` (`listStoreProducts`).

### demo:e2e + buyer-mobile Expo shell — 2026-07-25

- `pnpm demo:e2e` / `make demo-e2e`: full order lifecycle API smoke (HMAC webhook).
- `apps/buyer-mobile`: Expo Stage 1 shell (JWT paste, catalog, buy); optional expo deps.


### supplier-web — 2026-07-25

- **supplier-web** (:5181): catalog search + restock +10/+50 for JWT store.
- Vite fleet complete for all Stage 1 roles (9 UIs, :5173–:5181).


### kitchen-web + manager-web — 2026-07-25

- **kitchen-web** (:5179): accept → prep → packed.
- **manager-web** (:5180): cancel, events, restock, status filter.
- CORS + Makefile :5173–:5180.


### picker-web + rider-web — 2026-07-25

- **picker-web** (:5177): start picking / mark packed for store queue.
- **rider-web** (:5178): pick up → transit → deliver / failed.
- CORS + Makefile cover :5173–:5178.


### partner-web + support-web — 2026-07-25

- **partner-web** (:5175): store orders accept/assign, restock +10.
- **support-web** (:5176): order lookup, events, cancel, refund advice/refund.
- CORS defaults include :5175–:5176; Makefile targets.


### CORS multi-origin + admin-web + Razorpay webhook body — 2026-07-25

- `CORS_ORIGINS` + `getCorsOrigins()` for Vite UIs (:5173 / :5174).
- Webhook body: Stage 1 flat **or** Razorpay-like `payload.payment.entity` + `notes.paymentId`.
- **`apps/admin-web`**: ops SPA (orders, cancel, advance, refund).


### Webhook HMAC + buyer-web + /me /stores — 2026-07-25

- Webhook auth: `x-webhook-secret` **or** `x-razorpay-signature` (HMAC-SHA256 raw body).
- `GET /me`, `GET /stores`; raw body capture for signature verify.
- **`apps/buyer-web`**: minimal Vite SPA (paste JWT → stores/products → buy).


### Supplier restock + payment list/search — 2026-07-25

- Role `supplier` (storeId): restock; supplier-app helpers.
- `GET /payments` (+ `?status=`) admin/support; `GET /payments/:id/refund-advice`.
- Store products: `?q=` and `?category=` filters.


### Support agent refund path — 2026-07-25

- Role `support`: global order access; cancel + REFUNDED transitions.
- `GET /payments/by-order/:orderId`, `POST /payments/:id/refund` (ledger only).
- Monolith `onRefunded` → cancel if allowed then order REFUNDED.
- support-agent-app: cancelAndRefund helpers; seed + mint-token support.


### Order events + kitchen/manager roles — 2026-07-25

- **GET /orders/:id/events** audit trail; **GET /orders?status=**; **GET /stores/:id**.
- Roles: `kitchen`, `manager` (seed + mint-token); manager may restock.
- Apps: kitchen accept/prep; manager cancel/inventory; buyer listProducts/getStore.


### Picker/rider roles + store products — 2026-07-25

- **Roles:** `picker` / `rider` with storeId; transition ACL + store order list.
- **Catalog:** `GET /stores/:storeId/products` on monolith (read-only).
- **Apps:** delivery-app pickUp/transit/deliver; picker-packer startPicking/markPacked + listProducts.
- **Seed + mint-token:** picker, rider.


### Partner restock + store order access — 2026-07-25

- **Inventory:** `POST /inventory/:storeId/:productId/restock` (admin or partner `storeId` claim).
- **Orders:** partner lists store orders; may advance STORE_ACCEPTED…ASSIGNED for own store.
- **Seed:** partner user; `pnpm mint-token partner`.
- **partner-app:** restock, listStoreInventory, acceptOrder.


### Admin ops + store inventory list — 2026-07-25

- **Orders:** buyers may only PATCH to CANCELLED; admins any legal edge; admin list-all when no `buyerId`.
- **Inventory:** `GET /inventory/:storeId`; level includes `consumed`.
- **admin-app:** `forceCancel`, `advanceToDelivered`, `listStoreInventory`.
- **Integration:** optional lifecycle test (skip if server down).


### Consume + payment webhook + checkout amount optional — 2026-07-25

- **Inventory:** `consume` / `consumeLines` (HARD → CONSUMED) on order **DELIVERED**.
- **Payment:** `POST /payments/webhook` with `x-webhook-secret` (`PAYMENT_WEBHOOK_SECRET`); checkout `amountPaisa`/`provider` optional (amount from order).
- **api-client:** checkout opts + `confirmPaymentWebhook`; **buyer-app** `placeAndPay` happy path.


### Stage 1 order lifecycle wiring — 2026-07-25

- **Inventory:** `release` / `releaseLines` (HARD → AVAILABLE), exported.
- **Order cancel:** injects `releaseLines` on `CANCELLED`; `advanceToPaymentConfirmed` helper.
- **Payment:** `createPaymentRoutes` deps — checkout validates order owner + `amountPaisa === totalPaisa`; confirm advances order CREATED→PENDING_PAYMENT→PAYMENT_CONFIRMED; duplicate checkout → 409.
- Monolith composition root wires reserve/release + payment↔order without cross-module package deps.


### Order create HARD-reserve — 2026-07-25

- Monolith: `createOrderRoutes({ reserveLines })` — stock reserved before order insert.
- Inventory: `reserveLines` all-or-nothing multi-line; exported from package index.
- Order: optional `CreateOrderDeps.reserveLines` (no sibling-module dependency).
- **409** `CONFLICT` / details `INSUFFICIENT_STOCK` when stock short.
- Utils: `conflict()` helper.


### Order price integrity + inventory reserve upsert — 2026-07-25

- **Order create:** unknown product or product not in `storeId` → **400** `BAD_REQUEST` (no longer prices at 0 / FK 500).
- **Inventory reserve:** HARD slot via **upsert** on `(storeId, productId, status)` so a second reserve increments instead of unique-violation fail.
- Tests + module/API docs synced.


### Monorepo workspace integrity — 2026-07-25

- **`pnpm check:workspace`** (`docs/scripts/check-workspace.mjs`): naming, private/module, exports→dist, client→api-client, no cross-module deps.
- **`pnpm check:monorepo`** / `pnpm eco monorepo`: workspace + api-contract + env-docs + docs.
- **`verify` / gate** runs workspace check; `check:docs` includes section 11.
- **Makefile** `clean` covers client app `dist`/node_modules; `eco status` runs integrity first.

### Client app shells + api-client — 2026-07-25

- **`@faltu/api-client`:** Stage 1 fetch client (`/health`, orders, payments, inventory).
- **12 app packages:** `buyer`, `delivery`, `picker-packer`, `partner`, `rider-onboarding`, `supplier`,
  `supplier-onboarding`, `admin`, `manager`, `support-agent`, `kitchen`, `ad-platform` — each exports
  `createApp()` with role/screens/capabilities + `bootstrap()`; unit tests included.
- **Not included:** Expo / Vite UI runtimes (ADR-032 still Stage 2 for full RN host).
- Docs: IMPLEMENTATION_STATUS, APP_ARCHITECTURE, APP_INTERNALS, per-app specs → **Partial**.

### Module documentation excellence — 2026-07-25

- **Standard:** `docs/standards/module-documentation.md` — **WerOne-specific** (modular monolith, paisa, no bus, no /v1, no cross-module imports).
- **Module refs:** `docs/modules/{order,payment,inventory,utils,db,types}.md` + index with Stage 1 composition path.
- Package READMEs point at module docs; BACKEND_CANONICAL / MONOREPO / docs hub linked.

### Docs + monorepo polish — 2026-07-25

- **AuthZ fix:** `PATCH /orders/:id/status` requires owner or admin (aligned with get); docs updated (API, AUTHORIZATION, SECURITY).
- **STAGE1_READING_LIST.md:** day-0/1/2 short path for new engineers.
- **Monorepo DX:** `pnpm gate` / `build:packages`; Makefile clean paths for `apps/backend` + `packages/modules`; setup uses `db:push`/`db:seed` scripts; root README Stage 1 table; MONOREPO dependency graph + commands.

### Documentation gap closure + refinement — 2026-07-25

- **Ops SSOT:** `ON_CALL`, `RELEASE_PROCESS`, `CI_CD_ARCHITECTURE`, `DATA_MIGRATION`, `TROUBLESHOOTING`, `BACKUP_RESTORE`.
- **Security digests:** `AUTHENTICATION`, `AUTHORIZATION`, `PRIVACY`, `COMPLIANCE_MATRIX`, `SECRETS_MANAGEMENT`; root `SECURITY.md` (disclosure), `LICENSE`, `CODE_OF_CONDUCT.md`, `GOVERNANCE.md`.
- **Quality:** `TEST_CATALOG`, `ERROR_HANDLING`, `PERFORMANCE_BUDGET`, `DEPENDENCY_MANAGEMENT`, `WEBHOOKS_REFERENCE`, `NAMING`, `EXTERNAL_INTEGRATIONS`.
- **Client/planned:** `apps/APP_INTERNALS`, `FRONTEND_ARCHITECTURE`, `ACCESSIBILITY`, `LOCALIZATION`, `NOTIFICATIONS`, `NETWORK_ARCHITECTURE`, `CONTAINER_ARCHITECTURE`, `SUPPORT_PLAYBOOK`.
- **Observability hub:** `OBSERVABILITY.md` (Stage 1 Pino/health vs Planned metrics/traces).
- **ADR hygiene:** supersede 003→033, 016→030, 017→029; DISPATCH_SCORING_V2 relationship clarified.
- **Nav:** `docs/README.md` Browse by intent (Live / Operate / Secure / Planned); engineering-review under `audit/` with root stubs.
- **Refine:** normalize Planned headers on content-moderation/MCP/ops-dashboard; Stage 1 CONTRIBUTING blast radius; SECURITY digests; trailing whitespace clean; Mermaid on order/payment Stage 1 flows.

### Documentation excellence + API realignment (Stage 1) — 2026-07-24

- **Framework:** `docs/standards/documentation-excellence.md` — enterprise documentation excellence (mission,
  principles, IA, lifecycle, definition of done). Checklist in `documentation-quality.md`; index in `standards/README.md`.
- **API contract truth:** `docs/API.md` and `docs/openapi.yml` document only implemented monolith routes
  with accurate auth, error envelope, and examples.
- **Discovery:** Monolith serves `GET /openapi.json` and `GET /openapi.yaml` (spec files bundled in Docker image).
- **Payment confirm:** Invalid body returns `400 VALIDATION_ERROR` via shared `validate` middleware (not 500).
- **API standard / matrix / sync check:** `api-documentation.md`, Stage 1 matrix, `pnpm check:api-contract` in gate.
- **Truth hierarchy:** IMPLEMENTATION_STATUS → API → BACKEND_CANONICAL → ARCHITECTURE.
- **Status banners:** Broad pass across ops, product, domain, and `docs/apps/*` specs (Implemented / Partial / Planned).
- **RUNBOOK:** Stage 1 incident playbooks (no fake `/v1` dispatch/webhook curls); health command table repaired.
- **OpenAPI runtime:** `GET /openapi.json` / `/openapi.yaml`; payment confirm validation → 400.
- **ROADMAP:** Removed false “zero code” claim; points at IMPLEMENTATION_STATUS.
- **Status guardrail:** `pnpm check:docs` fails if primary docs lack `**Status:**` in the first 40 lines.
- **Docs hygiene:** Stripped trailing whitespace across `docs/**/*.md`; ADR date check accepts `**Date:**` (template field)
  so historical ADRs no longer WARN; `pnpm check:docs` is WARN=0 clean.
- **CI:** `.github/workflows/ci.yml` runs `pnpm check:api-contract` and `pnpm check:docs` on the gate job; integration job
  uses Node 24 + builds monolith before start.
- **README:** Stage 1 curl/auth/FAQ/code-standards aligned (no live `/v1/orders` examples; error envelope accurate).
- **Seed ↔ API examples:** `packages/db/prisma/seed-ids.ts` + seed creates buyer/admin/store/product/inventory with
  fixed valid UUID v4s; API.md, openapi, and README examples use the same IDs (Amul Butter 4500 paisa; stock 42/3).
- **Excellence loop:** `docs/ONBOARDING.md`; continuous-improvement section in documentation-excellence; husky pre-push =
  `pnpm verify`; ECOSYSTEM/DECISIONS/TESTING/SECURITY/ARCHITECTURE drift cleaned for Stage 1.
- **Monorepo refine:** Package `exports` → `dist` for utils/modules/db/types; `pnpm verify` script; husky pre-push matches gate;
  WS gateway `GET /health` on HTTP server; docker-compose WS healthcheck uses `/health`; SETUP/ARCHITECTURE module count fixed
  (3 live modules); `docs/MONOREPO.md` workspace map; `eco dev` builds packages first.
- **App specs:** Stage 1 path-mapping callout on all `docs/apps/*` (`/v1` = target; live = unversioned mounts).
- **Engineering review v2:** Marked Historical with supersession table vs 2026-07-24 Stage 1.

### Round 8 — Engineering Audit & Platform Hardening (2026-07-22)

- **Database:** Added composite indexes, connection pooling hint, removed RefundContext dependency
  from Payment module. Switched to Prisma Migrate (ADR-044). Order pricing moved to service layer
  with `totalPaisa` computed from product prices at creation.
- **Security:** Payment confirm endpoint now requires authentication + ownership validation. Added
  Redis-backed rate limiting (express-rate-limit + rate-limit-redis). JSON body limited to 1mb.
  Helmet and strict CORS origin enforced. Auth util consolidated from `jsonwebtoken` → `jose`
  (single JWT library).
- **Business logic:** All 8 module routes consistently use `requireAuth` + `validate` middleware.
  Health check depth expanded to probe database and Redis connectivity with degraded status (503).
- **Infrastructure:** Docker Compose services now have CPU/memory resource limits. Monolith
  environment variables tightened (removed unused `REDPANDA_BROKERS`, `KAFKA_BROKER`,
  `REDIS_FALLBACK_URL`, `WS_GATEWAY_URL`).
- **CI/CD:** Added deploy workflow (GHCR push for monolith + ws-gateway). PR/issue templates and
  CODEOWNERS file added. OpenAPI specification at `docs/openapi.yml`.
- **DX:** VS Code workspace settings (flat config, prettier, search exclusions).
- **Dependencies:** Removed `pino-http`, `jsonwebtoken`, `jose` (from monolith), `@types/jsonwebtoken`
  (from auth util). Added `rate-limit-redis`.
- **Quality:** `@faltu/utils/auth` now exports `signToken` helper. Auth middleware converted to
  async (jose API). Intentionally unused `@faltu/types` dependency retained for future shared types.

### Round 7 — App Ecosystem Expansion & Rider Economics (2026-07-19)

- **New app: rider-onboarding-app** — dedicated mobile app for rider KYC, document upload (DigiLocker), liveness
  detection, training videos, background verification. Separated from delivery-app to keep mission-critical delivery
  surface lean.
- **Archived: dark-store-app.md** — moved to docs/archive/. Fully deprecated; functionality split into
  picker-packer-app + kitchen-app since Round 5.
- **New: BNPL/Pay Later** — added to buyer-app.md Phase 4. LazyPay/Simpl/ZestMoney integration for orders >₹499.
  Drives AOV +20-30% (Zepto Pay Later, Grab Cash Loan pattern).
- **New: Fleet Ops Console** — added to admin-app.md Phase 2. Dedicated Eagle Eye Pro view for shift supervisors.
  Dual-monitor layout, batch rider ops, historical playback.
- **New: Rider Economics & Retention** — added to delivery-app.md Phase 2. Last-order-near-home routing, transparent
  earnings projection, earnings floor, fatigue management, peer benchmarking. Addresses 35% annual rider churn.
- **New: Restaurant Food Delivery Marketplace** — added to ROADMAP.md as Phase 7 (2028+). Swiggy/Zomato competitor
  analysis, build order, decision gates.
- **PRD.md actor list expanded** — from 5 actors (Buyer, Rider, Picker/Chef, Partner, Admin) to 10 (adding Packer,
  Chef, Manager, Support Agent, Supplier). All 10 roles now canonical.
- **PRD.md text update** — "all 11 apps (10 active + 1 archived)" consistency fix.
- **APP_ARCHITECTURE.md updated** — 11 active apps count, rider-onboarding-app in mobile table, dark-store-app
  refs updated.
- **CONTEXT.md apps table updated** — rider-onboarding-app added, dark-store-app marked archived.
- **ROADMAP.md Phase 4 intro** — BNPL, Fleet Ops, Rider Onboarding, rider economics noted as new additions.

### Round 6 — Phase Priority Correction & Ecosystem Alignment (2026-07-19)

- **Key corrections from deep research:**
  - Private labels identified as #1 profitability lever (40-60% margins) → Phase 3 CRITICAL
  - Retail Media identified as #1 revenue lever (₹4,900 Cr market, 15% Blinkit revenue) → Phase 3
  - Subscriptions de-prioritized to Phase 5 (Blinkit leads without one; Zepto killed 2 of 3 models)
  - MCP Consumer Gateway pulled forward to Phase 4 (protocol convergence, 97M+ SDK downloads)
  - Voice Commerce deferred (Hinglish STT complexity, not table-stakes)
  - ONDC deferred to Phase 5+ (only 22% seller activation)
- **New docs:** ECOSYSTEM_FUTURE_PROOF.md (refined build order), docs/apps/supplier-app.md, docs/apps/ad-platform.md
- **Renames:** restaurant-partner-app → partner-app (canonical name for all partner types)
- **Phase reconciliation:** ROADMAP, PRD, ECOSYSTEM_FUTURE_PROOF aligned on phase numbering (Phase 1-6 + 2.5 + 3.5)
- **New phase:** Identity Platform (Phase 3.5) — passkeys, BFF, DPoP, SCIM, Session Manager, Security Center, ReBAC
- **Stale docs archived:** SEARCH_ARCHITECTURE_SPLIT.md, ELASTICSEARCH_MIGRATION.md, SCYLLADB_MIGRATION.md

### Documentation Enhancements (2026-07-18)

- **Root `README.md`** — Production-quality 25-section landing page with Mermaid diagrams, collapsible FAQ, and full
  cross-reference index
- **ADR Template** — New `docs/adr/TEMPLATE.md` with structured Context/Decision/Consequences/Migration Plan sections
- **`ROADMAP.md`** — Added Mermaid Gantt chart for visual timeline overview
- **`FAILURE_MODES.md`** — Added severity classification Mermaid diagram and severity summary table
- **`SETUP.md`** — Added quick-reference card for "zero to running" in 5 commands
- **Cross-reference consistency** — All doc links verified and standardized to `docs/` relative paths

### Round 5 — Enterprise Domain Reorganization (2026-07-17)

**Added 11 services:** Delivery Matching, Serviceability, Cart, Recommendations, B2B Supply Chain, Quick Commerce, Fraud
Detection, State Machine, User, Dynamic Pricing, Ratings. **Architecture upgrades:** Typesense over Elasticsearch, Qwen2
semantic search, ScyllaDB time-series, Redpanda event bus, Kuma service mesh, WebSocket 5-layer sync stack,
LLM-augmented features (search, fraud, recs). **New docs:** SEARCH_ARCHITECTURE.md, DELIVERY_MATCHING.md,
SERVICEABILITY.md, DYNAMIC_PRICING.md, ECOSYSTEM_SERVICES.md, SCYLLADB_MIGRATION.md, ELASTICSEARCH_MIGRATION.md.
**ADR-015 through ADR-020** — Modular Monolith First, Redpanda, Typesense, Kuma, LLM Features, 5-Layer Sync Stack.

### Round 4 — Services Split & Operational Services (2026-07-17)

**Added 3 services:** Picker (:3011), Inventory (:3012), Location Ingestion (:3013). **Architecture changes:**
Catalog/Inventory split, Multi-PSP payment (Razorpay/PhonePe/Stripe), Temporal saga orchestration, formal order state
machine. **New docs:** PAYMENT_ARCHITECTURE.md, DARK_STORE_OPS.md, COST_OPTIMIZATION.md, GEO_INDEXING.md,
SAGA_PATTERNS.md, ORDER_STATE_MACHINE.md. **Removed obsolete docs** — 10 stale/duplicate docs archived.

### Round 3 — Streaming & MCP Infrastructure (2026-07-15)

**New packages:** `@faltu/streaming-sql` (Postgres LISTEN/NOTIFY), `@faltu/ops-mcp-server` (AI-assisted ops). **New
service:** Search (:3010) — Typesense + Qwen2 hybrid search. **New docs:** MCP_OPS_SERVER.md, DISPATCH_SCORING_V2.md,
SEARCH_ARCHITECTURE_SPLIT.md, REALTIME_OPS_DASHBOARD.md.

### Round 2 — Architecture Violation Fixes (2026-07-12)

7 violations fixed: shared DB monolith → scoped Prisma clients, dispatch direct DB access → HTTP API, payout bypassing
state machine, API Gateway Pub/Sub deprecation, in-memory location streams → Redis persistence, notification push
delivery, TOCTOU rider assignment. **All 9 domain services** restructured into 5-file layering pattern.

### Added

- Modular monolith first strategy, Typesense + OpenSearch + Qwen2 hybrid search, Redpanda event bus, Kuma service mesh,
  LLM-powered features (3 tiers).
- `docs/SEARCH_ARCHITECTURE.md` — Typesense + OpenSearch + Qwen2 hybrid search architecture.
- ADR-015 through ADR-020 in `docs/DECISIONS.md`.
- `docs/BACKEND_CANONICAL.md` — single backend tree law.
- `docs/API_CONTRACT_MATRIX.md` + `pnpm eco contract-matrix`.
- `docs/adr/011-payment-webhook-idempotency.md`, `013-service-layering-pattern.md`, `014-deterministic-eta.md`.
- `UI_UX_SYSTEM.md`, `SLA_SLO.md`, `DISPATCH_ENGINE.md`, `INVENTORY_SYSTEM.md`.

### Changed

- `docs/ARCHITECTURE.md` — Consolidated Round sections, updated for 22-service 3-domain architecture.
- `docs/ARCHITECTURE.md`, `docs/SERVICEABILITY.md`, `docs/GEO_INDEXING.md`, `docs/COST_OPTIMIZATION.md` — Kafka →
  Redpanda references.
- `docs/SEARCH_ARCHITECTURE_SPLIT.md` — Updated for Typesense + semantic hybrid search.
- `docs/ELASTICSEARCH_MIGRATION.md` — Repurposed for Typesense/OpenSearch migration.
- `docs/ROADMAP.md` — Kafka Integration → Redpanda Integration.
- Response format consolidated (`@faltu/utils`), ETA engine (WeightedEnsemble), service-config cleanup, ws-client hooks
  wired.
- Gate core filter includes `payment` + `api-gateway`.

### Removed

- **Root `services/**` tree** — dual-home agent trap eliminated. Canonical: `apps/backend/*`. Recovery:
  `docs/archive/services-legacy-inventory-2026-07-09.md`.
- **Dead packages:** `packages/firebase-admin`, `packages/telemetry`.
- **Dead modules:** `EventBus.ts`, `WebSocketClient.ts`, `ETAService.ts`, `api-client/src/api.ts`.
- **Obsolete docs (10)** — archived from working tree.

### Fixed

- Integer paisa migration for all financial paths.
- Redundant `any` types removed from `buyer-app`.
- Nested transaction isolation + SLA timer bugs in order service.

## [1.2.0] - 2026-04-20

### Added

- `EagleEye` telemetry for real-time demand clustering.
- `InventoryAnalyzer` for automated replenishment requests.
- `Resilience` package for structured logging and circuit breaking.

### Changed

- Migrated `dark-store` app to use `@faltu/api` RTK Query hooks.
- Refactored `CatalogService` for better inventory sync performance.

## [1.1.0] - 2026-03-15

### Added

- Razorpay PaymentProvider integration.
- Automated SLA monitoring for order acceptance.

## [1.0.0] - 2026-02-01

- Initial MVP Launch.
- Basic Catalog, Order, and Payment services.
- Buyer and Rider mobile apps.
