# Implementation Status vs Architecture

**Last Updated:** 2026-07-22 (updated for Engineering Review v2 implementation)

> Bridge document between the target architecture (ADRs, ARCHITECTURE.md) and current codebase reality.

---

## Services

| Service | Status | Code Location | Notes |
|---------|--------|---------------|-------|
| Monolith (API Gateway) | ✅ Live | `apps/backend/monolith` | Express v5, all modules mounted |
| WebSocket Gateway | ✅ Live | `apps/backend/ws-gateway` | Single Redis channel, single process |
| Order Service | ✅ Live | `packages/modules/order` | Real DB, state machine validation with OrderEvent audit |
| Payment Service | ✅ Live | `packages/modules/payment` | Real DB, webhook idempotency via ProcessedWebhook |
| Catalog Service | 📋 Stub | `packages/modules/catalog` | Returns hardcoded data |
| Dispatch Service | 📋 Stub | `packages/modules/dispatch` | Real Prisma queries, no rider matching |
| Inventory Service | 📋 Stub | `packages/modules/inventory` | Real Prisma groupBy + optimistic locking reserve |
| Notification Service | 📋 Stub | `packages/modules/notification` | Returns `{ sent: true }` |
| Picker Service | 📋 Stub | `packages/modules/picker` | Real Prisma picklist query |
| User Service | 📋 Stub | `packages/modules/user` | `GET /me` only, no CRUD |
| Delivery Matching | ❌ Planned | — | ADR-035, deferred to Stage 2 |
| Location Ingestion | ❌ Planned | — | Deferred to Stage 2 |
| Recommendations | ❌ Planned | — | Deferred to Stage 3 |
| Dynamic Pricing | ❌ Planned | — | Deferred to Stage 3 |
| Fraud Detection | ❌ Planned | — | Deferred to Stage 4 |

---

## ADR Implementation

| ADR | Description | Status | Notes |
|-----|-------------|--------|-------|
| 002 | Order State Machine | ✅ Implemented | 17-state transition map with OrderEvent audit trail |
| 005 | Integer Paisa Currency | ✅ Implemented | `pricePaisa`, `totalPaisa` everywhere + Paisa branded type |
| 010 | Order Status Codec | ✅ Implemented | Type defined, state machine validated, OrderEvent recorded |
| 011 | Payment Webhook Idempotency | ✅ Implemented | ProcessedWebhook table, dedup by gatewayTxId |
| 013 | Service Layering Pattern | 🚧 Partial | Order + payment follow 5 layers, 6 modules skip validators |
| 015 | Modular Monolith First | ✅ Implemented | 8 domain modules in single Express app |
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
| 038 | Firebase Auth Identity | 🚧 Partial | Auth middleware exists, User CRUD missing |
| 039 | Geospatial Index Strategy | ❌ Deferred | Stage 3 |
| 040 | Map Matching Strategy | ❌ Deferred | Stage 3 |
| 041 | Location Ingestion Pipeline | ❌ Deferred | Stage 3 |
| 042 | TypeScript Express Foundation | ✅ Implemented | TS 7 compiler (TS 6 API via typescript6 for tooling), Express v5, Zod 4 |
| 043 | Single Language MVP | ✅ Implemented | 100% TypeScript |
| 044 | Prisma Migrate Database-First | ✅ Implemented | Prisma 7, adapter-based client (`@prisma/adapter-pg`), `prisma.config.ts` |

---

## Infrastructure

| Component | Status | Notes |
|-----------|--------|-------|
| PostgreSQL 17 | ✅ Live | docker-compose, platform DB |
| Redis (State) | ✅ Live | docker-compose, session + rate limit |
| Redis (Cache) | ✅ Live | docker-compose, LFU eviction |
| Redpanda | ❌ Not In Use | Defined in docker-compose, not connected |
| Temporal | ❌ Not In Use | Defined in docker-compose, not connected |
| Docker Build | ✅ CI | Multi-stage for monolith + ws-gateway |
| GitHub Actions CI | ✅ Live | typecheck → lint → test → build → Docker |
| GitHub Actions CD | ✅ Live | Push to ghcr.io on main |
| HTTPS Termination | ❌ Missing | Plain HTTP/WS |
| Monitoring | ❌ Missing | No metrics, no structured logging dashboard |
| Alerting | ❌ Missing | No paging, no SLO tracking |

---

## Documentation Accuracy

| Document | Covers Reality? | Gap |
|----------|----------------|-----|
| README.md | ⚠️ Partial | Lists 93 docs, many describe future state |
| ARCHITECTURE.md | ⚠️ Partial | Describes 25-service architecture |
| CONTEXT.md | ✅ Complete | ~700 lines of active domain language |
| ROADMAP.md | ✅ Forward-looking | Stages 1-7, maps to implementation priority |
| ADRs | See table above | 17/29 deferred or not implemented |
| API.md | ⚠️ Partial | Some endpoints don't exist yet |
| SETUP.md | ✅ Accurate | Matches current docker-compose |
