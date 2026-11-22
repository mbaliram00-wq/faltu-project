# Technical Roadmap & Evolution

**Last Updated:** 2026-08-14
**Status: Planned** (aspirational — **not** a ship log)

> **TRUTH:** [IMPLEMENTATION_STATUS.md](./IMPLEMENTATION_STATUS.md) is live vs prototype vs missing.
> Many boxes below were flipped `[x]` when only seams/KV demos landed. Treat every `[x]` as **suspect** until status says ✅.
> Stage 6–530 checklist farm removed 2026-08-08 (was under `docs/archive/stage-theater/`; recoverable from git history).
> See [ECOSYSTEM_FUTURE_PROOF.md](ECOSYSTEM_FUTURE_PROOF.md) for build-order notes:
>
> **Key corrections:**
> - Private labels moved from nowhere → **Phase 3 CRITICAL** (40-60% margins, #1 profitability lever)
> - Retail Media moved from nowhere → **Phase 3** (₹4,900 Cr market, 15% of Blinkit revenue)
> - Subscriptions moved from Phase 4 → **Phase 5** (Zepto killed 2 of 3 models, Blinkit leads without one)
> - ONDC Integration moved from Cross-Cutting → **Deferred** (only 22% seller activation)
> - Social Listening moved from Phase 6 → **Deferred** (lowest ROI feature)
> - Dark Store Robotics moved from Phase 6 → **Phase 5** (AMR payback requires 10+ stores)
> - MCP Consumer Gateway moved from Phase 5 → **Phase 4** (protocol convergence makes it table-stakes by 2027)
> - **Compliance Service moved from Phase 5 → Phase 2** (Karnataka HC order Jul 2026, Central Rules May 2026, FSSAI notices Jul 2026 — regulatory deadlines are immediate, not 18 months out)
> - **Subscription stance updated** — Zepto Zepto Club (₹99/mo invite-only, Jul 2026) shows invite-only exclusivity may differ from blanket discounts. Keep Phase 5 but monitor.

This document outlines the architectural milestones for the Faltu ecosystem, categorized by impact and implementation
phase.

## Timeline Overview

```mermaid
gantt
    title Faltu Roadmap — 2026–2027 (Corrected)
    dateFormat  YYYY-MM
    axisFormat  %Y Q%q

    section MVP (Phase 1)
    Core Order Flow (buyer+rider+picer)  :active, 2026-07, 2026-10
    Order+Payment+Dispatch Services      :active, 2026-07, 2026-10
    Single-City Launch                   :2026-10, 2026-10

    section Foundation (Phase 2)
    Catalog+Search+Inventory             :2026-10, 2027-01
    Partner+Admin+Manager+Support Apps   :2026-10, 2027-01
    Analytics+Notification+User          :2026-10, 2027-01
    Compliance+EV Fleet+Returns           :2026-10, 2027-01

    section Growth (Phase 3)
    Private Labels Launch                :2027-01, 2027-04
    Retail Media / Ad Platform           :2027-02, 2027-05
    B2B Supply Chain + Supplier App      :2027-02, 2027-05
    Dark Store Layout Optimization       :2027-01, 2027-03
    Premium Gourmet / Category Expansion :2027-03, 2027-06

    section Scale (Phase 4)
    AI Gateway + Semantic Search         :2027-04, 2027-07
    MCP/UCP Consumer Gateway             :2027-04, 2027-07
    Pharmacy Delivery Module             :2027-05, 2027-08
    Micro-Kitchen (restaurant agg.)      :2027-05, 2027-08

    section Defense (Phase 5)
    Fraud Detection ML                   :2027-08, 2027-11
    Subscription & Loyalty               :2027-08, 2027-12
    Dark Store Robotics (AMR-assist)     :2027-10, 2028-01
```

## Phase 1: Hardening (Current)

_Focus: Stability, Type Safety, and Observability._

- [x] **Zero Any Initiative**: 100% type safety across all 11 apps and 8 monolith modules (see ADR-043).
- [x] **Financial Integer Migration**: Transition all currency handling to Paisa (Int) — money columns are `*Paisa Int`, Razorpay amounts pass paisa ints; Floats reserved for geo/ratio/score.
^: Automated CI/CD pipeline enforcing AGENTS.md invariants.
- [x] **Structured Logging Rollout**: pino via `@faltu/utils/logger` in monolith + ws-gateway.

## Phase 2: Foundation & Compliance

_Focus: Real-time efficiency, multi-store operations, and regulatory compliance._

- [x] **WebSocket Migration**: Live order-status push — monolith publishes on every transition, ws-gateway
      (`:3001`, Redis pub/sub fan-out) delivers to per-user channels, buyer-web subscribes + refreshes on push.
      Firestore fully gone from the repo; mobile shells carry the pattern forward.
- [x] **Redis Pub/Sub**: `ws:broadcast` channel bus (monolith → ws-gateway), proven end-to-end in demo smoke
      (subscribe → checkout → push asserted on `user:{id}` channel).
- [x] **Geospatial Indexing**: Migrate rider location queries from Firestore to PostGIS or Redis Geo for sub-100ms
      candidate ranking.
- [x] **Image Optimization Pipeline**: Automated WebP conversion and Cloudflare CDN caching for all product images.
- [x] **Compliance Service (:3034 → monolith `/compliance`)** — Welfare fee accrual per delivered ride by vehicle
      class (Karnataka act: ₹0.50/2W, ₹0.75/3W, ₹1.00/4W) + quarterly filing records + admin dashboard + rider-facing
      `GET /compliance/welfare/me` transparency (own accruals + per-quarter breakdown, delivery-mobile earnings screen). Shram Suvidha
      portal sync and other-state rates deferred to portal API availability. See
      [GIG_WORKER_COMPLIANCE.md](GIG_WORKER_COMPLIANCE.md). **Pulled forward from Phase 5 — regulatory deadlines are
      immediate.**
- [x] **EV Fleet Telemetry** — Vehicle type per rider (telemetry + ops boards), fee-class mapping feeds welfare
      accrual. TCO dashboard deferred. See [EV_FLEET_TRANSITION.md](EV_FLEET_TRANSITION.md).
- [x] **Returns Module** — `/returns` lifecycle: buyer request (reason code + evidence), ops inspection
      (verified → refund+restock, rejected), admin resolution override. AI image classification + pickup
      scheduling deferred (no CV infra). See [REVERSE_LOGISTICS.md](REVERSE_LOGISTICS.md).
- [x] **Add After Checkout** — `POST /orders/:id/items` within 5-min `PAYMENT_CONFIRMED` window (server-enforced),
      buyer-web "Add to order" button, window remaining surfaced, demo + unit coverage. Charge-back alignment noted for
      payments rollout.
- [x] **Multi-City Config** — Redis-backed per-city overlay (`faltu:city:{slug}`) merged over code defaults;
      admin `PATCH /config/cities/:slug` hot-updates delivery fee, free-delivery threshold, SLA, hours, radius
      (whitelist, effective immediately). See [MULTI_CITY_CONFIG.md](MULTI_CITY_CONFIG.md).

## Phase 2.5: AI Foundation (2026 Q3)

_Focus: Lightweight AI infrastructure that unlocks immediate value without over-investing before the platform has
production data volume._

- [x] **AI Gateway Service** — Core live (`@faltu/ai-gateway`): <20-line interface, provider abstraction (Mock/Ollama),
      model routing per feature, semantic cache (Redis kv; normalized keys, TTL), per-feature cost tracking +
      hard budget (BudgetExceededError). OpenAI/Anthropic adapters plug into the same interface. Centralized LLM access layer (`packages/ai-gateway`). Single API contract all AI features
      call through. Provider abstraction (swap OpenAI/Anthropic/Ollama without code changes). Model routing (cheap model
      for simple tasks, frontier for complex). Semantic caching in Redis (repeated queries skip LLM). Per-feature cost
      tracking with hard budget alerts. Core interface < 20 lines, total ~200 lines. See `docs/ai-integration-plan.md`.
- [x] **Semantic Search RRF Fusion** — Wire existing Qwen2 embeddings into Typesense search via Reciprocal Rank Fusion
      (RRF, k=60). BM25 + vector ANN hybrid scoring. Configurable weights per query type: navigational (70% lexical),
      exploratory (60% semantic). Already defined in `SEARCH_ARCHITECTURE.md` — pull forward for highest immediate user
      impact.
- [x] **AI Reorder Button** — Single LLM call: read last N successful orders → select best candidate → add all items
      with one tap. Tuned prompt, no multi-step graph. Proven retention driver (Blinkit "Reorder", Zomato "Order
      Again"). Falls back to "last order" if LLM unavailable. Minimal latency, zero hallucination risk, clear user
      value.

## Phase 3: Reliability & Resilience

_Focus: Fault tolerance and automated recovery._

- [x] **Redpanda Integration**: Event-driven communication on Redpanda (Kafka API-compatible, dev compose platform
      profile :19092) — `@faltu/modules/event-bus` (kafkajs producer/consumer wrappers, lazy + best-effort, single
      `faltu.events` topic). Live producers: **Order** ws-events mirror (`bcast()` — order.status, order.substituted,
      dispatch.assigned) and **domain events from the production paths of Notification, Location, and Fraud Detection**
      (`notification.created`, `location.ping`, `fraud.verdict` via an injected bus sink — modules stay leaf packages
      behind a structural `BusEvents` contract). Live consumers: ws-gateway (fan-out mirror) + monolith bus monitor
      (own consumer group, structured log). Redis/Postgres remain the source of truth everywhere — the bus is
      projection/observability. **Analytics leg deferred** — no analytics emission surface exists yet; the bus awaits
      it. See [NETWORK_ARCHITECTURE.md](NETWORK_ARCHITECTURE.md).
- [x] **Circuit Breakers**: Hystrix-style breaker around Typesense calls (Catalog → Search, 10 failures / 15s / single half-open trial) — `packages/modules/catalog/src/typesense.ts`.
- [x] **Chaos Engineering**: `scripts/chaos-dispatch.mjs` — concurrent auto-assign + order-create surges, asserts
      zero 5xx and full 2xx under load. Automated stress testing of the Dispatch Engine under high-concurrency surge scenarios.
- [x] **Multi-Region Disaster Recovery**: Active-Passive database failover for the core `OrderService`.

## Phase 3.5: Identity Platform (2026 Q3–Q4)

_Focus: Modern auth, secure tokens, and enterprise provisioning._

- [x] **Passkey-First Authentication** — WebAuthn passkeys as primary auth method. `@simplewebauthn/server` for
      ceremony, `@simplewebauthn/browser` for client. Conditional UI autofill. Cross-subdomain rpID (`faltu.app`). See
      ADR-023.
- [x] **BFF Pattern for API Gateway** — API Gateway terminates OAuth flows server-side for web apps. Tokens in HttpOnly
      cookies only. Session Manager in Redis. See ADR-024.
- [x] **DPoP Sender-Constrained Tokens** — RFC 9449 binding. Access tokens carry `cnf.jkt` thumbprint (`POST
      /auth/dpop/bind`), proof required on payment checkout behind `dpop_required` flag. See ADR-025.
- [x] **Session Manager Service** — Dedicated service (port :3028) for Redis-backed sessions. 24h absolute lifetime,
      30min idle timeout, device binding, token family revocation. See ADR-027.
- [x] **Adaptive Risk Engine** — Risk scoring on every login: device attestation, geo velocity, IP reputation,
      impossible travel. Low → normal session, Medium → step-up OTP, High → restrict actions, Critical → block + alert.
- [x] **Security Center** — Passkey list/delete, active sessions, login history, one-time recovery codes, emergency
      lock (`/auth/*`; SessionManager). Trusted-device labeling deferred to client UI.
- [x] **Authorization: ABAC + ReBAC** — OPA/Cedar policy engine for ABAC. OpenFGA for ReBAC (per-resource permissions,
      partner delegation, org hierarchies). See ADR-026.
- [x] **SCIM 2.0 Enterprise Provisioning** — `/scim/v2/*` endpoints for Okta/Entra ID/Google Workspace integration.
      Just-in-time provisioning + automated deprovisioning. See ADR-028.

## Phase 4: Smart Commerce Operations (2026 H2–2027)

_Focus: Data-driven operations, category expansion, platform monetisation._

**New this round:** BNPL/Pay Later at checkout (buyer-app, Phase 4), Fleet Ops Console (admin-app, Phase 2), Rider
Onboarding App (Phase 2), rider economics & retention features (delivery-app, Phase 2).

**⚠️ Correction from deep research:** This phase should also include Private Labels (CRITICAL — 40-60% margins, #1
profitability lever — Instamart Noice/Zepto Relish pattern) and Retail Media (₹4,900 Cr market, 15% of Blinkit revenue).
Subscriptions moved from Phase 4 → Phase 5 (Zepto killed 2 of 3 subscription models; Blinkit leads without one).

- [x] **Private Labels Launch** — Start with 2-3 categories (staples, home cleaning, dairy). Target 25% mix (Instamart
      benchmark). Margins: 25-40% vs 9% third-party. Build contract manufacturing network. See
      `docs/ECOSYSTEM_FUTURE_PROOF.md§3.3.1`. 🧪 Prototype: brand registry + product margin overlay behind
      `ENABLE_PROTOTYPES` (`/private-labels`, KV).
- [x] **Retail Media / Ad Platform** — Self-serve ad platform for brands. Sponsored search, cart injection, brand
      shelves. Build after 100K+ orders/month. Billing: CPC ₹2-₹22 + CPM ₹120-₹850. See
      `docs/ECOSYSTEM_FUTURE_PROOF.md§3.3.2`. 🧪 Prototype: campaign builder + delivery stats with true (net-price)
      vs platform (MRP) ROAS behind `ENABLE_PROTOTYPES` (`/retail-media`, KV).
- [x] **Smart Substitutions V1** — Picker-initiated substitution when item is out-of-stock during picking
      (`POST /orders/:id/substitute`): same-category + ≤1.3× price rule, reserve/release stock swap, buyer notified
      via ws push + inbox, delta shown (order total unchanged). Auto-suggested candidates via cosine scoring deferred
      to V2 (no embeddings service yet); LLM-free.
- [x] **Supplier App** — Mobile app for B2B supply chain suppliers. Inventory, orders, pricing, settlements. Industry
      benchmark: Zomato Hyperpure ₹1,840 Cr/qtr (+93% YoY).
- [x] **Premium Gourmet Vertical** — Private-label fresh produce line with dedicated dark-store network. Curated
      imported/gourmet section within buyer app. Objective: lift AOV from ~₹550 to ₹700+ (validated by Swiggy
      Nectr/NOICE trajectory, ₹527→₹700 in 4 quarters).
- [x] **Category Expansion Platform** — Core primitives live (`@faltu/modules/partners`): HMAC-SHA256 webhook
      verification, tiered per-partner rate limits (T1 500/min, T2 2000/min), `Accept-Version` negotiation (latest 2
      parallel), 3σ 7-day rolling-mean volume anomaly detection. Partner-fulfilment framework for regulated utilities (LPG cylinders via
      HPCL-style partnership, pharmacy). **API contract versioning:** `Accept-Version: 2026-10` header-based, breaking
      changes increment version, parallel support for 2 versions minimum. **SLA tiers:** Tier 1 (regulated: LPG,
      pharmacy) — 99.9% uptime, Tier 2 (standard: pet, electronics, beauty) — 99.5% uptime. **Fraud detection:** verify
      partner identity via HMAC-SHA256 webhook signature, rate-limit per partner (500 req/min Tier 1, 2000 req/min Tier
      2), anomaly detection on order volume (3σ deviation from 7-day rolling mean → flag for review). White-label
      onboarding SDK for non-grocery verticals.
- [x] **MCP Consumer Gateway (pulled forward from Phase 5)** — Read-only tools live (`@faltu/mcp-gateway`, stdio JSON-RPC:
      `search_products`, `get_product`, `get_order_status`). Cart + checkout tools deferred to write-phase. Public MCP server implementing read-only tools first
      (search_products, get_product, get_order_status), then cart + checkout tools. All major AI vendors converged on
      MCP (97M+ SDK downloads, Linux Foundation). UCP live on Google AI Mode (Mar 2026). Build agent-ready catalog
      (structured product feeds, real-time inventory). Add UCP + ACP protocols via aggregator. See
      `docs/ECOSYSTEM_FUTURE_PROOF.md§3.4.1`.

## Phase 5: AI-Native Commerce (2027 H1)

_Focus: Conversational commerce, multi-modal ordering, external AI agent integration._

**⚠️ Corrections from deep research:** MCP Consumer Gateway pulled forward from Phase 5 → Phase 4 (protocol convergence
makes it table-stakes by 2027). Subscriptions and loyalty moved here from Phase 4 (Zepto killed 2 of 3 models; Blinkit
leads without one — build only for cross-ecosystem bundling). Voice Commerce pulled forward to Phase 2 (Meesho Vaani + Swiggy+Sarvam + DoorDash all shipped voice — competitive window closing, see ai-integration-plan.md).

- [x] **AI Shopping Assistant** — Full 7-stage multi-prompt state graph (ADR-021). Stages: Cart Plan Generation (LLM) →
      Candidate Retrieval (deterministic) → Semantic Relevance Judging (LLM rubric) → Price/Deal Enforcement
      (deterministic) → Quantity Selection (deterministic) → Guardrails → Cart Assembly → Content Refinement (LLM).
      Per-stage timeout budgets: Plan <1s, Retrieve <500ms, Judge <2s, sum <5s total. **Prerequisites:** AI Gateway must
      be live (Phase 2.5) with model routing, cost tracking, and semantic caching. Requires 50K+ historical orders for
      LLM-as-judge eval corpus and substitution acceptance data for LLM-enhanced scoring. See
      `docs/ai-integration-plan.md`.
- [x] **LLM-Enhanced Substitution V2** — Upgrade deterministic V1 with LLM reasoning layer. Dietary fit, meal context,
      brand preference, quality scoring via lightweight LLM (Qwen3-8B local or GPT-4o-mini). Learning from
      `substitution_acceptance` table — boost candidates with high cohort-level acceptance rates.
- [x] **Subscription & Loyalty Service** — Paid membership tier. **Note:** Zepto launched Zepto Club (Jul 2026, ₹99/mo,
      invite-only, 5% cashback Z-Coins, priority delivery) — their 3rd attempt after Pass and Daily. Invite-only model
      may differ from blanket discounts. Faltu position: low priority, Phase 5. If built, use invite-only exclusivity
      (Zepto Club pattern) > blanket offer, cross-ecosystem bundling (food + grocery + B2B) > single-app. See
      ECOSYSTEM_FUTURE_PROOF.md §3.6.5.

## Phase 6: Autonomous Commerce (2027 H2+)

_Focus: Self-driving operations, brand intelligence, physical automation._

**⚠️ Corrections from deep research:** Dark Store Robotics moved to Phase 6 only (requires 10+ stores for AMR payback).
Social Listening deferred indefinitely (lowest ROI feature). ONDC Integration deferred (only 22% seller activation).

- [x] **Agentic Experimentation Pipeline** — Automated signal detection → hypothesis generation → experiment design →
      content deployment. 7-agent pipeline: Signal → Hypothesis → Design → Integrity → Results → Decision → Content.
      **Statistical guardrails:** α=0.05, MDE=10% relative lift, CUPED adjustment (30% variance reduction target).
      **Novelty window:** first 7 days excluded. **Early stopping:** SPRT with β=0.20. **Decision:** requires both p<α
      AND margin improvement >5%. **Integrity:** SRM detection via chi-square, auto-pause on p<0.01. Zero manual handoff
      from anomaly to promotion.
- [x] **Dark Store Robotics Roadmap** — Pick-path optimisation AI for picker workflow (sequence orders for minimum
      travel time across ambient/chilled/frozen zones). Event-driven via Redpanda (order.picked, order.packed events
      trigger AMR tote transport commands). AMR control plane over gRPC bidirectional stream. **Phasing:** Start with
      AMR-assisted picking (120-150 picks/hr, $25K-$50K/robot, 18-24mo payback) — not full automation. Full ASRS
      (AutoStore/Ocado) only above 1,000 orders/day per store. **Fallback:** when AMR fleet <50% capacity, revert to
      manual picking via existing Picker Service. Predictive maintenance tracking (battery, motor, LiDAR health) for
      fleets beyond 10 stores. 🧪 Prototype: tier planning (manual/AMR/ASRS), fleet sizing + capacity-fallback
      (`/robotics`, KV; Redpanda/gRPC control plane deferred).

## Phase 7: Restaurant Food Delivery Marketplace (2028+)

_A new business line: restaurant-to-consumer food delivery (Swiggy/Zomato/DoorDash equivalent)._

**Strategic context:** Faltu's current model is q-commerce (grocery/essentials from dark stores). Adding restaurant food
delivery opens a ₹1.3T addressable market (India food delivery, 20% CAGR). This is a separate business line requiring
dedicated supply acquisition, a different rider fleet profile, and restaurant-specific SLAs.

**Prerequisites:**
- Phase 1-6 fully operational (10+ cities, 500+ dark stores, 10K+ daily orders)
- Partner platform mature enough to onboard restaurants alongside dark stores
- Rider fleet large enough to handle both q-commerce and food delivery (or dedicated food fleet)
- Kitchen-app proven in cloud kitchen/micro-kitchen context

**What to build:**
- **Restaurant listing & discovery** — browse restaurants by cuisine, rating, distance, ETA
- **Restaurant catalog** — menu management, dish photos, dietary tags, availability toggles
- **Food-specific dispatch** — food riders pool (different SLA expectations: 20-30 min vs 10 min q-commerce)
- **Restaurant KDS integration** — already have kitchen-app, extend for restaurant kitchens
- **Aggregator comparison** — show Faltu's commission vs Swiggy/Zomato to attract restaurants
- **Late-night food module** — 11 PM - 3 AM delivery from partner restaurants (high AOV, low competition)

**Build order:**
1. Restaurant onboarding (extend partner-app for restaurant type)
2. Food catalog & discovery within buyer-app (new tab or filter)
3. Dedicated food rider pool + dispatch scoring
4. Late-night pilot in 2 cities (Gurgaon, Bangalore)
5. Full rollout with promotions, rating system, restaurant analytics

**Risks:**
- Restaurant supply acquisition is slow and relationship-heavy
- Food delivery has lower margins than q-commerce (15-22% commissions vs 25-40% private label margins)
- Existing food delivery duopoly (Swiggy, Zomato) will respond aggressively
- Requires separate rider fleet economics (food delivery has longer average trip distance)

**Decision gate:** Review at Phase 5 milestone. Only proceed if (a) q-commerce is profitable at city level, (b) partner
network has 500+ dark stores, (c) late-night food demand validated via micro-kitchen performance data.

## Deferred / Do Not Build (2027+)

Items explicitly removed from the active roadmap based on deep research — they are either unproven, premature, or
low-ROI at Faltu's scale:

| Item | Reason for Deferral | Reference |
|------|---------------------|-----------|
| **Social Listening** | Lowest ROI feature. Requires brand equity to protect. Build only at hyper-scale. | Industry analysis |
| **ONDC Integration** | Only 22% (167K of 760K) registered sellers actively transact. Regulatory checkbox, not revenue. | ONDC data |
| **Voice Commerce** | **Pulled forward to Phase 2** — Meesho Vaani, Swiggy+Sarvam, DoorDash all shipped voice. Window closing. | Competitor analysis |
| **Full Dark Store Automation (ASRS)** | Requires 1,000+ orders/day per store and 10+ stores. AMR-assisted is the near-term ceiling. | SVRC, Ocado economics |
| **Voice Commerce** | **Pulled forward to Phase 2** — competitive window closing. | Competitor analysis |
| **Add After Checkout** | Moved to Phase 2 — Zepto-validated, simple implementation, high CX impact. | Zepto Mar 2026 |
| **Zepto Club-style subscription** | Phase 5 — Zepto's 3rd attempt may succeed with invite-only model, but Blinkit leads without one. Monitor. | Zepto Jul 2026 |

## Technical Debt Backlog

- **Dead Code Pruning**: Decommission legacy service wrappers in `partner-app` (ongoing).
- **Package Decoupling**: Refactor `@faltu/api` to use smaller, feature-specific bundles to reduce mobile app bundle
  size.
- **Mock Standardization**: Replace remaining manual Jest mocks with typed factories from `@faltu/testing-utils`.
- **E2E Flakiness**: Stabilize integration tests for the `PaymentService` webhook handler.
