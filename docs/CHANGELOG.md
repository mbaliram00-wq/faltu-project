# Ecosystem Changelog

> Unified history of breaking changes and major feature releases.

**Last Updated:** 2026-07-22

## [Unreleased]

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
