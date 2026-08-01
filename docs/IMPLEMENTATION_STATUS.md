# Implementation Status vs Architecture

**Last Updated:** 2026-07-25 (docs accuracy refresh + ops/security doc set)
**Status: Implemented** — bridge between target architecture (ADRs, ARCHITECTURE.md) and **codebase reality**.

> Use this document before treating ARCHITECTURE.md or roadmap diagrams as live.
> Public HTTP: [API.md](./API.md) · Backend layout: [BACKEND_CANONICAL.md](./BACKEND_CANONICAL.md) · Docs standard: [standards/documentation-excellence.md](./standards/documentation-excellence.md)

---

## Services / modules

| Component | Status | Code Location | Notes |
|---------|--------|---------------|-------|
| Monolith (HTTP) | ✅ Live | `apps/backend/monolith` | Express; mounts order, payment, inventory, **notification**; unversioned paths |
| WebSocket Gateway | ✅ Live | `apps/backend/ws-gateway` | `GET /health`; Redis pub/sub `ws:broadcast`; WS `?userId=`; smoke: `pnpm ws:smoke` |
| Order module | ✅ Live | `packages/modules/order` | Timeline + cancel/return reason codes (29–32). [`docs/modules/order.md`](./modules/order.md) |
| Payment module | ✅ Live | `packages/modules/payment` | Checkout; confirm/webhook; ledger refund; **return auto-refund** (Stage 9). [`docs/modules/payment.md`](./modules/payment.md) |
| Inventory module | ✅ Live | `packages/modules/inventory` | GET level; reserve/release/consume; wired create/cancel/deliver at monolith. [`docs/modules/inventory.md`](./modules/inventory.md) |
| Catalog | 🚧 Partial | `packages/modules/catalog` | Search + facets + store rating (18) + **available stock** (24) |
| Cart | 🚧 Partial | `packages/modules/cart` | Pin/stock/trim + favorites **clear-all** (30) + →cart |
| Config | 🚧 Partial | `packages/modules/config` | Cities, flags, **serviceability** (`GET /config/serviceability`). [`docs/modules/config.md`](./modules/config.md) |
| Dispatch | 🚧 Partial | `packages/modules/dispatch` | Auto-assign load + haversine when GPS; location stub; no H3. [`docs/modules/dispatch.md`](./modules/dispatch.md) |
| Notification | 🚧 Partial | `packages/modules/notification` | Inbox + **unread count / mark-all** (Stage 21); order → `ws:broadcast`. [`docs/modules/notification.md`](./modules/notification.md) |
| Picker | ❌ Planned | — | Not in workspace / not mounted |
| User | ❌ Planned | — | Not in workspace / not mounted |
| Delivery Matching | ❌ Planned | — | Deferred |
| Location Ingestion | ❌ Planned | — | Deferred |
| Recommendations | ❌ Planned | — | Deferred |
| Dynamic Pricing | ❌ Planned | — | Deferred |
| Fraud Detection | ❌ Planned | — | Deferred |
| Separate API Gateway process | ❌ Planned | — | Monolith is the HTTP edge for Stage 1 |
| Header API versioning | ❌ Planned | — | See API_VERSIONING.md (policy only) |
| `@faltu/api-client` | 🚧 Partial | `packages/api-client` | Orders…cart, catalog, notifications, dispatch (auto-assign, loads, location) |
| Client apps (12 shells) | 🚧 Partial | `apps/*-app`, `apps/ad-platform` | TS domain shells + API wiring |
| Buyer web UI | 🚧 Partial | `apps/buyer-web` | Search+stock, cart stock/trim, **saved pin**, tip, promo, note, favorites→cart, reorder, Track, Rate, inbox, **return evidence upload + live window countdown** |
| Admin web UI | 🚧 Partial | `apps/admin-web` | Ops SPA: orders + return/settle + flags + dispatch + notifs + **30s auto-refresh** |
| Partner web UI | 🚧 Partial | `apps/partner-web` | Accept/assign + **complete return** + queue + loads + **line items + low-stock badge + auto-refresh** |
| Support web UI | 🚧 Partial | `apps/support-web` | Lookup/cancel/refund + **return complete/settle** + loads + **evidence viewer** + auto-refresh |
| Picker web UI | 🚧 Partial | `apps/picker-web` | Pick/pack queue |
| Rider web UI | 🚧 Partial | `apps/rider-web` | My jobs + share location + board + lifecycle |
| Kitchen web UI | 🚧 Partial | `apps/kitchen-web` | Accept/prep/ready |
| Manager web UI | 🚧 Partial | `apps/manager-web` | Cancel/restock/filter + queue + auto-assign + rider loads |
| Supplier web UI | 🚧 Partial | `apps/supplier-web` | Search + restock |
| Buyer mobile | 🚧 Partial | `apps/buyer-mobile` | Expo: search + chips, cart, orders + **Order again**, inbox, **substituted badge + return window** |
| Delivery mobile | 🚧 Partial | `apps/delivery-mobile` | Expo rider: my-jobs + share location + board |
| Picker mobile | 🚧 Partial | `apps/picker-mobile` | Expo floor shell (JWT paste, pick→pack) |
| Kitchen mobile | 🚧 Partial | `apps/kitchen-mobile` | Expo prep board (accept→prep→packed) |
| Partner mobile | 🚧 Partial | `apps/partner-mobile` | Expo store ops + auto-assign + rider loads |
| Manager mobile | 🚧 Partial | `apps/manager-mobile` | Expo control + auto-assign + rider loads |
| Support mobile | 🚧 Partial | `apps/support-mobile` | Expo CS + rider loads/jobs + notifs |
| Supplier mobile | 🚧 Partial | `apps/supplier-mobile` | Expo restock (search +10/+50) |
| Admin mobile | 🚧 Partial | `apps/admin-mobile` | Expo ops + dispatch queue/auto-assign + rider loads (km) + notifs |

---

## ADR Implementation

| ADR | Description | Status | Notes |
|-----|-------------|--------|-------|
| 002 | Order State Machine | ✅ Implemented | 17-state transition map with OrderEvent audit trail |
| 005 | Integer Paisa Currency | ✅ Implemented | `pricePaisa`, `totalPaisa` everywhere + Paisa branded type |
| 010 | Order Status Codec | ✅ Implemented | Type defined, state machine validated, OrderEvent recorded |
| 011 | Payment Webhook Idempotency | ✅ Implemented | ProcessedWebhook table, dedup by gatewayTxId |
| 013 | Service Layering Pattern | 🚧 Partial | Order/payment/inventory layered; inventory has no separate validators file for all ops |
| 015 | Modular Monolith First | ✅ Implemented | Modular monolith with **3** mounted domain modules |
| 021 | AI Shopping Assistant | ❌ Deferred | Stage 4 |
| 022 | ScyllaDB for Time-Series | ❌ Deferred | Stage 3 |
| 023 | Passkey-first Authentication | ❌ Deferred | Stage 3.5 |
| 024 | BFF Token Management | ❌ Deferred | Stage 3.5 |
| 025 | DPoP Sender-constrained Tokens | ❌ Deferred | Stage 3.5 |
| 026 | ReBAC Authorization | ❌ Deferred | Stage 3.5 |
| 027 | Session Manager | ❌ Deferred | Stage 3.5 |
| 028 | SCIM Enterprise Provisioning | ❌ Deferred | Stage 4 |
| 029 | Typesense Product Search | ❌ Deferred | Stage 3 |
| 030 | Redpanda Event Bus | ❌ Deferred | Stage 3 |
| 031 | PostgreSQL Primary OLTP | ✅ Implemented | Prisma ORM, 11 models |
| 032 | React Native Expo Mobile | ❌ Deferred | Stage 2 |
| 033 | Pnpm Workspaces Monorepo | ✅ Implemented | 19 workspace packages |
| 034 | Microservice Decomposition | 📋 Documented | Future split boundaries defined |
| 035 | Temporal Saga Orchestration | ❌ Deferred | Stage 2 |
| 036 | API Gateway Architecture | ❌ Deferred | Stage 2 (monolith serves as gateway for now) |
| 037 | Redis Session Cache | ❌ Deferred | Stage 2 |
| 038 | Firebase Auth Identity | ❌ Not on monolith | Stage 1 uses HS256 JWT (`JWT_SECRET`) in `@faltu/utils/auth`; no Firebase validation on HTTP edge |
| 039 | Geospatial Index Strategy | ❌ Deferred | Stage 3 |
| 040 | Map Matching Strategy | ❌ Deferred | Stage 3 |
| 041 | Location Ingestion Pipeline | ❌ Deferred | Stage 3 |
| 042 | TypeScript Express Foundation | ✅ Implemented | TS 7 compiler (TS 6 API via typescript6 for tooling), Express v5, Zod 4 |
| 043 | Single Language MVP | ✅ Implemented | 100% TypeScript |
| 044 | Prisma Migrate Database-First | ✅ Implemented | Prisma 7, adapter-based client (`@prisma/adapter-pg`), `prisma.config.ts` |

---

## HTTP surface (Stage 1)

| Method | Path | Auth |
| --- | --- | --- |
| GET | `/health` | No |
| GET | `/me` | JWT |
| GET | `/openapi.json` | No |
| GET | `/openapi.yaml` | No |
| POST | `/orders` | JWT |
| GET | `/orders` | JWT · Stage 52 `?limit=` · Stage 58 `?offset=` |
| GET | `/orders/:id` | JWT |
| GET | `/orders/:id/events` | JWT |
| GET | `/orders/:id/timeline` | JWT |
| POST | `/orders/:id/rating` | buyer owner · post-delivery · once |
| GET | `/orders/:id/rating` | JWT |
| PATCH | `/orders/:id/rating` | buyer owner · Stage 51 edit |
| DELETE | `/orders/:id/rating` | buyer owner · Stage 37 |
| PATCH | `/orders/:id/note` | buyer owner · pre-dispatch (Stage 33/38) |
| POST | `/orders/:id/tip` | buyer owner · post-delivery tip (Stage 40) |
| PATCH | `/orders/:id/tip` | buyer owner · edit tip (Stage 55) |
| DELETE | `/orders/:id/tip` | buyer owner · remove tip (Stage 56) |
| POST | `/orders/:id/items` | buyer owner · PAYMENT_CONFIRMED · 5 min |
| POST | `/orders/:id/return` | buyer owner · DELIVERED · 24h |
| POST | `/orders/:id/return/complete` | partner/manager/admin/support/rider |
| POST | `/orders/:id/cancel` | buyer/ops ACL · pre-delivery |
| POST | `/orders/:id/settle` | admin/support/manager |
| PATCH | `/orders/:id/status` | JWT |
| GET | `/payments` | admin/support |
| POST | `/payments/checkout` | JWT |
| GET | `/payments/:id` | JWT |
| POST | `/payments/:id/confirm` | JWT |
| POST | `/payments/webhook` | `x-webhook-secret` |
| GET | `/inventory/:storeId` | JWT |
| GET | `/inventory/:storeId/:productId` | JWT |
| POST | `/inventory/:storeId/:productId/restock` | admin / partner |
| GET | `/stores/:storeId/products` | JWT · optional `?inStock=` (Stage 35) |
| GET | `/catalog/search` | JWT · Stage 35/63/71/75 inStock/sort/limit/price |
| GET | `/stores` | JWT · Stage 18 rating · Stage 64 `?q=` · Stage 76 `?limit=` |
| GET/PUT/DELETE | `/cart` | JWT |
| GET | `/cart/stock-check` | JWT |
| POST | `/cart/trim-stock` | JWT |
| GET/PUT/DELETE | `/cart/pin` | JWT · Stage 49 `label` |
| GET/POST | `/cart/pins` | JWT · Stage 54 address book |
| DELETE | `/cart/pins` | JWT · Stage 68 clear book |
| DELETE | `/cart/pins/:addressId` | JWT · Stage 54 |
| PATCH | `/cart/pins/:addressId` | JWT · Stage 57 edit |
| POST | `/cart/pins/:addressId/use` | JWT · Stage 54 → primary pin |
| POST | `/cart/items` | JWT · Stage 44 stock cap |
| PATCH | `/cart/items` | JWT · Stage 50 bulk qty |
| PATCH | `/cart/items/:productId` | JWT · Stage 41 stock cap |
| DELETE | `/cart/items/:productId` | JWT |
| POST | `/cart/checkout` | JWT |
| POST | `/cart/reorder` | JWT |
| GET | `/favorites` | JWT · Stage 36/47/61/69 `name` · `?storeId=` · `?limit=` · `?offset=` |
| POST | `/favorites` | JWT |
| DELETE | `/favorites` | JWT |
| POST | `/favorites/to-cart` | JWT |
| DELETE | `/favorites/:productId` | JWT |
| GET | `/config/cities` | JWT |
| GET | `/config/cities/:slug` | JWT |
| GET | `/config/serviceability` | JWT |
| GET | `/config/promos` | JWT |
| GET | `/config/promos/:code` | JWT |
| PATCH | `/config/promos/:code` | admin |
| GET | `/config/flags` | JWT |
| GET | `/config/flags/:key` | JWT |
| PATCH | `/config/flags/:key` | admin |
| GET | `/notifications` | JWT · `?unreadOnly=` · `?type=` · Stage 62 `?offset=` |
| DELETE | `/notifications` | JWT · Stage 65 clear all |
| GET | `/notifications/unread-count` | JWT |
| POST | `/notifications/read-all` | JWT |
| GET | `/notifications/:id` | JWT |
| DELETE | `/notifications/:id` | JWT · Stage 59 |
| PATCH | `/notifications/:id/read` | JWT |
| PATCH | `/notifications/:id/unread` | JWT · Stage 60 |
| GET | `/dispatch/queue` | JWT (ops) |
| GET | `/dispatch/assignments/:orderId` | JWT |
| POST | `/dispatch/assign` | partner/manager/admin/support |
| POST | `/dispatch/auto-assign` | partner/manager/admin/support |
| GET | `/dispatch/my-assignments` | rider (admin/support + `?riderId`) |
| GET | `/dispatch/loads` | partner/manager/admin/support |
| POST | `/dispatch/location` | rider |
| GET | `/dispatch/location/:riderId` | rider (self) / ops |
| GET | `/dispatch/locations` | ops / rider |

Sync check: `pnpm check:api-contract`.

---

## Infrastructure

| Component | Status | Notes |
|-----------|--------|-------|
| PostgreSQL | ✅ Live | docker-compose / `DATABASE_URL`; Prisma |
| Redis | ✅ Live | Rate limit store + WS pub/sub (`REDIS_URL`) |
| Redpanda | ❌ Not In Use | Planned event bus |
| Temporal | ❌ Not In Use | Planned saga orchestration |
| Docker Build | ✅ CI | Multi-stage for monolith + ws-gateway |
| GitHub Actions CI | ✅ Live | typecheck → lint → test → build |
| GitHub Actions CD | ✅ Live | Image push on main (when workflow present) |
| HTTPS Termination | ❌ Missing | Plain HTTP/WS in local Stage 1 |
| Global rate limit | ✅ Live | `RATE_LIMIT_MAX` / 60s on monolith |
| Monitoring | ✅ Live (basic) | `/metrics` Prometheus text format (req rate/errors/latency + order/welfare counters); Prometheus compose profile. Alerting/dashboards still Missing |
| Alerting | ❌ Missing | No paging, no SLO tracking |

---

## Documentation Accuracy

| Document | Covers Reality? | Gap |
|----------|----------------|-----|
| README.md | ✅ Accurate | Monolith as primary Stage 1 target |
| ARCHITECTURE.md | ⚠️ Partial | Target multi-service design; verify every section against this file |
| CONTEXT.md | ✅ Complete | Ubiquitous language; not every term has a live subsystem |
| ROADMAP.md | ✅ Forward-looking | Stages 1-7 |
| ADRs | Mixed | See ADR table above; 016→030, 017→029, 003→033 superseded 2026-07-25 |
| API.md | ✅ Accurate (Stage 1) | Human contract for **implemented** routes only; OpenAPI + matrix CI-synced |
| openapi.yml | ✅ Accurate (Stage 1) | Machine contract; `pnpm check:api-contract` |
| SETUP.md / ONBOARDING.md | ✅ Accurate | docker-compose + seed + JWT mint path |
| RUNBOOK.md | ⚠️ Partial | Stage 1 sections usable; multi-service ops Planned |
| ON_CALL.md | ✅ Process | Stage 1 on-call procedures (2026-07-25) |
| RELEASE_PROCESS.md | ✅ Process | Main-branch release + image push |
| CI_CD_ARCHITECTURE.md | ✅ Accurate | Documents `ci.yml` + `deploy.yml` |
| DATA_MIGRATION.md | ✅ Process | Prisma 7 migrate/push policy |
| TROUBLESHOOTING.md | ✅ Accurate | Stage 1 symptom → fix |
| AUTHENTICATION.md / AUTHORIZATION.md | ✅ Accurate | Stage 1 JWT + owner/admin |
| OBSERVABILITY.md | ✅ Accurate | Pino + health; metrics/traces Planned |
| modules/order.md | ✅ Accurate | Stage 1 Order module — creation, state machine, audit, access, API |
| modules/payment.md | ✅ Accurate | Stage 1 Payment module — checkout, idempotent confirm, refund scoring |
| modules/inventory.md | ✅ Accurate | Stage 1 Inventory module — slot-based stock, pure aggregation, transactional reserve |
| TESTING_STRATEGY.md | ⚠️ Partial | Pyramid aspirational; see TEST_CATALOG.md for live files |
| TEST_CATALOG.md | ✅ Accurate | Maps real test files to behaviors |
| CONTRIBUTING.md | ✅ Accurate | PR + quality gates |
| DECISIONS.md | ✅ Accurate | 44 ADRs; check supersession status in adr/ |
| SECURITY.md | ⚠️ Partial | Stage 1 table accurate; multi-app sections Planned |
| UI_UX_SYSTEM.md | Design reference | Client shells Partial; full UI still Planned |
| apps/* | Spec only | No `apps/*` packages except backend monolith + ws-gateway |
