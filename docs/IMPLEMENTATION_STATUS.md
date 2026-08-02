# Implementation Status vs Architecture

**Last Updated:** 2026-08-02 (full refresh — all 39 roadmap items shipped; identity platform, AI stack, B2B verticals wired)
**Status: Implemented** — bridge between target architecture (ADRs, ARCHITECTURE.md) and **codebase reality**.

> Use this document before treating ARCHITECTURE.md or roadmap diagrams as live.
> Public HTTP: [API.md](./API.md) · Backend layout: [BACKEND_CANONICAL.md](./BACKEND_CANONICAL.md) · Docs standard: [standards/documentation-excellence.md](./standards/documentation-excellence.md)

---

## Services / modules

| Component | Status | Code Location | Notes |
|---------|--------|---------------|-------|
| Monolith (HTTP) | ✅ Live | `apps/backend/monolith` | Express; mounts 16 route groups (commerce + identity + B2B + AI + ops) |
| WebSocket Gateway | ✅ Live | `apps/backend/ws-gateway` | `GET /health`; Redis pub/sub `ws:broadcast`; WS `?userId=`; smoke: `pnpm ws:smoke` |
| Order module | ✅ Live | `packages/modules/order` | Timeline, reason codes, substitution V1+V2 (acceptance learning + dietary rerank), reorder-ai |
| Payment module | ✅ Live | `packages/modules/payment` | Checkout; confirm/webhook; ledger refund; return auto-refund |
| Inventory module | ✅ Live | `packages/modules/inventory` | Slot-based stock; reserve/release/consume wired |
| Catalog | ✅ Live | `packages/modules/catalog` | Search + facets + store rating + available stock + Typesense client (circuit breaker) |
| Cart | ✅ Live | `packages/modules/cart` | Pin/stock/trim, favorites, reorder + **AI reorder** (`/cart/reorder-ai`) |
| Config | ✅ Live | `packages/modules/config` | Cities, flags, serviceability, promos |
| Dispatch | ✅ Live | `packages/modules/dispatch` | Auto-assign load + **geohash geospatial index** (`geo-index.ts`), haversine |
| Notification | ✅ Live | `packages/modules/notification` | Inbox, unread count, mark-all; order → `ws:broadcast` |
| Compliance | ✅ Live | `packages/modules/compliance` | Welfare accrual per vehicle class + quarterly filings |
| Returns | ✅ Live | `packages/modules/returns` | Request/verify/reject lifecycle + admin override |
| Partners | ✅ Live | `packages/modules/partners` | HMAC webhooks, rate limits, versioning, volume anomaly |
| Supplier (B2B) | ✅ Live | `packages/modules/supplier` | Supply orders, MOQ bulk pricing, weekly/fortnightly settlements |
| Kitchen | ✅ Live | `packages/modules/kitchen` | Menus, routed orders, prep SLA, commission |
| Pharmacy | ✅ Live | `packages/modules/pharmacy` | Rx-gated orders, prescription review (H/S/OTC) |
| Subscriptions | ✅ Live | `packages/modules/subscriptions` | Invite-only Pro (Zepto Club pattern), Z-Coins loyalty |
| BNPL | ✅ Live | `packages/modules/bnpl` | Credit lines, 3x/6x installments, delinquency |
| Private Label | ✅ Live | `packages/modules/private-label` | Margin math, assortment planning (25% mix target) |
| Retail Media (Ads) | ✅ Live | `packages/modules/ads` | Campaigns, sponsored boost, CPC/CPM billing |
| Gourmet | ✅ Live | `packages/modules/gourmet` | Curated section, premium pricing, AOV tracking |
| Images | ✅ Live | `packages/modules/images` | Variant ladder, CDN URLs, CLS metadata |
| Pick Path | ✅ Live | `packages/modules/pickpath` | Order batching + zone sequencing (dark-store core) |
| DR Controller | ✅ Live | `packages/modules/dr` | Quorum failover, fencing, replay offsets |
| Experiments | ✅ Live | `packages/modules/experiments` | 7-agent pipeline: α/β, CUPED, SPRT, SRM |
| Shopping Assistant | ✅ Live | `packages/modules/shopping-assistant` | 7-stage AI graph (LLM seams + deterministic fallback) |
| AI Gateway | ✅ Live | `packages/ai-gateway` | LlmProvider interface, routing, semantic cache, budgets |
| MCP Gateway | ✅ Live | `packages/mcp-gateway` | stdio JSON-RPC: initialize/tools/list/call |
| Session Manager | ✅ Live | `packages/session-manager` | 24h absolute + 30min idle, device binding, family revoke |
| Passkey | ✅ Live | `packages/modules/passkey` | WebAuthn ceremonies (resident keys), one-shot challenges |
| Risk Engine | ✅ Live | `packages/modules/risk-engine` | Login scoring: new device, impossible travel, IP feed |
| SCIM 2.0 | ✅ Live | `packages/modules/scim` | `/Users` `/Groups` `/Schemas` (RFC 7643/7644) |
| Policy (ABAC/ReBAC) | ✅ Live | `packages/modules/policy` | Static matrix + conditions + ownership; PDP seam |
| Search RRF | ✅ Live | `packages/modules/search-rrf` | Reciprocal Rank Fusion (k=60), query-type weights |
| User | 🚧 Partial | Prisma `User` + auth stack | Account model; full profile/onboarding UI deferred |
| Delivery Matching (H3) | ❌ Planned | — | Deferred (haversine + geohash index live) |
| Location Ingestion | ❌ Planned | — | Deferred (rider pings + geohash index live) |
| Recommendations | ❌ Planned | — | Deferred (assistant graph covers plan generation) |
| Dynamic Pricing | ❌ Planned | — | Deferred |
| Fraud Detection ML | ❌ Planned | — | Phase 5 2027 (risk engine is the non-ML layer) |
| Separate API Gateway process | ❌ Planned | — | Monolith is the HTTP edge (BFF cookie pattern live) |
| Header API versioning | ❌ Planned | — | See API_VERSIONING.md (policy only) |
| `@faltu/api-client` | ✅ Live | `packages/api-client` | Full surface: orders, cart, auth, supplier, subscriptions, assistant, security |
| Client apps (31 shells) | ✅ Live | `apps/*` | 12 web consoles + 9 mobile shells + 10 app shells |
| Buyer web UI | ✅ Live | `apps/buyer-web` | Commerce + passkey login + security center + smart card (AI plan/gourmet/Pro) |
| Admin web UI | ✅ Live | `apps/admin-web` | Ops SPA: orders, flags, dispatch, city config, DR controller |
| Supplier web UI | ✅ Live | `apps/supplier-web` | Restock + **B2B console**: supply orders, settlements |
| Kitchen web UI | ✅ Live | `apps/kitchen-web` | Order board: accept/prep/ready |

---

## ADR Implementation

| ADR | Description | Status | Notes |
|-----|-------------|--------|-------|
| 002 | Order State Machine | ✅ Implemented | 17-state transition map with OrderEvent audit trail |
| 005 | Integer Paisa Currency | ✅ Implemented | `pricePaisa`, `totalPaisa` everywhere + Paisa branded type |
| 010 | Order Status Codec | ✅ Implemented | Type defined, state machine validated, OrderEvent recorded |
| 011 | Payment Webhook Idempotency | ✅ Implemented | ProcessedWebhook table, dedup by gatewayTxId |
| 013 | Service Layering Pattern | ✅ Implemented | All 29 modules layered (service/repo/routes/validators) |
| 015 | Modular Monolith First | ✅ Implemented | Modular monolith with 16 mounted route groups |
| 021 | AI Shopping Assistant | ✅ Implemented | 7-stage graph `@faltu/modules/shopping-assistant` |
| 022 | ScyllaDB for Time-Series | ❌ Deferred | Stage 3 — PG covers current scale |
| 023 | Passkey-first Authentication | ✅ Implemented | `@faltu/modules/passkey` + native browser ceremony in buyer-web |
| 024 | BFF Token Management | ✅ Implemented | `@faltu/utils/bff` — HttpOnly cookies + CSRF |
| 025 | DPoP Sender-constrained Tokens | ✅ Implemented | `@faltu/utils/dpop` — RFC 9449 proof verify |
| 026 | ReBAC Authorization | ✅ Implemented | `@faltu/modules/policy` — ABAC conditions + ownership |
| 027 | Session Manager | ✅ Implemented | `@faltu/session-manager` — wired into auth stack |
| 028 | SCIM Enterprise Provisioning | ✅ Implemented | `@faltu/modules/scim` — /Users /Groups /Schemas |
| 029 | Typesense Product Search | 🚧 Partial | RRF fusion + circuit-breaker client live; Typesense infra deferred (Postgres default) |
| 030 | Redpanda Event Bus | ❌ Deferred | Redis pub/sub live; Redpanda not in use |
| 031 | PostgreSQL Primary OLTP | ✅ Implemented | Prisma ORM, 11 models |
| 032 | React Native Expo Mobile | ✅ Implemented | 9 Expo shells under `apps/*-mobile` |
| 033 | Pnpm Workspaces Monorepo | ✅ Implemented | 29 workspace packages |
| 034 | Microservice Decomposition | 📋 Documented | Future split boundaries defined |
| 035 | Temporal Saga Orchestration | ❌ Deferred | Stage 2 — sagas handled in-module today |
| 036 | API Gateway Architecture | ❌ Deferred | Stage 2 (monolith + BFF pattern serve as gateway) |
| 037 | Redis Session Cache | ✅ Implemented | SessionManager over Redis KV (monolith wired) |
| 038 | Firebase Auth Identity | ❌ Not on monolith | HS256 JWT (`JWT_SECRET`); passkey/session stack supersedes |
| 039 | Geospatial Index Strategy | ✅ Implemented | Geohash buckets in dispatch (`geo-index.ts`) |
| 040 | Map Matching Strategy | ❌ Deferred | Stage 3 |
| 041 | Location Ingestion Pipeline | ❌ Deferred | Rider pings + TTL KV live; full pipeline deferred |
| 042 | TypeScript Express Foundation | ✅ Implemented | TS 7 compiler, Express v5, Zod 4 |
| 043 | Single Language MVP | ✅ Implemented | 100% TypeScript |
| 044 | Prisma Migrate Database-First | ✅ Implemented | Prisma 7, adapter-based client, `prisma.config.ts` |

---

## HTTP surface (all route groups)

| Group | Mount | Auth | Coverage |
| --- | --- | --- | --- |
| Health/me | `GET /health` `/me` `/openapi.{json,yaml}` | No / JWT | Liveness, identity, contract |
| Orders | `/orders*` | JWT | CRUD, events, timeline, ratings, notes, tips, add-items, return, cancel, settle, substitute (+candidates V2), status |
| Payments | `/payments*` | JWT | Checkout, confirm, webhook, list |
| Inventory | `/inventory/:storeId*` | JWT | Levels, reserve, restock |
| Catalog | `/stores*` `/catalog/search` | JWT | Stores, search (+filters), ratings |
| Cart | `/cart*` | JWT | Items, pins, stock-check, trim, checkout, reorder, **reorder-ai** |
| Favorites | `/favorites*` | JWT | CRUD, to-cart, store/limit/offset filters |
| Config | `/config*` | JWT | Cities, flags, serviceability, promos |
| Notifications | `/notifications*` | JWT | Inbox, unread-count, read/unread, clear |
| Dispatch | `/dispatch*` | JWT | Queue, assign, auto-assign, loads, **location + geohash index** |
| Compliance | `/compliance*` | JWT | Welfare accrual, filings, rider transparency |
| Returns | `/returns*` | JWT | Request, verify, reject, admin override |
| **Auth** | `/auth/register` `/auth/passkey/*` `/auth/sessions*` `/auth/history` `/auth/passkey/credentials*` | JWT/anon | Accounts, WebAuthn, session enumerate/revoke, login history, passkey management |
| **Supplier** | `/supplier*` | JWT roles | Registration, orders, transitions, statements, markPaid |
| **Kitchen** | `/kitchen*` | JWT roles | Kitchens, menus, routing, transitions |
| **Pharmacy** | `/pharmacy*` | JWT roles | Pharmacies, items, prescriptions (submit/review), Rx-gated orders |
| **Subscriptions** | `/subscriptions*` | JWT | Invites, claim, /me, coins, redeem, renew |
| **Gourmet** | `/gourmet/section` `/gourmet/curate` | JWT | Curated section, curation |
| **Assistant** | `/assistant/plan` | JWT | 7-stage AI plan → cart lines |
| **Images** | `/images/meta/:productId` | JWT | CLS metadata |
| **Pickpath** | `/pickpath/batch` `/pickpath/sequence` | JWT | Pick worklists |
| **DR** | `/dr/status` `/dr/tick` `/dr/reset` | JWT | Failover controller |
| **Experiments** | `/experiments/run` | JWT | 7-agent loop |
| **MCP** | stdio JSON-RPC (not HTTP) | Bearer token | `tools/list` `tools/call` (search/get_product/order_status) |

Sync check: `pnpm check:api-contract`.

---

## Infrastructure

| Component | Status | Notes |
|-----------|--------|-------|
| PostgreSQL | ✅ Live | docker-compose / `DATABASE_URL`; Prisma |
| Redis | ✅ Live | Rate limit store, WS pub/sub, sessions, geohash buckets, DR status, KV overlays |
| Redpanda | ❌ Not In Use | Planned event bus (roadmap tick corrected 2026-08-02 — no code) |
| Temporal | ❌ Not In Use | Planned saga orchestration |
| Docker Build | ✅ CI | Multi-stage for monolith + ws-gateway |
| GitHub Actions CI | ✅ Live | typecheck → lint → test → build |
| GitHub Actions CD | ✅ Live | Image push on main (when workflow present) |
| HTTPS Termination | ❌ Missing | Plain HTTP/WS in local Stage 1 |
| Global rate limit | ✅ Live | `RATE_LIMIT_MAX` / 60s on monolith |
| Monitoring | ✅ Live (basic) | `/metrics` Prometheus: req rate/errors/latency + order/welfare + subs/gourmet/assistant/dr counters |
| Alerting | ❌ Missing | No paging, no SLO tracking |

---

## Documentation Accuracy

| Document | Covers Reality? | Gap |
|----------|----------------|------|
| README.md | ✅ Accurate | Monolith as primary target |
| ARCHITECTURE.md | ⚠️ Partial | Target multi-service design; verify every section against this file |
| CONTEXT.md | ✅ Complete | Ubiquitous language |
| ROADMAP.md | ✅ Accurate | 39/39 items shipped (2026-08-02); Redpanda re-ticked ❌ with note |
| ADRs | ✅ Implemented | See ADR table above — 9 rows flipped ❌→✅ 2026-08-02 |
| API.md | ⚠️ Partial | Covers Stage 1 routes; new groups (auth/supplier/kitchen/pharmacy/…) pending |
| openapi.yml | ⚠️ Partial | Stage 1 machine contract; new groups pending sync |
| SETUP.md / ONBOARDING.md | ✅ Accurate | docker-compose + seed + JWT mint path |
| RUNBOOK.md | ⚠️ Partial | Stage 1 sections usable; multi-service ops Planned |
| ON_CALL.md | ✅ Process | Stage 1 on-call procedures |
| RELEASE_PROCESS.md | ✅ Process | Main-branch release + image push |
| CI_CD_ARCHITECTURE.md | ✅ Accurate | Documents `ci.yml` + `deploy.yml` |
| DATA_MIGRATION.md | ✅ Process | Prisma 7 migrate/push policy |
| TROUBLESHOOTING.md | ✅ Accurate | Stage 1 symptom → fix |
| AUTHENTICATION.md / AUTHORIZATION.md | ⚠️ Partial | JWT + owner/admin accurate; passkey/BFF/DPoP/SCIM sections pending |
| OBSERVABILITY.md | ✅ Accurate | Pino + health; metrics/traces Planned |
| modules/order.md | ✅ Accurate | Order module — creation, state machine, audit, access, API |
| modules/payment.md | ✅ Accurate | Payment module — checkout, idempotent confirm, refund scoring |
| modules/inventory.md | ✅ Accurate | Inventory module — slot-based stock, transactional reserve |
| TESTING_STRATEGY.md | ⚠️ Partial | Pyramid aspirational; see TEST_CATALOG.md for live files |
| TEST_CATALOG.md | ⚠️ Partial | Stage 1 files mapped; 30 new module test files pending |
| CONTRIBUTING.md | ✅ Accurate | PR + quality gates |
| DECISIONS.md | ✅ Accurate | 44 ADRs; supersession status in adr/ |
| SECURITY.md | ⚠️ Partial | Stage 1 table accurate; identity stack sections pending |
| UI_UX_SYSTEM.md | Design reference | Client shells live; full UI polish Planned |
| apps/* | ✅ Accurate | 31 app packages: 12 web consoles + 9 Expo shells + 10 domain shells |
