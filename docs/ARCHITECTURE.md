# Architecture Overview

**Last Updated:** 2026-11-15
**Status: Partial**

> **Faltu** — Bihar-first grocery / quick commerce and restaurant delivery. The 10-minute delivery objective is a
> **target, not an achieved or measured SLO**. This document mixes the implemented Stage 1 modular monolith with
> Stage 2+ target topology. Per-service ports, extracted services and advanced infrastructure remain planned unless
> confirmed by [IMPLEMENTATION_STATUS.md](./IMPLEMENTATION_STATUS.md) and current source.
>
> | Need | Document |
> | --- | --- |
> | What is live today | [IMPLEMENTATION_STATUS.md](./IMPLEMENTATION_STATUS.md) |
> | Public HTTP API | [API.md](./API.md), [openapi.yml](./openapi.yml) |
> | Backend layout | [BACKEND_CANONICAL.md](./BACKEND_CANONICAL.md) · [MONOREPO.md](./MONOREPO.md) |
> | Onboarding | [ONBOARDING.md](./ONBOARDING.md) |
> | Docs standards | [standards/documentation-excellence.md](./standards/documentation-excellence.md) |

---

## Table of Contents

1. [Executive Summary](#1-executive-summary)
2. [Project Overview & Business Goals](#2-project-overview--business-goals)
3. [System Architecture](#3-system-architecture)
4. [Technology Stack](#4-technology-stack)
5. [Component Architecture](#5-component-architecture)
6. [Directory Structure](#6-directory-structure)
7. [Design Decisions](#7-design-decisions)
8. [Data Flow](#8-data-flow)
9. [Request Lifecycle](#9-request-lifecycle)
10. [Authentication & Authorization](#10-authentication--authorization)
11. [Database Design](#11-database-design)
12. [API Design](#12-api-design)
13. [State Management](#13-state-management)
14. [Configuration & Environment Variables](#14-configuration--environment-variables)
15. [Security](#15-security)
16. [Performance](#16-performance)
17. [Scalability](#17-scalability)
18. [Reliability](#18-reliability)
19. [Observability](#19-observability)
20. [Error Handling](#20-error-handling)
21. [Validation Strategy](#21-validation-strategy)
22. [Testing Strategy](#22-testing-strategy)
23. [Coding Standards](#23-coding-standards)
24. [Git Workflow & Release Process](#24-git-workflow--release-process)
25. [Deployment Strategy](#25-deployment-strategy)
26. [Backup & Recovery](#26-backup--recovery)
27. [Disaster Recovery](#27-disaster-recovery)
28. [Troubleshooting](#28-troubleshooting)
29. [Known Limitations & Trade-offs](#29-known-limitations--trade-offs)
30. [Future Improvements](#30-future-improvements)
31. [References](#31-references)

---

## 1. Executive Summary

Faltu is a Bihar-first commerce platform for **grocery / quick commerce and restaurant delivery**. A 10-minute
order-to-doorstep objective is a product target; current source and audit evidence do not establish that p95 SLO.
Stage 1 uses a TypeScript Express modular monolith for HTTP plus a separate WebSocket gateway. The implementation
inventory (2026-11-13 source snapshot) records 24 module directories, 22 monolith import namespaces and 19 router
mounts. The 11 named spine modules remain the documented core fulfilment set; imports and mounts do not prove
feature completeness or production readiness. See [IMPLEMENTATION_STATUS.md](./IMPLEMENTATION_STATUS.md).

**Target operating model:** Prep Time is intended to run in parallel with rider transit (`Max(Assignment + First Mile, Prep Time) + Last Mile`). This is a scheduling model, not proof that a particular outlet has sufficient preparation throughput, rider supply or route capacity to meet the 10-minute objective. H3, Redpanda tiered streaming and a separately extracted Delivery Matching service are target-design elements unless independently marked live.

**Design philosophy:** Start as a modular monolith with strict bounded contexts. Extract to microservice only when measured thresholds (latency, cache pressure, queue depth, team autonomy, resource profile) are crossed. This avoids premature distribution while preserving the option to scale each concern independently.

**Design targets and intended properties (not runtime certification):** 99.9% availability, sub-50ms p99 search,
sub-200ms p99 order-path latency, multi-PSP failover and advanced fraud scoring. Current runtime latency, achieved
availability, live PSP failover and end-to-end recovery SLOs are **not established by this source audit**. PostgreSQL
is the durable business-data store; order transition history and financial integrity must remain server-authoritative.

---

## 2. Project Overview & Business Goals

### Problem

Urban consumers in India want groceries and essentials delivered immediately — not in 2 hours or next day. Existing platforms deliver in 30–60 minutes. Faltu targets **10 minutes**, a threshold that changes the architecture fundamentally: preparation must happen in parallel with rider transit, not sequentially.

### Business Goals

| Goal | Metric | Architecture Implication |
|---|---|---|
| 10-minute delivery | p95 < 600s | `Max()` parallelisation of prep and rider transit |
| Bihar-first launch | Approved launch city, outlets and capacity | Keep one modular monolith; do not infer city settings or promise unsupported coverage |
| Multi-city expansion (Stage 2) | 50,000 concurrent users | Per-city Redpanda partitions, H3 geospatial sharding |
| Financial accuracy | 100% settlement accuracy | Strong ACID PostgreSQL, idempotent payout jobs |
| Operational cost control | < ₹25 per delivery | Right-size before scaling; shared infra (Redis, Redpanda) |
| Regulatory compliance | DPDP Act, PCI DSS 4.0, FSSAI | Column-level PII encryption, gig worker compliance, audit trail |

### Target Market

| Parameter | Value |
|---|---|
| Geography | Indian urban neighbourhoods, 2–3 km delivery radius per dark store |
| Initial launch | Bihar-first; exact launch city/outlets and operating values require product/operations approval |
| Concurrent users | 10,000 per city (Stage 1) |
| Availability | 99.9% (6 AM – midnight) |

### Who Should Read This

| Role | Focus |
|---|---|
| New engineers | §3 System Architecture, §5 Components, §6 Directory Structure, §8 Data Flow |
| Contributors | §5 Components, §8 Data Flow, §21 Validation, §23 Coding Standards, §28 Troubleshooting |
| Architects | §7 Design Decisions, §15 Security, §16 Performance, §17 Scalability, §29 Limitations |
| Operators / SRE | §15 Security, §16 Performance, §18 Reliability, §19 Observability, §25 Deployment, §27 DR |

---

## 3. System Architecture

### 3.1 Delivery Time Equation

The target operating model can be expressed as one formula. The equation is a planning model; component targets
and the 10-minute p95 objective have not been established as measured production SLOs:

```
Delivery Time = Max(Assignment Delay + First Mile, Prep Time) + Last Mile
```

```mermaid
flowchart LR
    A[Order Confirmed] --> B[Assignment Delay<br/>< 60s p99]
    A --> C[Prep Time<br/>< 3 min p99]
    B --> D[First Mile<br/>< 3 min p99]
    D --> E{Max}
    C --> E
    E --> F[Last Mile<br/>< 5 min p99]
    F --> G[Delivered<br/>< 10 min p95]
```

| Variable | Owner | Target (p99) | Architectural Implication |
|---|---|---|---|
| **Assignment Delay** | Delivery Matching | < 60s | In-memory H3 hex index for O(1) rider discovery — no DB queries on hot path (see ADR-039) |
| **First Mile** | Logistics | < 3 min | Weighted ensemble ETA: historical + live traffic + ML model |
| **Prep Time** | Picker | < 3 min | Zoned picklist optimisation, slot contention via Redis, dedicated Picker service |
| **Last Mile** | Logistics | < 5 min | Parallelised with Prep Time via `Max()` — the rider moves while the picker picks |
| **Total** | Order | < 10 min p95 | SLA timer starts at `PAYMENT_CONFIRMED`, not `CREATED` |

**Key insight:** Prep Time is planned to run **in parallel** with Assignment + First Mile. If prep takes 3 min and the rider takes 4 min total, the model uses the longer of those parallel stages before Last Mile. Actual feasibility depends on outlet-level prep throughput, available riders, route conditions and measured operating data; the equation alone does not establish a 10-minute delivery SLO.

### 3.2 Domain Architecture

The system is organised into three domains. **Stage 1 (MVP)** ships a modular monolith on `:3000` with the live spine mounted (`order`, `payment`, `inventory`, `dispatch`, `notification`, `catalog`, `cart`, `config`, `returns`, `compliance`, `payout-settlement`); `picker` and `user` remain Planned. Individual services are extracted only when measured thresholds are crossed (see [ADR-043](adr/043-single-language-mvp.md)). See [IMPLEMENTATION_STATUS.md](./IMPLEMENTATION_STATUS.md) and [BACKEND_CANONICAL.md](./BACKEND_CANONICAL.md).

```mermaid
graph TB
    subgraph Client_Layer["Client roles (illustrative; 13 app workspaces in current source inventory)"]
        BA[Buyer App]
        RA[Partner App]
        PA[Picker-Packer App]
        DA[Delivery App]
        AA[Admin App]
        SA[Support Agent App]
        MA[Manager App]
        KA[Kitchen App]
    end

    subgraph Monolith["Monolith — Stage 1 (:3000)"]
        direction TB
        OS["order (LIVE)"]
        PS["payment (LIVE)"]
        IV["inventory (LIVE)"]
        DS["dispatch (LIVE)"]
        NS["notification (LIVE)"]
        CS["catalog (LIVE)"]
        CT["cart (LIVE)"]
        CF["config (LIVE)"]
        RT["returns (LIVE)"]
        CO["compliance (LIVE)"]
        PO["payout-settlement (LIVE)"]
        PK["picker (planned)"]
        US["user (planned)"]
    end

    subgraph Realtime["WS Gateway — Stage 1 (:3001)"]
        WS[WebSocket Push]
    end

    subgraph Stage2["Extracted Services — Stage 2+ (per threshold)"]
        LS[Logistics]
        DM[Delivery Matching]
        LI[Location Ingestion]
        SR[Search / Typesense]
        SV[Serviceability]
        RS[Recommendations]
        DP[Dynamic Pricing]
        RR[Ratings & Reviews]
        AN[Analytics]
        SP[Support]
        B2B[B2B Supply Chain]
        QC[Quick Commerce]
        CM[Content Moderation]
        FD[Fraud Detection]
        SM[State Machine]
    end

    subgraph Async["Async Infrastructure"]
        K[Redpanda — Event Bus<br/>Tiered: SSD → S3]
        T[Temporal — Saga Orchestration]
        R[Redis — Hot Path / Cache]
        SC[ScyllaDB — Time-Series]
        TY[Typesense — Product Search]
        OS2[OpenSearch — Log Analytics]
    end

    Client_Layer -->|HTTPS / RTK Query| Monolith
    Client_Layer -->|WS push| Realtime
    Monolith --> Async
    Stage2 -.->|extract on threshold| Async
```

| Domain | Data Sovereignty | Deployment Cadence |
|---|---|---|
| **Core Order Fulfilment** | PostgreSQL (source of truth), Redis (hot path), ScyllaDB (time-series) | Conservative — financial integrity critical |
| **Discovery** | PostgreSQL (metadata), Typesense (search), OpenSearch (logs) | Independent — iterate on product experience |
| **Ecosystem** | PostgreSQL + ML models | Relaxed — experimental new verticals |

### 3.3 Modular Monolith — Extract on Threshold

**Stage 1 (MVP)** ships a TypeScript monolith at `apps/backend/monolith/` with the live spine of domain modules (order, payment, inventory, dispatch, notification, catalog, cart, config, returns, compliance, payout-settlement). The multi-service decomposition is the **extraction target**, not the starting point ([IMPLEMENTATION_STATUS.md](./IMPLEMENTATION_STATUS.md)).

Extract to a standalone service only when measured thresholds are hit (see [ADR-043](adr/043-single-language-mvp.md)):

| Threshold | Metric | Action |
|---|---|---|
| Latency | Module causes p99 > 200ms for unrelated paths | Extract to isolate resource contention |
| Cache pressure | Module's cache invalidation rate > 100/s affects other modules | Extract to separate cache pool |
| Queue depth | Module's event backlog > 100K messages | Extract to scale independently |
| Team autonomy | Two teams need independent deploys for same module | Extract to separate deploy pipeline |
| Resource profile | Module needs different CPU/memory scaling | Extract to independent resource pool |

Pattern sources: Swiggy (monolith → 130+ services), DoorDash (monolith decomposition).

### 3.4 Monolith — The Single Entry Point (Stage 1)

In Stage 1, the monolith at `apps/backend/monolith/` is the HTTP edge and host for the mounted domain modules (order, payment, inventory, dispatch, notification, catalog, cart, config, returns, compliance, payout-settlement). It runs as a single Express process on `:3000`. The WebSocket gateway runs as a separate process on `:3001` (`GET /health` + WS).

**Monolith responsibilities:**
- Mounts each module's routes at `/orders`, `/payments`, `/dispatch`, `/inventory`, etc.
- Correlation ID injection (`X-Correlation-ID: uuid-v4`)
- CORS and Helmet security headers
- Rate limiting (token bucket, Redis-backed)
- Idempotency key management
- Global error handling with structured logging

**WS Gateway responsibilities:**
- WebSocket connections from mobile apps (`:3001`)
- Channel-based pub/sub per user

**Explicitly not their job:** Business logic lives in module `service.ts` files. If business logic creeps into the server bootstrap, it is a bug.

### 3.5 Cross-Service Communication

| Pattern | Protocol | When |
|---|---|---|
| Synchronous | HTTP REST through API Gateway | Default for all service-to-service calls |
| Async event | Redpanda (Kafka API) via `@faltu/event-bus` | Order lifecycle events, analytics, notifications |
| Saga orchestration | Temporal workflows | Refund flows, delivery failure, multi-vendor orders |
| Real-time client sync | WebSocket push (primary) + Firestore (fallback) | Order state, rider location, stock updates |

Every request carries an `X-Correlation-ID` (UUID v4) injected by the API Gateway. This is the only mechanism for tracing a request across all services in logs.

### 3.6 Dead Letter Queue Strategy

Every Redpanda consumer group has a corresponding DLQ topic (`{topic}.dlq`):

| Topic | DLQ Topic | Retention | Alert Condition |
|---|---|---|---|
| `order.events` | `order.events.dlq` | 7 days | > 10 messages in 5 min |
| `payment.events` | `payment.events.dlq` | 30 days | > 5 messages in 5 min |
| `inventory.events` | `inventory.events.dlq` | 7 days | > 50 messages in 5 min |
| `dispatch.events` | `dispatch.events.dlq` | 7 days | > 10 messages in 5 min |
| `notification.events` | `notification.events.dlq` | 3 days | > 100 messages in 5 min |

DLQ messages include original headers, error details, and retry count. A cron job (`dlq-replay`) attempts reprocessing every 15 min for messages with < 3 retries. Messages exceeding 3 retries require manual ops intervention via admin-app DLQ dashboard.

### 3.7 Data Sovereignty Rules

1. **PostgreSQL is the source of truth** for all financial data. All other stores (Redis, Redpanda, Typesense, ScyllaDB, OpenSearch, Firestore) are derived from it.
2. **The hot path bypasses PostgreSQL** — Redis DECR for inventory, in-memory GeoHash for serviceability, Redpanda for event streaming. This guarantee holds when Redis is warm; under sustained eviction a cache miss falls back to PostgreSQL (~5-20ms).
3. **No cross-service database access.** Every service owns its data via scoped Prisma clients (`@faltu/db/{service}`). Interservice communication goes through the API Gateway.
4. **All monetary values are integers** in the smallest currency unit (paisa). Never use floats for money.

---

## 4. Technology Stack

| Engine | Workload | Consistency | Scaling Strategy | Services Using It |
|---|---|---|---|---|
| **PostgreSQL** | Financial ledger, orders, users, catalog | Strong (ACID) | Read replicas, pg_partman, PgBouncer | Order, Payment, Payout, User, Catalog, Cart, Support, B2B, QC |
| **Redis (state)** | Sessions, rate-limit counters, inventory DECR, surge multipliers | Strong (single-key) | No eviction (allkeys-noeviction), RDB + AOF persistence | User, Inventory, Dynamic Pricing, API Gateway |
| **Redis (cache)** | GeoHash, Cart (hot), ETACache, cached catalog, RiderScore | Strong (single-key) | LFU eviction (allkeys-lfu), no persistence | Serviceability, Cart, Logistics, Delivery Matching, Catalog, Promotion |
| **Redpanda** | Event bus (Kafka API-compatible) | At-least-once | Partition per city, tiered storage SSD → S3 | Order, Notification, Analytics, Location, Fraud |
| **Typesense** | Product/store full-text search | Eventually consistent | Shard by city | Search |
| **OpenSearch** | Log analytics, support tickets | Eventually consistent | Shard by city | Support, Content Moderation |
| **ScyllaDB** | Time-series: GPS history, analytics events | Tunable (default: eventual) | Linear scaling (no sharding needed) | Logistics, Analytics, Location |

| Component | Language/Framework | Rationale |
|---|---|---|
| Monolith (Stage 1) | Node.js 24, Express, TypeScript 7 | HTTP composition root `:3000`; 22 imported module namespaces and 19 router mounts in the 2026-11-13 inventory (not a readiness count) |
| WS Gateway (Stage 1) | Node.js 24 LTS, ws, TypeScript 7 | WebSocket push `:3001`, Firestore fallback |
| Mobile Apps | Expo / React Native | Cross-platform, OTA updates via EAS |
| Search Engine | Typesense (Rust single binary) | Sub-20ms p99, minimal ops |
| Event Bus | Redpanda (C++, Kafka API-compatible) | 1–3 ms latency, no JVM |
| Workflow Orchestration | Temporal (Go SDK) | Deterministic replay, saga support |
| ML Inference | Python (ONNX runtime) + Qwen2 | Embedding, classification, scoring |

Services migrate to Go (Stage 2) or Rust (Stage 3–4) where latency sensitivity or performance requirements justify the language shift. The service layering pattern abstracts this — the interface is stable, the implementation changes.

### PgBouncer Connection Pooling

PgBouncer sits between all services and PostgreSQL:

| Parameter | Value | Rationale |
|---|---|---|
| Mode | Transaction | Releases connection after each transaction (not after session) |
| Default pool size | 50 | Shared across all services; 12+ services × 2-3 connections each = 24-36 idle, 50 leaves headroom for bursts |
| Max client connections | 100 | Hard limit; prevents connection storm |
| Max DB connections | 50 | Limits load on PostgreSQL |
| Server lifetime | 3600s | Recycle connections hourly |
| Server idle timeout | 600s | Close idle connections after 10 min |
| Query timeout | 30s | Kill any query exceeding 30s |

Services that need dedicated pools (Notification, Analytics) bypass PgBouncer and connect directly with a separate application pool.

---

## 5. Component Architecture

### 5.1 Service Layering Pattern

Every domain service (27 total: 13 Core + 10 Discovery + 3 Ecosystem + 1 Cross-Cutting) follows a consistent 5-file pattern:

| Layer | File | Responsibility | Example |
|---|---|---|---|
| Validation | `validators.ts` | Zod schemas for request body, params, query | `z.object({ storeId: z.string(), items: z.array(...) })` |
| Data Access | `repository.ts` | Only file touching persistence | `prisma.order.create({ data })` |
| Business Logic | `service.ts` | Pure orchestration, no HTTP awareness | `createOrder(buyerId, items)` |
| HTTP Routing | `routes.ts` | Express Router, validates, delegates, formats responses | `router.post('/', validate(...), handler)` |
| Bootstrap | `server.ts` | Express app creation, middleware, config, server start | `app.use(helmet(), cors(), rateLimit())` |

The API Gateway is the sole exception — it is a single-file reverse proxy (`server.ts` only).

### 5.2 Core Order Fulfilment (13 services)

| Service | Port | Language | Persistence | Responsibility |
|---|---|---|---|---|
| **Order** | 3002 | TypeScript | PostgreSQL, Redpanda | Central entity — 18-state formal state machine, append-only event audit, SLA timer |
| **Payment** | 3004 | Rust (Stage 3) | PostgreSQL | Multi-PSP via `PaymentProvider` trait, circuit-breaker failover per provider |
| **Dispatch** | 3007 | Go (Stage 2) | PostgreSQL, Redis | Fleet telemetry, Eagle Eye monitoring, demand clustering, surge zone detection |
| **Logistics** | 3003 | Go (Stage 2) | ScyllaDB, Redis | ETA engine: weighted ensemble of historical data, live traffic, and ML model |
| **Picker** | 3011 | TypeScript | PostgreSQL, Redis | Zoned picklists sorted by store layout, slot contention via Redis lock |
| **Inventory** | 3012 | TypeScript | PostgreSQL, Redis | Redis DECR for hot-path stock deduction, FEFO tracking via InventoryBatch |
| **Payout** | 3008 | Rust (Stage 4) / TypeScript (Phase 1-3) | PostgreSQL | Weekly batch settlement, idempotent at job + entry level. **Note:** Payout Service is Rust (Stage 4). For Phase 1-3, a TypeScript-based payout module runs in the Payment Service (:3004). It supports: weekly batch processing, Razorpay Payout API integration, and CSV export for manual fallback. Migration to the dedicated Rust service happens at Stage 4. |
| **Notification** | 3005 | TypeScript | PostgreSQL, Redpanda | Fire-and-forget push (FCM, SMS, WhatsApp) from event bus. Never blocks order flow |
| **Delivery Matching** | 3017 | Go (Stage 2) | Redis, PostgreSQL | Multi-factor rider scoring (proximity, ETA, rating, surge). O(1) H3 hex kRing nearest-rider query (see ADR-039) |
| **Location Ingestion** | 3013 | Go (Stage 2) | Redis, Redpanda, ScyllaDB | Rider GPS ingestion (1 write/5s rate limit), H3 res-12 encoding, map matching |
| **Fraud Detection** | 3023 | Rust (Stage 3) | PostgreSQL, Redis, ML | Three-tier scoring (Phase 2 V1: rules only; Phase 5: full ML + LLM). Speed/hex-jump checks, payment velocity |
| **State Machine** | 3024 | Rust (Stage 4) | PostgreSQL | Formal transition graph. The core is a Rust crate (`packages/order-state-machine/`) consumed via FFI by Rust services. The `:3024` service exposes HTTP/gRPC validation endpoints for non-Rust services. |
| **Session Manager** | 3028 | TypeScript | Redis | Server-side session state, device binding, 24h absolute TTL, 30min idle timeout, token family revocation |

> Deep-dives: [`DISPATCH_ENGINE.md`](DISPATCH_ENGINE.md), [`ORDER_STATE_MACHINE.md`](ORDER_STATE_MACHINE.md), [`PAYMENT_ARCHITECTURE.md`](PAYMENT_ARCHITECTURE.md), [`DELIVERY_MATCHING.md`](DELIVERY_MATCHING.md), [`INVENTORY_SYSTEM.md`](INVENTORY_SYSTEM.md), [`FRAUD_DETECTION.md`](FRAUD_DETECTION.md)

### 5.3 Discovery (10 services)

| Service | Port | Language | Persistence | Responsibility |
|---|---|---|---|---|
| **Catalog** | 3001 | TypeScript | PostgreSQL, Redis | Store-scoped products, read-heavy / write-light, cache-warming for trending stores |
| **Search** | 3010 | TypeScript | Typesense, Qwen2 | Hybrid BM25 + vector (RRF fusion). Geo-distance + relevance scoring. Sub-50ms p99 |
| **Serviceability** | 3018 | TypeScript | Redis (in-memory) | O(1) GeoHash — which stores can serve a given lat/lng. Never queries DB at runtime |
| **User** | 3014 | TypeScript | PostgreSQL, Redis | Firebase Auth, 9 RBAC roles, address book with geo-tags |
| **Cart** | 3019 | TypeScript | Redis (hot), PostgreSQL (cold) | Cross-device, 24h TTL expiry, stock validation at checkout |
| **Recommendations** | 3020 | Python (ONNX) | PostgreSQL, ML | Hybrid collaborative + content-based + popularity. Refreshed every 15 min |
| **Dynamic Pricing** | 3015 | Go (Stage 2) | PostgreSQL, Redis, ML | Surge detection (demand > supply × threshold), zone-based multipliers, 5-min cache |
| **Ratings & Reviews** | 3016 | TypeScript | PostgreSQL | Append-only, auto-moderation, decay-weighted aggregation (recent = higher weight) |
| **Analytics** | 3006 | TypeScript | ScyllaDB, PostgreSQL | Async-only via Redpanda consumer. Never on hot path |
| **Support** | 3009 | TypeScript | PostgreSQL, OpenSearch | Read-only order/payment lookup, ticket search via OpenSearch |

> Deep-dives: [`SEARCH_ARCHITECTURE.md`](SEARCH_ARCHITECTURE.md), [`SERVICEABILITY.md`](SERVICEABILITY.md), [`DYNAMIC_PRICING.md`](DYNAMIC_PRICING.md), [`GEO_INDEXING.md`](GEO_INDEXING.md)

### 5.4 Ecosystem (3 services, deployed Phase 3+)

| Service | Port | Language | Persistence | Responsibility |
|---|---|---|---|---|
| **B2B Supply Chain** | 3021 | TypeScript | PostgreSQL | Hyperpure/Assure equivalent — restaurant supplies, route-optimised delivery |
| **Quick Commerce** | 3022 | TypeScript | PostgreSQL, Redis | Blinkit/Instamart equivalent — separate fleet + inventory, shared rider network |
| **Content Moderation** | 3025 | Rust (Stage 3) | PostgreSQL, ML | Auto-flag profanity/spam/violence, image hashing, human review queue |

> Deep-dives: [`ECOSYSTEM_SERVICES.md`](ECOSYSTEM_SERVICES.md), [`CONTENT_MODERATION.md`](CONTENT_MODERATION.md)

### 5.4a Cross-Cutting Services

| Service | Port | Language | Persistence | Responsibility |
|---|---|---|---|---|
| **Promotion** | 3026 | TypeScript | PostgreSQL, Redis | Discount engine: percent/fixed/buy-x-get-y/free-delivery. Stackable by type. Cached in Redis with 60s TTL. |

> Deep-dives: [`DATA_MODEL.md`](DATA_MODEL.md) §Promotion Service

### 5.5 Shared Infrastructure

| Service | Port | Role | Key Characteristic |
|---|---|---|---|
| **Temporal Server** | 7233 | Saga orchestration | Deterministic replay, idempotent activities |
| **Redpanda** | 9092 | Event bus | C++ runtime, 1–3ms p99, tiered SSD → S3 |
| **Typesense** | 8108 | Product search | Sub-20ms p99, built-in typo tolerance, single Rust binary |
| **OpenSearch** | 9200 | Log analytics | ELK-compatible, 30d log retention |

### 5.6 Client Applications (8 apps)

All mobile apps use Expo / React Native and share the `@faltu/ui` design system (Liquid Design System).

| App | Primary Actor | Purpose |
|---|---|---|
| `buyer-app` | Buyer | Consumer ordering, live tracking |
| `delivery-app` | Rider | Delivery navigation, earnings |
| `picker-packer-app` | Picker, Packer | Picking, packing, handoff |
| `kitchen-app` | Chef / Kitchen staff | Kitchen display system |
| `partner-app` | Partner | Store management, catalog, analytics |
| `manager-app` | Manager | Facility operations |
| `admin-app` | Admin | System-wide admin, fraud, config |
| `support-agent-app` | Support Agent | Ticket management, order lookup |

---

## 6. Directory Structure

```
/
├── apps/
│   ├── backend/                   # Stage 1: monolith + ws-gateway
│   │   ├── monolith/              # :3000 (live spine: order, payment, inventory, dispatch, notification, catalog, cart, config, returns, compliance, payout-settlement)
│   │   └── ws-gateway/            # :3001 (real-time push)
│   │   # Extracted services (Stage 2+) live in apps/backend/{service}/
│   │   # See docs/adr/043-single-language-mvp.md for extraction triggers
│   ├── buyer-app/
│   ├── delivery-app/
│   ├── picker-packer-app/
│   ├── kitchen-app/
│   ├── partner-app/
│   ├── manager-app/
│   ├── admin-app/
│   └── support-agent-app/
├── packages/                      # Shared packages (@faltu/*)
│   ├── types/                     # Domain schemas — the universe starts here
│   ├── api/                       # RTK Query definitions, cache tags
│   ├── ui/                        # Shared components (Liquid Design System)
│   ├── utils/                     # Pure logic, no side effects
│   ├── resilience/                # Structured logging, circuit breakers
│   ├── event-bus/                 # Redpanda producer/consumer wrappers
│   ├── location/                  # Rider location pub/sub
│   ├── streaming-sql/             # Push-based LISTEN/NOTIFY
│   ├── order-state-machine/       # Formal transition graph
│   ├── firebase-config/           # Client SDK wrappers
│   ├── testing-utils/             # Test shims + factories
│   └── ops-mcp-server/            # MCP server for AI-assisted ops
├── docs/
├── docker-compose.yml
├── pnpm-workspace.yaml
├── turbo.json
└── .env.example
```

### Change Cost Gradient

The higher a change is in the dependency graph, the more expensive it is:

| Layer | Blast Radius | Gate Requirement |
|---|---|---|
| Single app | 1 app | Standard test + typecheck |
| `packages/ui` | All apps | Test all apps |
| `packages/api` | All apps + consuming services | Verify cache tag correctness everywhere |
| `packages/types` | Every app, every service, every Prisma model | Migration plan required before first commit |
| Service layering | All services | 5-file pattern audit |

---

## 7. Design Decisions

44 Architecture Decision Records (ADRs) document every major technology and design choice. Key decisions:

| Decision | Choice | Rationale | ADR |
|---|---|---|---|
| **Event bus** | Redpanda (Kafka API) | C++ runtime (no JVM), 1–3ms latency, single binary | ADR-016 / ADR-030 |
| **Saga orchestration** | Temporal.io | Deterministic replay, idempotent activities | ADR-035 |
| **Product search** | Typesense | Sub-20ms p99, built-in typo tolerance, Rust binary | ADR-017 / ADR-029 |
| **Primary OLTP** | PostgreSQL | Strong ACID for financial data, mature ecosystem | ADR-031 |
| **Time-series DB** | ScyllaDB | Linear scaling, sub-5ms p99 writes, no GC tuning | ADR-022 |
| **Service mesh** | App-layer (Stage 1-2); Kuma (Stage 3+, if needed) | MVP: circuit breaker + retry in HTTP client; defer mesh until multi-region | ADR-018 |
| **Auth** | Firebase Auth → Passkey (Stage 2) | Phone OTP for MVP → WebAuthn for stronger auth | ADR-023, ADR-038 |
| **Modular monolith** | Extract on measured thresholds | Faster velocity initially, extract only when needed | ADR-015 / ADR-034 |
| **Real-time sync** | Firestore → WebSocket (Stage 2) | MVP speed → predictable cost at scale | ADR-020 |
| **Mobile** | Expo / React Native | Cross-platform, OTA updates via EAS | ADR-032 |
| **Monorepo** | pnpm + Turborepo | Single lockfile, shared packages, build caching | ADR-033 |
| **API Gateway** | Express reverse proxy | Simple, familiar, no business logic | ADR-036 |
| **Monetary precision** | Paisa integers | Avoids float rounding errors in financial calculations | ADR-005 |
| **RBAC/ReBAC** | Firebase Auth + custom permissions | 9 roles, DPoP sender-constrained tokens | ADR-025, ADR-026 |

### Decision-Making Principles

1. **Prefer boring technology.** PostgreSQL, Redis, Express — proven at scale. Novel tech (Redpanda, ScyllaDB) is adopted only when the boring alternative cannot meet the latency or cost target.
2. **One clock, not two.** The SLA timer starts at `PAYMENT_CONFIRMED`, not `CREATED`. Pre-payment time is excluded from the target delivery-time measurement.
3. **Append-only over mutable state.** Order events are immutable. `orders.status` is a cache. Source of truth is the `OrderEvent` log.
4. **Cost asymmetry.** A reader is cheaper than a writer. Optimise the write path (Redis DECR for inventory). Reads can afford an extra hop.

> Full ADR index: [`docs/DECISIONS.md`](DECISIONS.md). ADR files: [`docs/adr/`](adr/).

---

## 8. Data Flow

### 8.1 Order Lifecycle

The order lifecycle is the core transaction of the system. Every transition is validated against the formal state machine and recorded as an append-only `OrderEvent`.

```mermaid
sequenceDiagram
    participant BA as Buyer App
    participant GW as API Gateway (:3000)
    participant OS as Order (:3002)
    participant PS as Payment (:3004)
    participant DM as Delivery Matching (:3017)
    participant PK as Picker (:3011)
    participant LS as Logistics (:3003)

    BA->>GW: POST /v1/orders
    GW->>OS: Create order
    OS->>OS: Validate, append OrderEvent
    OS-->>BA: 201 { order }

    BA->>GW: POST /v1/payments/checkout
    GW->>PS: Create payment session (Razorpay)
    PS-->>BA: Checkout URL / session ID

    Note over BA,PS: Buyer completes payment via Razorpay SDK
    PS-->>OS: Webhook: PAYMENT_CONFIRMED
    Note over OS: SLA timer starts — 10-minute clock begins

    OS->>DM: Rider assignment request
    DM->>DM: H3 hex kRing → score top riders
    DM-->>OS: Rider assigned

    OS->>PK: Create picklist (zone-optimised)

    par Parallel: Rider transit and Picker prep
        DM->>LS: Route to store
        PK->>PK: Pick & pack items
    end

    PK-->>OS: PACKED (on handoff shelf)
    LS-->>OS: PICKED_UP
    LS-->>OS: IN_TRANSIT
    LS-->>OS: DELIVERED

    OS->>OS: Final transition SETTLED
```

**Key invariants:**
- The SLA timer starts at `PAYMENT_CONFIRMED`, not `CREATED`. Pre-payment time is excluded.
- Every state transition is an append-only `OrderEvent` row. The `orders.status` column is a cache; the `OrderEvent` log is the source of truth.
- Rider assignment and picker prep execute in parallel (the `par` block). This is the `Max()` in the delivery equation.
- If payment confirmation does not arrive within 30s of session creation, an async retry with exponential backoff fires.

### 8.2 Payment → Settlement Flow

```mermaid
sequenceDiagram
    participant RP as Razorpay Webhook
    participant PS as Payment (:3004)
    participant OS as Order (:3002)
    participant PO as Payout (:3008)

    RP->>PS: Payment webhook
    PS->>PS: Verify HMAC-SHA256 signature (timing-safe)
    PS->>PS: Dedup via ProcessedWebhook (gatewayTxId → INSERT ON CONFLICT DO NOTHING)
    PS->>PS: Update Transaction status
    PS->>OS: PATCH order status → PAYMENT_CONFIRMED

    OS->>OS: Validate state transition (formal graph)
    OS->>OS: Append OrderEvent (immutable audit row)

    Note over OS,PO: Days later (weekly batch)
    PO->>OS: Fetch completed orders
    PO->>PO: Calculate rider + partner earnings (idempotent upsert)
    PO->>PO: Execute bank transfer
```

**Key invariants:**
- Payment webhooks are idempotent. Duplicate webhooks return 200 without side effects (via `ProcessedWebhook` dedup).
- Signatures are verified with `crypto.timingSafeEqual` — string comparison would be a timing side-channel vulnerability.
- Payout runs as a weekly batch, not in real time. It is idempotent at the individual entry level.

### 8.3 Rider Location Flow

```mermaid
sequenceDiagram
    participant DA as Delivery App
    participant LI as Location Ingestion (:3013)
    participant FS as Firestore / WebSocket
    participant BA as Buyer App
    participant DM as Delivery Matching

    DA->>LI: PATCH /v1/logistics/location
    Note over DA,LI: Rate-limited: max 1 write per 5 seconds
    LI->>LI: H3 encode at resolution 12
    LI->>FS: riders/{riderId}/location (real-time stream)
    LI->>LI: Publish to Redpanda (analytics fleet)
    FS-->>BA: onSnapshot listener → live map
    DM->>DM: kRing nearest-rider query
```

**Key invariants:**
- Rider location is the only high-write path: 10,000 riders × 1 write/5s = 2,000 writes/second per city.
- Real-time rider location is written to Firestore/WebSocket for client consumption and to Redpanda for event stream — **not** to PostgreSQL. (The snapped/map-matched GPS trail for offline analytics is stored in PostgreSQL with 30-day retention — see [GEO_INDEXING.md](GEO_INDEXING.md).)
- Stale GPS events (older than 10s at consumer time) are dropped. This is distinct from the rider inactivity threshold (30s in GEO_INDEXING.md) — events that arrive too late are discarded regardless of how recently the rider was active.

---

## 9. Request Lifecycle

### 9.1 End-to-End: Tap to Delivered

```mermaid
sequenceDiagram
    actor Buyer
    participant BA as Buyer App
    participant GW as API Gateway
    participant OS as Order Service
    participant PS as Payment Service
    participant DM as Delivery Matching
    participant PK as Picker Service
    participant LS as Logistics Service
    participant NS as Notification Service

    Buyer->>BA: Browse catalog → Add to cart → Checkout
    BA->>GW: POST /v1/orders (with X-Idempotency-Key)
    GW->>GW: Rate limit check → Correlation ID → Proxy
    GW->>OS: Forward request
    OS->>OS: Validate with Zod → Check stock via Inventory → Create order (CREATED)
    OS-->>GW: 201 { orderId }
    GW-->>BA: Response

    BA->>GW: POST /v1/payments/checkout
    GW->>PS: Create Razorpay session
    PS-->>BA: Checkout URL

    Buyer->>PS: Complete payment in Razorpay UI
    PS->>PS: Webhook received → HMAC verify → Dedup → Update Transaction
    PS->>OS: PATCH status → PAYMENT_CONFIRMED
    OS->>OS: Append OrderEvent → SLA timer starts

    OS->>DM: Request rider assignment
    DM->>DM: H3 kRing → score → create DispatchOffer
    DM->>DA: Push notification: new delivery offer

    OS->>PK: Create picklist
    PK->>PK: Optimise picklist by store layout → assign to nearest picker

    NS->>BA: Push notification: "Order confirmed, rider on the way"

    par Rider Transit and Picking in Parallel
        DA->>DM: Accept offer
        DM->>OS: Rider assigned (ASSIGNED)
        DM->>LS: Get ETA to store
        LS-->>DM: ETA
        DA->>DA: Navigate to store
        PK->>PK: Picker collects items → pack at station
        PK->>OS: PACKED
    end

    DA->>DA: Rider arrives → scans shelf QR → PICKED_UP
    DA->>DA: Navigate to buyer
    DA->>OS: IN_TRANSIT
    DA->>DA: Arrive → mark DELIVERED

    OS->>OS: Append final OrderEvent → trigger payout preparation
    NS->>BA: Push notification: "Delivered! Rate your experience"
```

### 9.2 Idempotency Guarantees

| Operation | Idempotency Key | Scope | TTL |
|---|---|---|---|
| Order creation | `userId + vendorId + totalAmount` | Caller-supplied | 24h |
| Payment webhook | `gatewayTxId` | Server-generated (dedup table) | Permanent |
| Payout job | `batchKey + entryId` | Job-level + entry-level | Permanent |
| Notification | `orderId + eventType` | Server dedup | 5 min |

---

## 10. Authentication & Authorization

### 10.1 Auth Flow

> **Implementation boundary:** The Firebase OTP/passkey/JWT sequence below is a Stage 2+ target sketch, not the live Stage 1 flow. Current Stage 1 authentication is phone OTP followed by opaque Redis-backed access and refresh sessions, with HttpOnly cookie + CSRF for browser sessions and opaque bearer credentials for native/internal clients. The live contract is [AUTHENTICATION.md](./AUTHENTICATION.md); source code takes precedence over this target diagram.

```mermaid
sequenceDiagram
    participant App as Mobile App
    participant Gateway as API Gateway
    participant Firebase as Firebase Auth
    participant Service as Backend Service

    App->>Firebase: Phone OTP / Passkey
    Firebase-->>App: JWT (Firebase ID token)
    App->>Gateway: Request + JWT
    Gateway->>Gateway: Validate JWT, extract claims
    Gateway->>Service: Forward with X-User-Id header
    Service->>Service: RBAC check
    Service-->>App: Response
```

### 10.2 RBAC Roles

| Role | Scope | App |
|---|---|---|
| `buyer` | Own orders, cart, profile | buyer-app |
| `rider` | Assigned deliveries, earnings | delivery-app |
| `picker` | Assigned picklists, facility inventory | picker-packer-app |
| `packer` | Packing, handoff shelf | picker-packer-app |
| `kitchen` | Food prep, orders | kitchen-app |
| `partner` | Owned stores, analytics, catalog | partner-app |
| `manager` | Single-facility ops | manager-app |
| `support_agent` | Tickets, order lookup | support-agent-app |
| `admin` | System-wide access, fraud, config | admin-app |

### 10.3 Service-to-Service Auth

| Mechanism | Used By | Implementation |
|---|---|---|
| Pre-shared keys | State Machine, Notification, Payout | Service account keys in GCP Secret Manager |
| Webhook HMAC | Razorpay callbacks | HMAC-SHA256 with `crypto.timingSafeEqual` |
| DPoP (Stage 2) | All user-facing endpoints | Sender-constrained tokens bound to client key pair (ADR-025) |

> Full security model: [`docs/SECURITY.md`](SECURITY.md).

---

## 11. Database Design

### 11.1 Data Sovereignty

1. **PostgreSQL is the source of truth** for all financial data. All other stores are derived.
2. **The hot path bypasses PostgreSQL** — Redis DECR for inventory, in-memory GeoHash for serviceability.
3. **No cross-service database access.** Every service owns its data via scoped Prisma clients.
4. **All monetary values are integers** in paisa (₹1 = 100 paisa). Never use floats for money.

### 11.2 Key Entities

```mermaid
erDiagram
    Order ||--o{ OrderEvent : "OrderEvent audit trail"
    Order ||--o{ OrderItem : contains
    Order ||--o{ Transaction : "has payment"
    PaymentProvider ||--o{ Transaction : processes
    User ||--o{ Order : places
    User ||--o{ Cart : "has"
    Cart ||--o{ CartItem : contains
    Store ||--o{ Product : "sells"
    Product ||--o{ OrderItem : "in"
    Rider ||--o{ DispatchOffer : receives
    DispatchOffer ||--|| Order : "assigned to"
    Picker ||--o{ Picklist : picks
    StockSlot ||--|| InventoryBatch : belongs
    StockSlot ||--|| OrderItem : reserved
```

| Entity | Service | Key Fields | Notes |
|---|---|---|---|
| `Order` | Order | `id`, `buyerId`, `storeId`, `status`, `totalAmount` | Central entity |
| `OrderEvent` | Order | `orderId`, `fromStatus`, `toStatus`, `timestamp` | Append-only audit |
| `Transaction` | Payment | `id`, `orderId`, `provider`, `amount`, `status` | Immutable after creation |
| `StockSlot` | Inventory | `id`, `sku`, `facilityId`, `status`, `ttl` | Atomic stock unit |
| `InventoryBatch` | Inventory | `batchNumber`, `mfgDate`, `expiryDate`, `fssaiCompliant` | FEFO tracking |
| `Product` | Catalog | `id`, `storeId`, `name`, `price`, `category` | Store-scoped |

> Full data model: [`docs/DATA_MODEL.md`](DATA_MODEL.md) — index definitions, CHECK constraints, UNIQUE natural keys, and materialized views are maintained there.

### 11.3 Query Patterns

| Table | Pattern | Filter/Sort Columns | Write Amplitude |
|---|---|---|---|
| `Order` | Buyer list (paged, DESC) | `buyer_id`, `created_at DESC` | 1 insert/order |
| `Order` | Store queue (active orders) | `store_id`, `status NOT IN (terminal states)`, `created_at` | same as above |
| `OrderEvent` | Time-range scan (SLA check) | `created_at` range (BRIN-indexed) | Append-only, 5-15 events/order |
| `Transaction` | Lookup by order_id | `order_id` | 1-2 insert/order |
| `StockSlot` | UPSERT by store+product | `store_id`, `product_id` | 1-20 updates/order (inventory DECR) |
| `SLATimer` | Cron sweep for expired timers | `deadline` | 1 insert/order, 1 update on trigger |
| `RiderEarning` | Upsert by order_id | `order_id` | 1 insert/order |
| `Promotion` | Lookup active by type+date | `type`, `start_date`, `end_date` | Rare writes |
| `Review` | Aggregate by entity | `entity_id`, `entity_type` | 1 insert/review |

### 11.4 Partitioning Strategy

| Engine | Partition Key | Rationale |
|---|---|---|
| PostgreSQL | `store_id` hash (future: pg_partman by month) | Order and catalog queries are always store-scoped |
| Redpanda | `city_id` | Per-city partitioning for geo-isolated event streams |
| ScyllaDB | `(rider_id, date_bucket)` | Time-series GPS data: queries are rider + time-range |

### 11.4 Data Serialization

| Layer | Format | Schema | Rationale |
|---|---|---|---|
| Inter-service HTTP | JSON | Zod runtime validation | Simple, debuggable, no schema registry dependency |
| Redpanda event bus | JSON → Avro (Stage 2) | Schema Registry (Confluent-compatible) | Avro for compact binary + schema evolution. Stage 1: JSON with Zod validation at each consumer |
| S3 cold storage | Parquet | Iceberg schema | Columnar for OLAP queries via Athena/Trino, partition pruning by date |
| ScyllaDB | CQL native types | Table schema | Already schema-enforced by ScyllaDB itself |

Schema registry (`schema-registry.faltu.internal`) deployed alongside Redpanda in Stage 2. All production topics enforce Avro with BACKWARD compatibility (new schema can read old data). Stage 1 uses JSON with consumer-side Zod validation and a `schema_version` header on each message.

### 11.5 Analytics Data Platform

**Stage 1 (warehouse-light):** Athena/Trino on S3 Parquet data + ScyllaDB for hot analytics (30d window). Batch transformations run as Node.js scripts in the Analytics Service (`:3006`) scheduled via cron. This is intentionally minimal — sufficient for early dashboards without OLAP infrastructure.

**Stage 2+ (dedicated warehouse):** BigQuery or Iceberg lakehouse on S3. dbt for transformation layer. Airflow/Dagster for orchestration. Dimensional model with fact and dimension tables.

#### Batch Transformation Pipeline

| Framework | Stage | Purpose | Models |
|---|---|---|---|
| dbt | Stage 2 | Gold-layer analytics models | `daily_orders`, `revenue_by_store`, `rider_performance`, `store_hourly_metrics` |
| Airflow/Dagster | Stage 2 | Orchestration + scheduling | Daily DAGs for materialized view refresh, ScyllaDB→S3 export, dbt run |
| Node.js cron (Stage 1) | Stage 1 | Lightweight batch within Analytics Service | Hourly aggregation of metrics tables in ScyllaDB |

#### Incremental vs Full Refresh

| Model | Strategy | Frequency | Rationale |
|---|---|---|---|
| `store_hourly_metrics` | Incremental (append) | Every 5 min | Append-only time-series |
| `daily_orders` | Incremental (upsert on order_id) | Daily | Orders are immutable after delivery |
| `revenue_by_store` | Full refresh | Daily | Accounts for refunds/adjustments same-day |
| `rider_performance_weekly` | Full refresh | Hourly | Decay-weighted rating changes continuously |
| Semantic index (Qwen2) | Full rebuild | Biweekly | Embeddings are independent of incrementality |

#### Data Quality in Pipeline

| Check | Tool | Action on Failure |
|---|---|---|
| Freshness (no events > 5min) | Heartbeat metric in Analytics Service | P2 alert |
| Row-count delta > 5% source→target | dbt `dbt_utils.equal_rowcount` | Slack #data-quality |
| Null rate > 1% on critical columns | dbt `not_null` test | Block dashboard refresh |
| Referential integrity | dbt `relationships` test | Slack #data-quality |
| Schema validation at ingress | Zod on Analytics Ingestion Service | Reject event, log to DLQ |

### 11.6 CDC Lag SLA

Debezium CDC from PostgreSQL → Redpanda is the backbone for cache invalidation, search index sync, and analytics.
The pipeline target is **< 2s p99** end-to-end. When lag exceeds 5s, the Cache Invalidation Consumer alerts. When lag
exceeds 60s, the search service circuit-breakers to PostgreSQL `LIKE` fallback. See [`CACHING_STRATEGY.md`](CACHING_STRATEGY.md)
for consumer lag thresholds.

### 11.7 Debezium Connector Configuration

| Parameter | Value | Notes |
|---|---|---|
| Captured tables | `public.order_events`, `public.orders`, `public.stock_slots`, `public.products`, `public.transactions` | Expand as needed |
| Heartbeat interval | 30s | Detects connector health when no changes occur |
| Snapshot mode | `initial` | Full snapshot on first start, then CDC only |
| SMT transforms | `unwrap` + `route by topic` | Extracts payload, routes to Redpanda topic per table |
| Key serialization | JSON (Stage 1) → Avro (Stage 2) | Schema from registry |
| Value serialization | JSON (Stage 1) → Avro (Stage 2) | Schema from registry |

### 11.8 Late-Arriving CDC Events

CDC events with timestamps > 60s behind current time are handled per consumer:

| Consumer | Handling | Rationale |
|---|---|---|
| Cache invalidation | Process immediately regardless of timestamp | Cache only cares about latest value |
| Search index sync | Process with `last_modified` timestamp ordering | Typesense handles out-of-order writes at document level |
| Analytics | Tag with `late_arrival: true` and process in separate batch | Avoids polluting real-time dashboards with stale data |
| S3 cold storage | Written to partition by event_time, not process_time | Parquet partition pruning unaffected |

### 11.9 Delivery Semantics per Pipeline

| Pipeline | Semantics | Reason | Idempotency Mechanism |
|---|---|---|---|
| Cache invalidation | At-least-once | Idempotent (latest value wins) | Value + TTL |
| Search index sync | At-least-once | Idempotent (document upsert) | Document-level upsert |
| Analytics events | At-least-once with dedup | Low-durability requirement | `event_id` + `processed_webhooks` table |
| Payout settlement | Exactly-once (Saga + idempotency) | Financial — no duplicates allowed | `RiderEarning(order_id)` UNIQUE, Temporal saga |
| Notification delivery | At-least-once | Best-effort acceptable | Provider-level dedup ID |

---

## 12. API Design

### 12.1 Conventions

| Convention | Standard | Rationale |
|---|---|---|
| Protocol | HTTP REST | Universal, cacheable, no client library required |
| Versioning | Date-based (`Accept-Version: 2026-07-01`) | Clearer than semantic version for API contracts |
| Prefix | `/v1/` | Standard API prefix (v1 is the first iteration; Accept-Version header handles breaking changes per API_VERSIONING.md) |
| Format | JSON | Standard for mobile clients |
| Error format | `{ error: { code, message, details } }` | Machine-readable error codes |
| Idempotency | `X-Idempotency-Key` header | Safe retry on network failures |
| Pagination | Cursor-based (`?cursor=...&limit=50`) | Stable under write load |

### 12.2 Service Registry

| Service | Port | Prefix | Auth |
|---|---|---|---|
| API Gateway | 3000 | `/health`, `/auth` | None |
| Catalog | 3001 | `/v1/catalog` | JWT |
| Order | 3002 | `/v1/orders` | JWT |
| Payment | 3004 | `/v1/payments` | JWT |
| Dispatch | 3007 | `/v1/dispatch` | JWT (Admin) |
| Search | 3010 | `/v1/search` | JWT |
| User | 3014 | `/v1/users` | JWT |
| Cart | 3019 | `/v1/cart` | JWT |

Auth descriptors:
- **JWT**: Standard user authentication token with RBAC claims. Any authenticated user in the required role.
- **JWT (Admin)**: JWT token scoped to the `admin` role only. Non-admin tokens are rejected even if valid.
- **Service-to-service**: No user context. Internal mTLS with short-lived service account tokens.

### Health Check Probes

Every service exposes three endpoints for Kubernetes pod lifecycle management:

| Endpoint | Purpose | Success Criteria |
|---|---|---|
| `GET /healthz` | Liveness — is the process alive? | Returns 200 if process is running (no dependency check) |
| `GET /readyz` | Readiness — can the service handle traffic? | Returns 200 only if ALL dependencies (DB, Redis, downstream) are reachable |
| `GET /livez` | Startup — has initialization completed? | Returns 200 if migration, cache-warming, and connection pool setup are done |

The API Gateway `/health` endpoint (documented in API_CONTRACT_MATRIX.md:258) aggregates all upstream `/readyz` probes and returns the minimum status across the cluster.

### 12.3 Contract Testing (PACT)

Every consumer-driven contract lives in `packages/api/__pacts__/`. The API Gateway validates all incoming requests against these contracts. A change that breaks a contract fails CI before it reaches production.

> Full API reference: [`docs/API.md`](API.md). Contract matrix: [`docs/API_CONTRACT_MATRIX.md`](API_CONTRACT_MATRIX.md). Versioning policy: [`docs/API_VERSIONING.md`](API_VERSIONING.md).

---

## 13. State Management

### 13.1 Client-Side (Mobile Apps)

| Concern | Mechanism | Rationale |
|---|---|---|
| Server state | RTK Query (`@faltu/api`) | Cache invalidation via tags, background refetch, optimistic updates |
| Auth state | Firebase Auth listener + Redux slice | Single source of truth for current user |
| UI state | React local state (useState) | Component-scoped: no global store for form inputs |
| Persistent state | AsyncStorage | Cart, preferences, draft data |

RTK Query cache tags follow a strict convention: `{type, id}`. Invalidating a tag refetches every query tagged with it. This is the sole mechanism for cross-component cache synchronisation.

**Optimistic updates:** Mutations that affect the current user's data (cart add/remove, order cancel) apply optimistically with rollback on failure. Mutations that affect other users' data (ratings, reviews) wait for server confirmation.

### 13.2 Server-Side (Services)

| Layer | Mechanism |
|---|---|
| Service instance | Stateless — no in-memory state beyond config |
| Session | Redis (BFF session store, Stage 2) |
| Rate limit | Redis (token bucket, per-IP + per-user) |
| Inventory | Redis DECR (atomic), PostgreSQL snapshot for reconciliation |
| GeoHash | Redis (sorted sets, O(log N) kRing queries) |

### 13.3 Eventual Consistency

| Path | Consistency Model | Lag Bound |
|---|---|---|
| Order → Search index | CDC (Debezium → Redpanda → Typesense) | < 2s |
| Order → Analytics | Async event on Redpanda | < 5s |
| Order → Payout batch | Temporal scheduled workflow | Weekly |
| Rider location → Buyer app | Real-time (Firestore snapshot) | < 500ms |

---

## 14. Configuration & Environment Variables

### 14.1 Configuration Hierarchy

```
CLI flags (highest) > .env file > .env.example defaults > hardcoded defaults (lowest)
```

### 14.2 Key Variables

| Variable | Required | Purpose |
|---|---|---|
| `DATABASE_URL` | Yes | PostgreSQL connection |
| `REDIS_URL` | Yes | Primary Redis instance |
| `KAFKA_BROKER` | Yes | Redpanda broker |
| `OTP_HMAC_SECRET` | Yes | Token signing |
| `FIREBASE_PROJECT_ID` | Yes | Firebase project |
| `RATE_LIMIT_MAX` | No | API Gateway rate limit (default 200) |

> Full reference (80+ variables): [`docs/ENV.md`](ENV.md). Service-specific examples in `apps/backend/**/.env.example` and `apps/**/.env.example`.

### 14.3 Multi-City Config (Stage 2+)

| Phase | Component | Notes |
|---|---|---|
| MVP | Hardcoded JSON | Single city (Gurgaon) |
| Phase 1 | Config structs in code | TypeScript interfaces, file-based |
| Phase 2 | Redis-backed config | Admin-app config editor, OrderEvent audit trail |

> Deep-dive: [`docs/MULTI_CITY_CONFIG.md`](MULTI_CITY_CONFIG.md).

---

## 15. Security

### 15.1 Layered Security Model

```mermaid
graph TB
    subgraph T["Layer 1: Transport"]
        TLS[TLS 1.3]
        CP[Certificate Pinning<br/>SPKI + dual-CA]
    end
    subgraph A["Layer 2: Authentication"]
        FA[Firebase Auth<br/>Phone OTP → Passkey]
        DP[DPoP Sender-Constrained Tokens]
    end
    subgraph API["Layer 3: API Security"]
        Z[Zod Input Validation]
        RL[Redis Token Bucket Rate Limiting]
        CORS[CORS + Helmet Headers]
        ID[Idempotency Keys]
    end
    subgraph D["Layer 4: Data Security"]
        AES[AES-256 at Rest]
        PII[Column-Level Encryption<br/>(searched via hash)]
        SM[GCP Secret Manager<br/>90-day rotation]
    end
    subgraph B["Layer 5: Business Security"]
        F[Fraud Detection<br/>Rules + ML + LLM]
        WH[Webhook HMAC-SHA256<br/>crypto.timingSafeEqual]
        RBAC[RBAC + ReBAC]
    end
    T --> A --> API --> D --> B
```

| Layer | Implementation |
|---|---|
| **Transport** | TLS 1.3 in transit, SPKI certificate pinning with dual-CA backup |
| **Authentication** | Firebase Auth (phone OTP), migrating to Passkey (WebAuthn). DPoP for sender-constrained tokens |
| **API Security** | Zod input validation on every endpoint. Redis-backed token bucket rate limiting. CORS + Helmet headers |
| **Data Security** | AES-256 at rest. Column-level PII encryption (searched via hash, never plaintext). GCP Secret Manager with 90-day rotation |
| **Business Security** | Fraud detection (3-tier: rules + ML + LLM). HMAC-SHA256 webhook verification with `crypto.timingSafeEqual` |

### 15.2 Prohibited Patterns

| Pattern | Why |
|---|---|
| Float arithmetic for money | Rounding errors in financial calculations |
| String comparison for HMAC | Timing side-channel vulnerability — use `crypto.timingSafeEqual` |
| Business logic in API Gateway | Blast radius increases, testing becomes harder |
| Direct DB access across services | Violates bounded context encapsulation |
| Secrets in `.env` committed to git | Credential leak — use GCP Secret Manager |

> Full security model: [`docs/SECURITY.md`](SECURITY.md) — covers auth flows, compliance (PCI DSS 4.0, DPDP Act, FSSAI), certificate pinning, deep-link validation, and incident response.

---

## 16. Performance

### 16.1 Per-Service Latency Budgets

**Critical path (order lifecycle):**

| Step | Budget (p99) | Owner | Notes |
|---|---|---|---|
| API Gateway proxy | < 10ms | Gateway | No business logic — pure middleware |
| Order creation | < 100ms | Order Service | Validation + state transition + audit append |
| Payment session creation | < 2s | Payment Service | Dominated by PSP round-trip (Razorpay) |
| Rider assignment | < 60s | Delivery Matching | H3 kRing + multi-factor scoring |
| Location write | < 50ms | Location Ingestion | H3 encode + Firestore/Redpanda write |

**Discovery path:**

| Step | Budget (p99) | Owner | Notes |
|---|---|---|---|
| Search query | < 50ms | Typesense + Search Service | Sub-20ms typical for Typesense |
| Catalog query | < 100ms | Catalog Service | Redis-cached for hot items |
| Cart operation | < 200ms | Cart Service | Redis hot-path, PostgreSQL fallback |
| Serviceability check | < 10ms | Serviceability | In-memory O(1) GeoHash — no DB call |

### Inter-Service Timeout Budgets

| Caller | Callee | Timeout | Notes |
|---|---|---|---|
| Order | Payment | 3s | Payment PSP calls have their own 5s timeout |
| Order | Delivery Matching | 1s | Fast scoring path |
| Order | Picker | 2s | Availability check |
| Order | Fraud Detection | 1s | Synchronous check; async flow for deep analysis |
| Cart | Inventory | 500ms | Redis-backed, should be fast |
| Cart | Pricing | 500ms | Cache-hit path |
| Payment | Fraud Detection | 2s | Risk scoring |
| Dispatch | Logistics | 1s | ETA computation |
| Delivery Matching | Location Ingestion | 500ms | H3 nearest-rider query |
| Search | Catalog | 2s | Availability data |
| AI Gateway | Cart | 2s | Intent → cart operation |
| AI Gateway | Order | 2s | Intent → order lookup |
| AI Gateway | Search | 3s | Voice search with RRF |

These budgets are the caller-side timeout. If the callee exceeds this, the caller MUST return a 503 or fallback. Timeouts are configured per-call in TanStack Query's `queryOptions` for client-initiated requests and in the Resilience package (`@faltu/resilience`) for service-to-service calls.

### 16.2 Key Performance Rules

1. **Analytics never touches the hot path.** If an analytics query impacts order throughput, it is a bug.
2. **Redis is not a database.** All data in Redis must be recoverable from PostgreSQL or event replay.
3. **Typesense indexes are rebuilt from PostgreSQL CDC** — Typesense is the search layer, not the data layer.
4. **Firestore visibility is limited to clients.** No service reads from Firestore.
5. **Right-size before scaling up.** Measure p99 latencies and CPU/memory before adding capacity.

### 16.3 Caching Strategy

| Cache | TTL | Location | Invalidation |
|---|---|---|---|
| Catalog (hot items) | 60s | Redis | Write-through on price/stock change |
| Serviceability GeoHash | 24h | Redis | Rebuilt on store open/close |
| ETA results | 30s | Redis | Cleared on route deviation |
| Rate limit counters | Window-based | Redis | TTL equals window duration |

---

## 17. Scalability

### 17.1 Monolith Scaling (Stage 1)

In Stage 1, the monolith is the single scale unit. Extract to standalone services only when thresholds are crossed (see §3.3).

| Component | Strategy | Unit of Scale |
|---|---|---|
| Monolith | Stateless HTTP replicas behind LB (Stage 1 module set) | Per instance |
| WS Gateway | Stateless replicas behind LB | Per instance |
| Redis | Memory-tiered (hot/warm/cold) + Cluster mode | Per shard |
| Redpanda | Partition by city + tiered storage | Per partition |
| ScyllaDB | Linear node addition, no manual sharding | Per node |
| PostgreSQL | Read replicas, pg_partman for partitioning | Per table partition |

### Auto-Scaling Configuration (Stage 1)

| Component | Metric | Target Threshold | Min Replicas | Max Replicas |
|---|---|---|---|---|
| Monolith | CPU | > 70% | 2 | 10 |
| WS Gateway | CPU | > 70% | 1 | 5 |

### 17.2 Extracted Service Scaling (Stage 2+)

When a module is extracted to a standalone service, it gets its own auto-scaling configuration:

| Service Type | Metric | Target | Strategy |
|---|---|---|---|
| Stateless (Catalog, Search, User, Notification) | CPU | > 75% | Replicas behind LB |
| Stateful (Order, Payment, Dispatch, Inventory) | CPU + Memory | > 60% CPU or > 75% Memory | Read replicas, write master |
| Event consumers | Queue depth | > 1000 messages | Per partition lag |

### 17.2 Data Scaling

| Data Type | Growth Rate (Stage 1) | Scaling Approach |
|---|---|---|
| Orders | 10,000/day | pg_partman monthly partitions |
| GPS events | 2,000 writes/s | ScyllaDB linear scaling |
| Search index | 50K products/city | Typesense shard by city |
| Event stream | 100K events/day | Redpanda partition by city |
| Analytics events | 500K events/day | ScyllaDB (hot), S3 (cold via tiering) |

### 17.3 Multi-City Architecture (Stage 2+)

Each city is a semi-independent deployment:
- **Shared:** API Gateway, User service, Analytics, Payout, Temporal
- **Per-city:** Redpanda partition, Typesense shard, PostgreSQL read replicas
- **Isolated:** Redis instance (latency-sensitive), ScyllaDB cluster (write-heavy)

### Bulkhead / Thread Pool Isolation

Each service maintains separate connection pools per downstream dependency:

```
Service Process
    ├── HTTP Client Pool (all outbound requests)
    │   ├── Pool A: Primary DB (max 20 connections)
    │   ├── Pool B: Redis (max 10 connections)
    │   ├── Pool C: Downstream Service A (max 10 connections)
    │   └── Pool D: Downstream Service B (max 10 connections)
    └── Event Consumer Pool
        └── Redpanda consumer (max 10 concurrent messages)
```

Pool exhaustion in one dependency does not starve others. Configure via `@faltu/resilience` BulkheadPolicy (package scaffolded at `packages/resilience/src/bulkhead.ts` with configurable maxConcurrent and queueSize per pool).

---

## 18. Reliability

### 18.1 Availability Targets

| System | Target | Measurement |
|---|---|---|
| Overall platform | 99.9% (6 AM – midnight) | Buyer-facing order success rate |
| Core services | 99.95% | Internal p99 latency within budget |
| Discovery services | 99.5% | Search and catalog response rate |
| Financial processing | 99.99% | Settlement accuracy — zero tolerance for errors |

### 18.2 Degradation Mode

Every service must define explicit fallback behaviour for each downstream dependency failure:

| Dependency | Fallback |
|---|---|
| ETA Service | Static lookup table (store_type × time_of_day → p75 historical). Show "approximately X min" |
| Routing Engine | Haversine distance × average speed × 1.3 road-correction factor |
| Payment Processor | Do not block the order. Place in `PENDING_PAYMENT`, queue retry via event bus (1s, 2s, 4s), alert at 30s |
| Location Service | Drop GPS events older than 10s on consumer. Stale data is worse than no data |
| ML Inference | Fall back to routing-only ETA, then to historical zone median |
| Search Index | Fall back to PostgreSQL `LIKE` query (degraded but functional) |
| Product Assortment | Serve stale index data with "prices may vary" disclaimer |

### Load Shedding Strategy

Under extreme load (> 3× normal traffic), the system degrades in priority order:

| Priority | Feature | Degradation Behavior | Recovery |
|---|---|---|---|
| 1 (drop first) | Recommendations | Return empty or cached recommendations | Queue depth < 1000 for 30s |
| 2 | Search suggestions | Disable autocomplete, require explicit search | Normal load for 60s |
| 3 | Ratings & Reviews | Hide review count, serve from cache | Normal load for 60s |
| 4 | Analytics batching | Increase sample rate from 1:1 to 1:100 | Queue depth < 5000 |
| 5 | Push notifications | Batch and delay delivery | Normal load for 120s |
| 6 (never drop) | Checkout & Payment | Full functionality — always serve | N/A |

Implement via `@faltu/resilience` PriorityQueue (package scaffolded at `packages/resilience/src/priority-queue.ts`). Feature flag gate per service. Shedding activates automatically when request rate exceeds per-service threshold (configurable per service via env var `LOAD_SHEDDING_THRESHOLD`).

### 18.3 Circuit Breakers

| Service Call | Failure Threshold | Reset Timeout | Half-Open Max Requests |
|---|---|---|---|
| Order → Payment | 5 consecutive failures | 30s | 3 |
| Order → Delivery Matching | 5 consecutive failures | 60s | 3 |
| Catalog → Inventory | 10 consecutive failures | 15s | 5 |
| Order → Picker | 5 failures | 30s | 3 |
| Order → Fraud Detection | 3 failures | 60s | 2 |
| Dispatch → Logistics | 5 failures | 30s | 3 |
| Cart → Inventory | 10 failures | 15s | 3 |
| Payment → Fraud Detection | 3 failures | 60s | 2 |
| Delivery Matching → Location Ingestion | 5 failures | 30s | 3 |
| Search → Catalog | 10 failures | 15s | 5 |
| AI Gateway → Cart | 5 failures | 30s | 3 |
| AI Gateway → Order | 5 failures | 30s | 3 |
| AI Gateway → Search | 10 failures | 15s | 5 |

A tripped circuit breaker returns `503 Service Unavailable` with `Retry-After` header. The caller must respect this and fall back to its degradation mode.

### Service-to-Service Retry Policies

All synchronous HTTP calls between services use exponential backoff with jitter via `@faltu/resilience`:

| Parameter | Default | Idempotent Requests | Non-Idempotent Requests |
|---|---|---|---|
| Max retries | 3 | 3 (on 408/429/5xx) | 0 |
| Initial backoff | 100ms | 100ms | N/A |
| Max backoff | 3s | 3s | N/A |
| Multiplier | 2x | 2x | N/A |
| Jitter | ±25% | ±25% | N/A |
| Retry-on status | 408, 429, 502, 503, 504 | Same | N/A |

Non-idempotent requests (POST creates, PATCH updates) are NEVER retried automatically. Client should surface the error and let the user retry. Idempotent requests use `X-Idempotency-Key` — the retry sends the same key, the server deduplicates.

---

## 19. Observability

### 19.1 Structured Logging

Every service outputs structured JSON logs (not free-text). Schema:

| Field | Type | Description |
|---|---|---|
| `timestamp` | ISO-8601 | Log event time |
| `level` | `info` / `warn` / `error` / `fatal` | Severity |
| `service` | string | Service name |
| `correlation_id` | UUID v4 | Request trace from API Gateway |
| `message` | string | Human-readable summary |
| `error` | object | Stack trace, error code (on error only) |
| `duration_ms` | int | Request processing time |
| `user_id` | string | Authenticated user (redacted if PII) |

Logs are collected via OpenSearch with 30-day retention. Error logs alert via PagerDuty.

### 19.2 Distributed Tracing

| Component | Implementation |
|---|---|
| Trace propagation | W3C `traceparent` header + `X-Correlation-ID` |
| Sampling | Head-based: 100% for error traces, 10% for success |
| Export | OpenTelemetry collector → OpenSearch / Jaeger |
| Trace context | `trace_id` (technical), `correlation_id` (business entity) |

**Stage 1 (lightweight):** Manual `X-Correlation-ID` propagation via HTTP headers. p50/p95/p99 latency extracted from structured JSON logs via OpenSearch aggregation. No OpenTelemetry SDK instrumentation — deferred to Stage 2. APM coverage is limited to endpoint-level latency from logs.

**Stage 2+:** Full OpenTelemetry SDK instrumentation in Go services (Go OTel SDK), OTel collector DaemonSet, Jaeger or Tempo for trace storage, Datadog or Grafana Cloud for APM UI. Trace sampling: 100% error, 10% success at ingress gateway.

### Span Naming & Attributes

| Convention | Rule | Example |
|---|---|---|
| Span name | `{resource}.{operation}` | `order.create`, `payment.capture` |
| Attributes | `service.{name,version,environment}`, `request.{method,path,status}`, `call.{target_service,target_endpoint}` | `service.name=order-service` |
| Baggage | `x-baggage-user-id`, `x-baggage-store-id` propagated to downstream spans | — |

Sampling: 100% of traces with error status, 10% of success traces at the gateway, adjust per service.

### 19.3 Metrics

| Category | Key Metrics | Collection |
|---|---|---|
| Business | Orders/min, conversion rate, avg delivery time | Prometheus + Redpanda analytics stream |
| Request | p50/p95/p99 latency, error rate, request rate | Prometheus per service |
| System | CPU, memory, disk, network | Node exporter + Prometheus |
| Redis | Hit rate, eviction rate, memory usage | Redis INFO / Prometheus exporter |
| Database | Query time, connection pool, replication lag | pg_stat_statements, Prometheus |

### Per-Service RED Dashboards

Every service in production gets a dedicated Grafana dashboard with RED (Rate, Errors, Duration) metrics:

| Panel | Query | Purpose |
|---|---|---|
| **Request Rate** | `sum(rate(http_requests_total{service="$service"}[5m]))` | Traffic volume per endpoint |
| **Error Rate** | `sum(rate(http_requests_total{service="$service", status=~"5.."}[5m])) / sum(rate(http_requests_total{service="$service"}[5m]))` | Error ratio per endpoint |
| **p50/p95/p99 Latency** | `histogram_quantile(0.99, sum(rate(http_request_duration_seconds_bucket{service="$service"}[5m])) by (le))` | Latency distribution |
| **Saturation** | Per-service: DB pool %, queue depth, cache hit rate, goroutine count | Resource pressure |
| **Upstream Calls** | `histogram_quantile` on outbound HTTP calls | Downstream dependency health |

Dashboards are auto-provisioned via Grafana provisioning API when a new service is deployed. See `SLA_SLO.md:150-157` for the SLO dashboard layout.

### Database Query Performance Baselines

| Metric | Target | Tool |
|---|---|---|
| Index hit ratio (read) | > 99% | `pg_stat_user_tables.idx_scan / (seq_scan + idx_scan)` |
| Cache hit ratio | > 95% | `pg_stat_database.blks_hit / (blks_hit + blks_read)` |
| Query time (p99) | < 10ms for indexed queries, < 50ms for complex joins | `pg_stat_statements` + `auto_explain` |
| Active connections | < 80% of pool max | `pg_stat_activity` |
| Replication lag | < 1s | `pg_stat_replication.replay_lag` |

CI gate: Any new migration that introduces a sequential scan on a table > 10K rows must be reviewed. Run `EXPLAIN ANALYZE` on all queries in new PACT contracts.

### Zero-Downtime Migration Strategy

| Operation | Strategy | Tool / Pattern |
|---|---|---|
| Add column | `ALTER TABLE ... ADD COLUMN` (non-NOT NULL, no default) | Standard SQL |
| Add column with default | Backfill in batches (10K rows per batch), then set NOT NULL | Batch update job |
| Add index | `CREATE INDEX CONCURRENTLY` (never block reads/writes) | Standard SQL |
| Drop index | `DROP INDEX CONCURRENTLY` | Standard SQL |
| Rename column | Add new column → dual-write → backfill → drop old column | Expand-contract pattern |
| Add NOT NULL | Add constraint WITH `NOT VALID`, validate in batches | Batch validation |
| Table partitioning | Use `pg_partman` with trigger-based partitioning | `pg_partman` extension |

All migrations are run through CI and must be reversible. Rollback = run the inverse migration.

### 19.4 Alerting

| Alert | Condition | Severity | Channel |
|---|---|---|---|
| Order SLA breach | p95 > 10 min over 5 min window | P0 | PagerDuty + Slack |
| Service down | Health check fails 3 consecutive times | P1 | PagerDuty |
| Error rate spike | 5xx rate > 1% over 5 min | P1 | PagerDuty |
| Circuit breaker open | Any breaker trips | P2 | Slack |
| Redis memory high | Memory > 80% of max | P2 | Slack |

> Operations: [`docs/RUNBOOK.md`](RUNBOOK.md), [`docs/INCIDENT_MANAGEMENT.md`](INCIDENT_MANAGEMENT.md), [`docs/REALTIME_OPS_DASHBOARD.md`](REALTIME_OPS_DASHBOARD.md).

### 19.5 Backpressure & Service-Level Rate Limiting

Rate limiting exists at two layers: the API Gateway (external, per-IP/per-user) and the service mesh (internal, per-service). The gateway protects the platform from bad clients; the mesh protects downstream services from noisy neighbours.

#### Layer 1: API Gateway (External)

| Limit | Scope | Rate | Mechanism |
|---|---|---|---|
| Per-IP | Unauthenticated requests | 100/min | Redis token bucket |
| Per-user | Authenticated user | 200/min | Redis token bucket, keyed on `userId` |
| Per-endpoint | POST /v1/orders | 20/min per user | Redis token bucket, keyed on `userId + path` |
| Burst | Short spike allowance | 2× sustained rate | Token bucket `burst` parameter |

429 responses include `Retry-After` header and structured error body.

#### Layer 2: Service-Level (Internal — App-Layer)

Each downstream service declares its maximum concurrency. The calling client enforces this via circuit breaker and retry-with-backoff (opossum pattern). No mesh required in Stage 1-2:

| Service | Max Concurrency | Queue Depth Alert | Degradation Action |
|---|---|---|---|
| Order | 200 | > 100 | Return `503 DEGRADED` to caller |
| Payment | 50 | > 25 | Return `503 PAYMENT_DEGRADED` — caller queues payment pending |
| Inventory | 500 | — | Best-effort — caller falls back to PostgreSQL read |
| Search | 100 | > 50 | Return `503 SEARCH_DEGRADED` — caller falls back to PostgreSQL `LIKE` |
| Logistics / ETA | 100 | > 50 | Return `503 ETA_DEGRADED` — caller uses static lookup table |
| Location Ingestion | 200 writes/s | > threshold | Drop oldest events (stale GPS is worse than no GPS) |

#### Queue Depth Backpressure

Every service exposes a `/metrics` endpoint (Prometheus) that includes `queue_depth` — the number of in-flight requests currently queued. When queue depth exceeds the alert threshold:

1. The service begins returning `503 SERVICE_UNAVAILABLE` for low-priority requests (catalog browse, history queries).
2. The API Gateway detects the 503 and routes traffic to healthy instances.
3. If all instances are at capacity, the gateway returns `503 UPSTREAM_DOWN` to the client.
4. SRE is alerted when any service spends > 30s in `degraded` mode per 5min window.

#### Circuit Breaker Integration

When a circuit breaker opens (see §18.3), the caller does not retry. It degrades immediately. This prevents cascading backpressure — a slow Payment service does not cause the Order service to accumulate a queue of timed-out requests.

---

## 20. Error Handling

### 20.1 Global Error Contract

All services follow a uniform error response format:

```json
{
  "error": {
    "code": "INSUFFICIENT_STOCK",
    "message": "Product 'Whole Milk' (sku# WM-001) has only 2 units available; 5 requested.",
    "details": {
      "sku": "WM-001",
      "available": 2,
      "requested": 5
    }
  }
}
```

| Error Code | HTTP Status | Meaning |
|---|---|---|
| `VALIDATION_ERROR` | 400 | Zod schema validation failed |
| `UNAUTHORIZED` | 401 | Missing or invalid JWT |
| `FORBIDDEN` | 403 | Valid JWT but insufficient RBAC role |
| `NOT_FOUND` | 404 | Resource does not exist |
| `CONFLICT` | 409 | State transition rejected (e.g., cancel already-delivered order) |
| `INSUFFICIENT_STOCK` | 409 | Stock check failed at checkout |
| `RATE_LIMITED` | 429 | Token bucket exhausted |
| `DEPENDENCY_FAILURE` | 502 | Downstream service returned error |
| `SERVICE_UNAVAILABLE` | 503 | Circuit breaker open or service in degradation |
| `IDEMPOTENCY_MISMATCH` | 422 | Same key, different request body |

### 20.2 Retry Policy

| Scenario | Strategy | Max Retries | Backoff |
|---|---|---|---|
| Payment session creation | Exponential backoff | 3 | 1s, 2s, 4s |
| Payment webhook processing | At-least-once (redeliver) | 10 (then DLQ) | 30s (Redpanda retry) |
| Payout job (idempotent) | Exponential backoff | 5 | 10s, 30s, 60s, 120s, 300s |
| Transient DB error | Exponential backoff | 3 | 100ms, 200ms, 400ms |
| Circuit breaker call | No retry (caller degrades) | 0 | N/A |

**Payment PSP Polling Retry Policy (async status polling):**

| Parameter | Value |
|---|---|
| Max retries | 5 |
| Initial backoff | 5s |
| Max backoff | 120s |
| Multiplier | 2x |
| Jitter | ±25% |
| Retry-on conditions | PSP returned `processing`, `pending`, or no response after 5s |
| Circuit breaker | Open after 3 consecutive timeouts, reset after 60s |
| Escalation | After max retries → webhook `payment.processing_stuck` → manual review |

The poller checks PSP payment status every backoff interval. Success or terminal failure ends the retry loop.

### 20.3 Non-Retriable Errors

| Error Type | Action |
|---|---|
| Validation error (400) | Return to caller immediately |
| Authorization error (401/403) | Return to caller — retry will not succeed |
| Conflict error (409) | Return to caller — requires user action |
| Not found (404) | Return to caller — resource may have been deleted |

---

## 21. Validation Strategy

### 21.1 Layers of Validation

| Layer | Tool | Scope |
|---|---|---|
| API Gateway | JWT validation, rate limiting | Structural: is this a valid request? |
| Service input | Zod schema | Contract: does the request match the API contract? |
| Service domain | TypeScript types + state machine | Domain: is this transition allowed? |
| Database | Prisma schema + PostgreSQL constraints | Persistence: does the data satisfy integrity rules? |

### 21.2 Zod Validation Rules

- Every `POST`/`PUT`/`PATCH` endpoint validates with Zod.
- Schemas live in the service's `validators.ts`.
- Shared schemas (pagination, date ranges) live in `@faltu/types`.
- Validation errors return `400 VALIDATION_ERROR` with field-level details.

### 21.3 State Machine Validation

The formal order state machine (ADR-002) enforces:
- Every transition must be a legal edge in the directed graph.
- Unknown or illegal status throws a hard-fail `400 CONFLICT`.
- The state machine is a shared package (`@faltu/order-state-machine`) consumed by Order service, API Gateway, and client apps.

> Full state machine: [`docs/ORDER_STATE_MACHINE.md`](ORDER_STATE_MACHINE.md).

---

## 22. Testing Strategy

### 22.1 Testing Pyramid

| Level | Scope | Tooling | CI Gate |
|---|---|---|---|
| Unit (70%) | Individual functions, pure logic | Vitest / Jest | `pnpm test` |
| Integration (20%) | Service + database, service + API | Supertest + testcontainers | `pnpm test:integration` |
| Contract (5%) | Consumer-driven PACT tests | PACT JS | `pnpm test:pact` |
| E2E (5%) | Full flow across services | Playwright / Detox | `pnpm test:e2e` |

### 22.2 Chaos Engineering (Stage 2+)

| Scenario | Target | Frequency |
|---|---|---|
| Payment service unavailable | Order → Payment degradation path | Weekly |
| Redis failover | Inventory hot path | Weekly |
| Redpanda broker failure | Event-driven flows | Bi-weekly |
| ETA service timeout | Delivery matching fallback | Monthly |

> Full testing strategy: [`docs/TESTING_STRATEGY.md`](TESTING_STRATEGY.md). Load testing: [`docs/LOAD_TESTING.md`](LOAD_TESTING.md). Experimentation: [`docs/AB_TESTING.md`](AB_TESTING.md).

---

## 23. Coding Standards

### 23.1 General

| Rule | Standard |
|---|---|
| Language | TypeScript 7 (strict mode) for Node.js services |
| Formatting | Prettier (config in `.prettierrc`) |
| Linting | ESLint with `@typescript-eslint` strict ruleset |
| No `any` | Explicit types everywhere. Use `unknown` + type guard where necessary |
| No `console.log` | Use `@faltu/resilience` structured logger |
| Imports | `import type` for type-only imports; path aliases via `tsconfig` paths |

### 23.2 Naming Conventions

| Construct | Convention | Example |
|---|---|---|
| Files | `kebab-case.ts` | `order-service.ts` |
| Classes | PascalCase | `OrderService` |
| Functions | camelCase | `createOrder()` |
| Constants | UPPER_SNAKE | `PAYMENT_CONFIRMED` |
| Types/Interfaces | PascalCase | `OrderCreateRequest` |
| Enum values | SCREAMING_SNAKE | `OrderStatus.CANCELLED` |
| Database columns | snake_case | `order_id`, `created_at` |

### 23.3 Prohibited Patterns

- **`any` type** — defeats type checking. Use `unknown` and narrow.
- **Magic strings** — status values, event types, error codes are typed constants.
- **Direct `process.env` access** — config is validated and injected at bootstrap.
- **Circular dependencies** — caught by ESLint `import/no-cycle`.
- **Side effects in constructors** — makes testing impossible.

---

## 24. Git Workflow & Release Process

### 24.1 Branch Naming

| Branch | Naming | Base |
|---|---|---|
| Feature | `feat/<issue-number>-<description>` | `main` |
| Bug fix | `fix/<issue-number>-<description>` | `main` |
| Chore | `chore/<description>` | `main` |
| Hotfix | `hotfix/<description>` | `main` |
| Release | `release/v<version>` | `develop` |

### 24.2 PR Requirements

| Requirement | CI Gate |
|---|---|
| Types pass | `pnpm typecheck` |
| Tests pass | `pnpm test` (unit + integration) |
| Lint passes | `pnpm lint` |
| PACT contracts verified | `pnpm test:pact` |
| Build succeeds | `pnpm build` |
| No `.env` committed | `pnpm eco audit --enforce-delta` |

### 24.3 Release Cadence

| Type | Frequency | Process |
|---|---|---|
| Patch | As needed (max 1/week) | Hotfix branch → merge to main → tag |
| Minor | Weekly | Merge to main → release branch → version bump |
| Major | Quarterly | Feature freeze → staging → full regression → release |

### 24.4 Versioning

- **Date-based for APIs:** `Accept-Version: 2026-07-01`. Sunset: 90-day deprecation notice.
- **Semantic for packages:** SemVer for `@faltu/*`. Breaking change = major bump.

> Full contributing guide: [`docs/CONTRIBUTING.md`](CONTRIBUTING.md). Changelog: [`docs/CHANGELOG.md`](CHANGELOG.md). API versioning: [`docs/API_VERSIONING.md`](API_VERSIONING.md).

### 24.5 CI/CD Pipeline Design

| Stage | Tool | What It Runs | Gate |
|---|---|---|---|
| **Commit** | GitHub Actions | `pnpm install --frozen-lockfile`, typecheck, lint, unit tests | PR cannot merge on failure |
| **Build** | Docker / GitHub Actions | Production build, container image build, SBOM generation | Image tagged with commit SHA |
| **Test** | CI runner + PACT | Integration tests, PACT contract verification, `EXPLAIN ANALYZE` on migration queries | Sequential scan on table > 10K rows = fail |
| **Deploy** | GitHub Actions + Terraform | Blue-green (Stage 1: Docker Compose swap) or rolling (Stage 2+: K8s) | Error budget > 25% required to proceed |
| **Verify** | Smoke test + canary metrics | `curl /healthz`, p95 latency < 2× baseline, error rate < 0.1% | Auto-rollback if thresholds breached |

**Artifact flow:**
```
Commit → pnpm build → Docker image → Container Registry → deploy to staging → smoke test → promote to prod
```

**Database migrations** run as a separate CI stage before app deployment: `prisma migrate deploy` with a read-only health check between batches. Rollback = re-run previous migration.

**Environment promotion:**
| Step | Action | Verification |
|---|---|---|
| 1. Image built | Tagged `:<commit-sha>` and `:<branch>-latest` | SBOM generated, container scan passes |
| 2. Deploy to staging | `terraform apply` on staging workspace | Smoke test + PACT verification |
| 3. Deploy to prod canary | 1% traffic via load balancer weight | 10 min observation, error budget check |
| 4. Graduated rollout | 10% → 25% → 50% → 100% at 5-min intervals | Auto-halt if error rate spikes > 2× baseline |
| 5. Finalize | Promote canary to stable | Tag release, update CHANGELOG |

**Tools (Stage 1):** GitHub Actions, Docker Compose, `.env.staging` / `.env.production` files.
**Tools (Stage 2+):** Terraform, GKE/Cloud Run, Artifact Registry, ArgoCD or Cloud Deploy.

---

## 25. Deployment Strategy

### 25.1 Implementation Stages

| Stage | Focus | Infrastructure | Services Deployed |
|---|---|---|---|
| **Stage 1 — MVP** | Single-city 10-min delivery | Docker Compose, Firebase, PostgreSQL, Redis, Temporal, Redpanda | 13 Core Fulfilment |
| **Stage 2 — Growth** | Multi-city, discovery, AI | K8s/Cloud Run, Typesense, ScyllaDB, Qwen2, WebSocket push layer | +10 Discovery |
| **Stage 3 — Scale** | Event-sourcing, multi-region | CQRS, Feast ML, per-city clusters, service mesh evaluation | +3 Ecosystem |
| **Stage 4 — Next Gen** | AI-native commerce, robotics | AI gateway, MCP consumer gateway, autonomous delivery | AI Shopping Assistant, MCP Gateway |

### 25.2 Graduated Rollout Policy

Every feature flag rollout follows six steps:

1. **Canary (1%)** — 1 hour. Monitor error rates, latency, business metrics
2. **Ring A (10%)** — 4 hours. Validate against SLOs
3. **Ring B (25%)** — 8 hours. Monitor support tickets for regression reports
4. **Ring C (50%)** — 12 hours. Validate against cost budget
5. **Full (100%)** — rollout. Feature flag to `true`
6. **Cleanup** — remove old code path after 7 days stable operation

### 25.3 Infrastructure as Code

| Environment | IaC Tool | Compute | Data Stores | Purpose |
|---|---|---|---|---|
| **dev** | Terraform (local state) | Docker Compose | PostgreSQL, Redis (state+cache), Redpanda, Temporal | Local development, all engineers share the same compose file |
| **staging** | Terraform (GCS state) | Cloud Run or GKE (1 node) | Cloud SQL (small), Memorystore, Redpanda, Temporal | Pre-prod validation, smoke tests, PACT verification |
| **prod** | Terraform (GCS state, locking) | GKE (multi-node, regional) | Cloud SQL HA, Memorystore HA, Redpanda cluster, ScyllaDB | Production traffic, canary deployments |

**Terraform module structure (Stage 2+):**
```
terraform/
  modules/
    networking/       # VPC, subnets, Cloud NAT, firewall rules
    postgres/         # Cloud SQL instance, user, database
    redis/            # Memorystore (state tier + cache tier)
    service/          # Cloud Run service or GKE Deployment + Service
  envs/
    dev/              # backend.tfvars, terraform.tfvars
    staging/
    prod/
```

**Stage 1:** Single `docker-compose.yml` at project root. Environment differences handled via `.env.staging`, `.env.production` files with overrides.

### 25.4 Environment Definitions

| Config | dev | staging | production |
|---|---|---|---|
| **PostgreSQL** | `docker-compose` local | Cloud SQL db-f1-micro, 10GB | Cloud SQL HA, 100GB SSD, read replicas |
| **Redis state** | `docker-compose` local, no eviction | Memorystore 1GB, no eviction | Memorystore HA 4GB, no eviction, cross-zone |
| **Redis cache** | `docker-compose` local, LFU | Memorystore 1GB, LFU | Memorystore HA 8GB, LFU, cross-zone |
| **Redpanda** | `docker-compose` single node | Redpanda 3 nodes (dev tier) | Redpanda cluster, per-city partitions |
| **Secrets** | `.env` file | GCP Secret Manager | GCP Secret Manager + rotation |
| **CI/CD** | `pnpm verify` | GitHub Actions → Cloud Deploy | GitHub Actions → Cloud Deploy + canary |
| **Monitoring** | — | Prometheus + Grafana (same cluster) | Prometheus + Grafana HA, Alertmanager, PagerDuty |

### 25.5 Container Strategy

```dockerfile
# Multi-stage build (example: order-service)
FROM node:24-alpine AS builder
WORKDIR /app
COPY pnpm-lock.yaml ./
RUN pnpm fetch
COPY . .
RUN pnpm build --filter @faltu/order-service

FROM node:24-alpine AS runner
COPY --from=builder /app/apps/backend/order/dist ./dist
CMD ["node", "dist/server.js"]
```

Images are tagged `:<commit-sha>` (unique) and `:<branch>-latest` (rolling). Stage 1 uses Docker Compose with image references; Stage 2+ uses GKE/Cloud Run with Artifact Registry.

### 25.6 Monitoring & Observability Setup

**Stage 1 (Docker Compose):**
```yaml
services:
  prometheus:
    image: prom/prometheus
    volumes: ["./prometheus.yml:/etc/prometheus/prometheus.yml"]
    ports: ["9090:9090"]

  grafana:
    image: grafana/grafana
    ports: ["3001:3000"]
    environment:
      - GF_AUTH_ANONYMOUS_ENABLED=true
```

**Stage 2+ (Kubernetes):**
| Component | Deployment | Config Source |
|---|---|---|
| Prometheus | prometheus-operator Helm chart | Recording rules from SLA_SLO.md |
| Grafana | Grafana Helm chart | Dashboards from SLA_SLO.md |
| Alertmanager | Built into prometheus-operator | Routing from SLA_SLO.md severity tiers |
| OTel Collector | DaemonSet / sidecar | `OTEL_EXPORTER_OTLP_ENDPOINT` env var |
| Fluent Bit | DaemonSet → OpenSearch | Log shipping pipeline |

**Alert routing (all stages):**
```
Prometheus → Alertmanager → P0/P1: PagerDuty (15 min ack)
                         → P2: Slack #alerts channel
                         → P3: Slack #low-priority
```

---

## 26. Backup & Recovery

### 26.1 Backup Schedule

| Data Store | Backup Type | Frequency | Retention |
|---|---|---|---|
| PostgreSQL | pg_dump (logical) | Daily | 30 days |
| PostgreSQL | WAL archiving (continuous) | Real-time | 7 days |
| Redis | RDB snapshot | Every 60 min | 24 hours |
| ScyllaDB | SSTable snapshot | Every 6 hours | 7 days |
| Redpanda | Tiered to S3 | Continuous | 90 days |

### 26.2 Recovery Procedures

| Scenario | RTO | RPO | Procedure |
|---|---|---|---|
| Single service crash | < 5 min | 0 (stateless) | Container restart via Docker/K8s |
| PostgreSQL corruption | < 4 hours | < 1 hour | Restore latest pg_dump + replay WAL |
| Redis data loss | < 15 min | < 1 hour | Rebuild from PostgreSQL or event replay |
| ScyllaDB node failure | < 10 min | 0 (RF=3) | Replace node, auto-repair from replicas |
| Full region failure | < 24 hours | < 6 hours | Cross-region restore from S3 backup |

> Full DR plan: [`docs/DISASTER_RECOVERY.md`](DISASTER_RECOVERY.md).

---

## 27. Disaster Recovery

### 27.1 RTO/RPO Tiers

| Tier | RTO | RPO | Systems |
|---|---|---|---|
| Critical | < 1 hour | < 5 min | Order, Payment, Payout |
| High | < 4 hours | < 1 hour | Catalog, Cart, User, Dispatch |
| Medium | < 24 hours | < 6 hours | Analytics, Recommendations, Ecosystem |

### 27.2 DR Scenarios

| Scenario | Impact | Mitigation |
|---|---|---|
| Single AZ failure | Partial service degradation | Stateless services behind LB; Redis replicas; PostgreSQL standby |
| Region failure | Complete service outage | Cross-region passive replica; S3-based backup restore |
| Data corruption | Financial data integrity risk | Point-in-time recovery from WAL; read-only mode during restore |
| Ransomware | All data encrypted | Immutable S3 backups (object lock); offsite cold storage |

---

## 28. Troubleshooting

### Common Pitfalls

| Symptom | Likely Cause | Resolution |
|---|---|---|
| `pnpm install` fails | Wrong package manager (npm/yarn) | Use `pnpm` only. Run `corepack enable` |
| Prisma connection error | Docker infra not running | `docker compose up -d postgres redis` |
| `PrismaClientInitializationError` | Schema not generated | `pnpm --filter @faltu/db prisma generate` |
| Services not starting | Missing `.env` variables | `cp .env.example .env`, fill in secrets |
| Cross-service call fails | Target service not running | `pnpm eco status` to verify |
| Rider assignment timeout | Redis not seeded with GeoHash data | `pnpm seed:geohash` |

### Where to Look

| Problem | First Place to Check |
|---|---|
| Order flow failure | [`ORDER_STATE_MACHINE.md`](ORDER_STATE_MACHINE.md) |
| Payment issue | [`PAYMENT_ARCHITECTURE.md`](PAYMENT_ARCHITECTURE.md) |
| Rider assignment delay | [`DELIVERY_MATCHING.md`](DELIVERY_MATCHING.md), [`GEO_INDEXING.md`](GEO_INDEXING.md) |
| Inventory discrepancy | [`INVENTORY_SYSTEM.md`](INVENTORY_SYSTEM.md) |
| Search quality issue | [`SEARCH_ARCHITECTURE.md`](SEARCH_ARCHITECTURE.md) |
| Security incident | [`SECURITY.md`](SECURITY.md) |
| Service mesh / network | [`DECISIONS.md#adr-018`](DECISIONS.md) |
| Performance regression | [`SLA_SLO.md`](SLA_SLO.md) |

---

## 29. Known Limitations & Trade-offs

| Limitation | Impact | Mitigation |
|---|---|---|
| **Firestore for real-time sync** (Stage 1) | Cost scales with concurrent listeners. No custom query filtering | Migrate to WebSocket push in Stage 2 (ADR-020) |
| **Single-city architecture** (Stage 1) | Cannot serve second city without infra changes | Design for per-city partitioning from day 1; config is parameterised |
| **Node.js for latency-sensitive services** | Event loop blocking can cause p99 spikes | Go/Rust migration planned for Dispatch, Logistics, Delivery Matching (Stage 2) |
| **No global rate limiting** | Per-instance token buckets allow 2× rate under normal load | Gateway replica count limits effective rate; add centralised rate limiter in Stage 2 |
| **PostgreSQL single-writer** | Write throughput capped by master node capacity | pg_partman + read replicas; consider Citus for write scaling at 100K+ orders/day |
| **No CQRS event store** (Stage 1) | OrderEvent table serves as both audit log and event store, coupling concerns | Separate event store in Stage 3 when CQRS is adopted |
| **Payout is weekly batch** | Partners wait 1+ week for settlement | Real-time payout is a Stage 4 feature; batch reduces operational risk |
| **No automated canary analysis** | Canary rollout relies on manual metric review | Add automated regression detection (Stage 2) |

---

## 30. Future Improvements

| Improvement | Stage | Rationale |
|---|---|---|
| **WebSocket push** (replace Firestore) | Stage 2 | Predictable cost at scale; custom filtering per client |
| **Multi-city partitioning** | Stage 2 | Per-city Redpanda partitions, Typesense shards, Redis instances |
| **CQRS with dedicated event store** | Stage 3 | Decouple write model from read model; enable event sourcing |
| **ML-driven surge pricing** | Stage 2 | Dynamic Pricing service with demand prediction per zone |
| **AI Shopping Assistant** | Stage 4 | LLM-powered conversational ordering (ADR-021) |
| **Real-time payouts** | Stage 4 | Shift from weekly batch to on-demand settlement |
| **MCP Consumer Gateway** | Stage 4 | Third-party AI agent commerce via MCP protocol |
| **Autonomous delivery** | Stage 5 | Robotics integration for last-mile automation |
| **Private labels** | Stage 3 | Higher-margin owned brands (Noice model: 40-60% margins) |
| **Retail media / ad platform** | Stage 3 | #1 revenue lever after core order volume (requires 100K orders/month) |

> Detailed build order: [`docs/ECOSYSTEM_FUTURE_PROOF.md`](ECOSYSTEM_FUTURE_PROOF.md). Roadmap: [`docs/ROADMAP.md`](ROADMAP.md).

---

## 31. References

### Core Documents

| Document | Purpose |
|---|---|
| [`CONTEXT.md`](CONTEXT.md) | Ubiquitous language glossary — canonical terminology |
| [`DECISIONS.md`](DECISIONS.md) | Architecture Decision Records index (44 ADRs) |
| [`SETUP.md`](SETUP.md) | Local development environment setup |
| [`CONTRIBUTING.md`](CONTRIBUTING.md) | PR workflow, code standards, testing |
| [`README.md`](../README.md) | Project overview, quick start, feature list |

### Domain Deep-Dives

| Domain | Documents |
|---|---|
| **Order** | [`ORDER_STATE_MACHINE.md`](ORDER_STATE_MACHINE.md), [`SAGA_PATTERNS.md`](SAGA_PATTERNS.md) |
| **Payment** | [`PAYMENT_ARCHITECTURE.md`](PAYMENT_ARCHITECTURE.md) |
| **Dispatch** | [`DISPATCH_ENGINE.md`](DISPATCH_ENGINE.md), [`DELIVERY_MATCHING.md`](DELIVERY_MATCHING.md), [`DISPATCH_SCORING_V2.md`](DISPATCH_SCORING_V2.md) |
| **Inventory** | [`INVENTORY_SYSTEM.md`](INVENTORY_SYSTEM.md), [`REVERSE_LOGISTICS.md`](REVERSE_LOGISTICS.md) |
| **Search** | [`SEARCH_ARCHITECTURE.md`](SEARCH_ARCHITECTURE.md), [`GEO_INDEXING.md`](GEO_INDEXING.md) |
| **Serviceability** | [`SERVICEABILITY.md`](SERVICEABILITY.md) |
| **Pricing** | [`DYNAMIC_PRICING.md`](DYNAMIC_PRICING.md) |
| **Fraud** | [`FRAUD_DETECTION.md`](FRAUD_DETECTION.md) |
| **Ecosystem** | [`ECOSYSTEM_SERVICES.md`](ECOSYSTEM_SERVICES.md), [`CONTENT_MODERATION.md`](CONTENT_MODERATION.md) |

### Operations

| Document | Purpose |
|---|---|
| [`RUNBOOK.md`](RUNBOOK.md) | Common operational procedures |
| [`INCIDENT_MANAGEMENT.md`](INCIDENT_MANAGEMENT.md) | Incident severity, escalation, post-mortem |
| [`SLA_SLO.md`](SLA_SLO.md) | Service level objectives and error budgets |
| [`FAILURE_MODES.md`](FAILURE_MODES.md) | Known failure modes and mitigations |
| [`DISASTER_RECOVERY.md`](DISASTER_RECOVERY.md) | Disaster recovery plans and RTO/RPO |
| [`COST_OPTIMIZATION.md`](COST_OPTIMIZATION.md) | Infrastructure cost optimisation strategy |
| [`REALTIME_OPS_DASHBOARD.md`](REALTIME_OPS_DASHBOARD.md) | Real-time operations dashboard |

### Security & Compliance

| Document | Purpose |
|---|---|
| [`SECURITY.md`](SECURITY.md) | Full security model, compliance, threat model |
| [`GIG_WORKER_COMPLIANCE.md`](GIG_WORKER_COMPLIANCE.md) | Gig worker regulatory compliance |
| [`EV_FLEET_TRANSITION.md`](EV_FLEET_TRANSITION.md) | EV fleet regulatory compliance |

### API & Data

| Document | Purpose |
|---|---|
| [`API.md`](API.md) | Full API reference |
| [`API_CONTRACT_MATRIX.md`](API_CONTRACT_MATRIX.md) | API contract matrix |
| [`API_VERSIONING.md`](API_VERSIONING.md) | Date-based versioning policy |
| [`DATA_MODEL.md`](DATA_MODEL.md) | Entity-relationship model |

### Testing

| Document | Purpose |
|---|---|
| [`TESTING_STRATEGY.md`](TESTING_STRATEGY.md) | Unit, integration, E2E test strategy |
| [`LOAD_TESTING.md`](LOAD_TESTING.md) | Load testing methodology and targets |

### Architecture Evolution

| Document | Purpose |
|---|---|
| [`ECOSYSTEM_FUTURE_PROOF.md`](ECOSYSTEM_FUTURE_PROOF.md) | Phased implementation plan and future-proofing |
| [`CHANGELOG.md`](CHANGELOG.md) | Architecture evolution history across rounds |
| [`ROADMAP.md`](ROADMAP.md) | Product roadmap |
| [`PRD.md`](PRD.md) | Product requirements document |
