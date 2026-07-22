# WerOne — Hyperlocal 10-Minute Delivery Platform

> **A real-time distributed system for instant q-commerce.** Every architectural decision is governed by a single
> constraint: **10 minutes from order to doorstep, p95.**
>
> **⚠️ Greenfield project:** This is an architectural blueprint. All 25 services and 11 apps are designed and
> documented, but zero application code exists yet. Commands, health checks, and port references below are
> *aspirational* — they document the intended interface once built. See [`docs/SETUP.md`](docs/SETUP.md) for the
> build phase disclaimer and [`docs/ECOSYSTEM_FUTURE_PROOF.md`](docs/ECOSYSTEM_FUTURE_PROOF.md) for the phased
> implementation plan.

[![Status](https://img.shields.io/badge/status-active-brightgreen)](<>)
[![Stage](https://img.shields.io/badge/stage-1--mvp-blue)](<>)
[![License](https://img.shields.io/badge/license-proprietary-red)](<>)

---

## Table of Contents

1. [Overview](#1-overview)
2. [Architecture](#2-architecture)
3. [Features](#3-features)
4. [Tech Stack](#4-tech-stack)
5. [Project Structure](#5-project-structure)
6. [Installation](#6-installation)
7. [Configuration](#7-configuration)
8. [Environment Variables](#8-environment-variables)
9. [Running Locally](#9-running-locally)
10. [Build & Deployment](#10-build--deployment)
11. [API Reference](#11-api-reference)
12. [Database Schema](#12-database-schema)
13. [Authentication](#13-authentication)
14. [Security](#14-security)
15. [Error Handling](#15-error-handling)
16. [Performance Considerations](#16-performance-considerations)
17. [Testing](#17-testing)
18. [CI/CD](#18-cicd)
19. [Monitoring & Logging](#19-monitoring--logging)
20. [Troubleshooting](#20-troubleshooting)
21. [FAQ](#21-faq)
22. [Roadmap](#22-roadmap)
23. [Contributing](#23-contributing)
24. [License](#24-license)

---

## 1. Overview

WerOne is a hyperlocal quick-commerce (q-commerce) platform delivering groceries, essentials, and restaurant food within
10 minutes. The platform connects buyers with a network of dark stores, restaurant kitchens, and kirana nodes through a
fleet of riders and pickers, orchestrated by a real-time distributed system.

### The Core Constraint

```
Delivery Time = Max(Assignment Delay + First Mile, Prep Time) + Last Mile
```

Every engineering decision—from H3 geospatial indexing for O(1) rider discovery to Redpanda tiered event
streaming—exists to serve this formula. **Prep Time runs in parallel with rider transit** (the `Max()` expression),
which is the key insight making 10-minute delivery feasible at scale.

### Target Market

- **Geography:** Indian urban neighborhoods (2–3 km delivery radius per dark store)
- **Initial launch:** Gurgaon NCR
- **Concurrent users:** 10,000 per city (Stage 1)
- **Availability:** 99.9% (6 AM – midnight)

### Who This Document Is For

| Audience                     | What to Focus On                                                                                         |
| ---------------------------- | -------------------------------------------------------------------------------------------------------- |
| New engineers onboarding     | [Architecture](#2-architecture), [Tech Stack](#4-tech-stack), [Installation](#6-installation)            |
| Open-source contributors     | [Contributing](#23-contributing), [Testing](#17-testing), [Project Structure](#5-project-structure)      |
| Architects evaluating design | [Architecture](#2-architecture), [Performance](#16-performance-considerations), [Security](#14-security) |
| Operators / SRE              | [Monitoring](#19-monitoring--logging), [Troubleshooting](#20-troubleshooting), [CI/CD](#18-cicd)         |

### Related Documentation

| Category                 | Documents                                                                                                                                                                          |
| ------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Architecture & Decisions | [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md), [`docs/DECISIONS.md`](docs/DECISIONS.md), [`docs/CONTEXT.md`](docs/CONTEXT.md)                                                     |
| Setup & Development      | [`docs/SETUP.md`](docs/SETUP.md), [`docs/ENV.md`](docs/ENV.md), [`docs/CONTRIBUTING.md`](docs/CONTRIBUTING.md)                                                                     |
| API & Data               | [`docs/API.md`](docs/API.md), [`docs/DATA_MODEL.md`](docs/DATA_MODEL.md), [`docs/API_CONTRACT_MATRIX.md`](docs/API_CONTRACT_MATRIX.md)                                             |
| Testing                  | [`docs/TESTING_STRATEGY.md`](docs/TESTING_STRATEGY.md), [`docs/LOAD_TESTING.md`](docs/LOAD_TESTING.md)                                                                             |
| Security                 | [`docs/SECURITY.md`](docs/SECURITY.md)                                                                                                                                             |
| Operations               | [`docs/RUNBOOK.md`](docs/RUNBOOK.md), [`docs/INCIDENT_MANAGEMENT.md`](docs/INCIDENT_MANAGEMENT.md), [`docs/SLA_SLO.md`](docs/SLA_SLO.md)                                           |
| Domain Deep-Dives        | [`docs/ORDER_STATE_MACHINE.md`](docs/ORDER_STATE_MACHINE.md), [`docs/PAYMENT_ARCHITECTURE.md`](docs/PAYMENT_ARCHITECTURE.md), [`docs/DISPATCH_ENGINE.md`](docs/DISPATCH_ENGINE.md) |
| Failure Analysis         | [`docs/FAILURE_MODES.md`](docs/FAILURE_MODES.md), [`docs/DISASTER_RECOVERY.md`](docs/DISASTER_RECOVERY.md)                                                                         |
| ADR Index                | [`docs/adr/`](docs/adr/) (23 architecture decision records)                                                                                                                        |

---

## 2. Architecture

### System Overview

```mermaid
graph TB
    subgraph Client_Layer["Client Layer"]
        BA[Buyer App<br/>Expo/React Native]
        RA[Restaurant Partner App<br/>Expo/React Native]
        PA[Picker-Packer App<br/>Expo/React Native]
        DA[Delivery App<br/>Expo/React Native]
        AA[Admin App<br/>Expo/React Native]
        SA[Support Agent App<br/>Expo/React Native]
        MA[Manager App<br/>Expo/React Native]
    end

    subgraph Gateway["API Gateway (:3000)"]
        AG[Auth · RBAC · Rate Limit<br/>Idempotency · CORS · Tracing<br/>Correlation ID Injection]
    end

    subgraph Core_Order["Core Order Fulfilment"]
        OS[Order :3002]
        PS[Payment :3004]
        DS[Dispatch :3007]
        LS[Logistics :3003]
        PK[Picker :3011]
        IV[Inventory :3012]
        PO[Payout :3008]
        NS[Notification :3005]
        DM[Delivery Matching :3017]
        LI[Location Ingestion :3013]
        FD[Fraud Detection :3023]
        SM[State Machine :3024]
    end

    subgraph Discovery["Discovery Services"]
        CS[Catalog :3001]
        SR[Search/Typesense :3010]
        SV[Serviceability :3018]
        US[User :3014]
        CR[Cart :3019]
        RS[Recommendations :3020]
        DP[Dynamic Pricing :3015]
        RR[Ratings & Reviews :3016]
        AN[Analytics :3006]
        SP[Support :3009]
    end

    subgraph Ecosystem["Ecosystem"]
        B2B[B2B Supply Chain :3021]
        QC[Quick Commerce :3022]
        CM[Content Moderation :3025]
    end

    subgraph Async["Async Infrastructure"]
        K[Redpanda / Kafka API<br/>Tiered: SSD → S3]
        T[Temporal<br/>Saga Orchestration]
        R[Redis<br/>Memory-Tiered]
        SC[ScyllaDB<br/>Time-Series]
        TY[Typesense<br/>Product Search]
        OS2[OpenSearch<br/>Log Analytics]
    end

    Client_Layer -->|HTTPS / RTK Query| AG
    AG --> Core_Order
    AG --> Discovery
    AG --> Ecosystem
    Core_Order --> Async
    Discovery --> Async
    Ecosystem --> Async
```

### The Delivery Time Equation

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

| Variable             | Owner             | Target (p99) | Architectural Implication                              |
| -------------------- | ----------------- | ------------ | ------------------------------------------------------ |
| **Assignment Delay** | Delivery Matching | < 60s        | In-memory H3 GeoHash index for O(1) rider discovery    |
| **First Mile**       | Logistics         | < 3 min      | Weighted ensemble ETA: historical + live traffic + ML  |
| **Prep Time**        | Picker            | < 3 min      | Zoned picklist optimization, slot contention via Redis |
| **Last Mile**        | Logistics         | < 5 min      | Parallelized with Prep Time via `Max()` expression     |
| **Total**            | Order             | < 10 min p95 | SLA timer starts at `PAYMENT_CONFIRMED`, not `CREATED` |

> **Key insight:** The `Max()` expression means Prep Time runs **in parallel** with Assignment + First Mile. If prep
> takes 3 min and the rider takes 4 min total (assignment + first mile), total delivery time is only 4 min + last
> mile—not 7 min + last mile.

### Service Architecture Pattern

Every domain service (25 total) follows a **5-file layering pattern**. The API Gateway is the sole exception—it's a
single-file reverse proxy.

| Layer          | File            | Responsibility                                                | Example                                                      |
| -------------- | --------------- | ------------------------------------------------------------- | ------------------------------------------------------------ |
| Validation     | `validators.ts` | Zod schemas for request body, params, query                   | `z.object({ storeId: z.string(), items: z.array(...) })`     |
| Data Access    | `repository.ts` | Prisma/Firestore/Redis queries—only file touching persistence | `prisma.order.create({ data })`                              |
| Business Logic | `service.ts`    | Pure orchestration, calls repository, no HTTP awareness       | `createOrder(buyerId, items)` → validates → calls repository |
| HTTP Routing   | `routes.ts`     | Express Router, validates, delegates, formats responses       | `router.post('/', validate(createOrderSchema), handler)`     |
| Bootstrap      | `server.ts`     | Express app creation, middleware, config, server start        | `app.use(helmet(), cors(), rateLimit())`                     |

### Domain Boundaries

The system is organized into three independently deployable domains:

```mermaid
graph LR
    subgraph Core["Core Order Fulfilment<br/>12 services"]
        O[Order] --> P[Payment]
        O --> D[Dispatch]
        O --> PK[Picker]
        D --> L[Logistics]
        I[Inventory] --> PK
    end

    subgraph Discovery["Discovery<br/>10 services"]
        C[Catalog] --> S[Search]
        U[User] --> CR[Cart]
        DP[Dynamic Pricing]
        R[Recommendations]
    end

    subgraph Ecosystem["Ecosystem<br/>3 services"]
        B[B2B Supply Chain]
        QC[Quick Commerce]
        CM[Content Moderation]
    end

    Core -->|HTTP through Gateway| Discovery
    Core -->|HTTP through Gateway| Ecosystem
```

| Domain                | Data Sovereignty                                                       | Deployment Cadence                        |
| --------------------- | ---------------------------------------------------------------------- | ----------------------------------------- |
| Core Order Fulfilment | PostgreSQL (source of truth), Redis (hot path), ScyllaDB (time-series) | Conservative—financial integrity critical |
| Discovery             | PostgreSQL (metadata), Typesense (search), OpenSearch (logs)           | Independent—iterate on product experience |
| Ecosystem             | PostgreSQL + ML models                                                 | Relaxed—new verticals, experimental       |

### Key Architectural Decisions

| Decision                   | Choice                                       | Rationale                                                            |
| -------------------------- | -------------------------------------------- | -------------------------------------------------------------------- |
| **Event bus**              | Redpanda (Kafka API-compatible)              | C++ runtime (no JVM), 1–3 ms latency, single binary ops              |
| **Saga orchestration**     | Temporal.io                                  | Deterministic replay, idempotent activities, Go SDK                  |
| **Product search**         | Typesense                                    | Sub-20 ms p99, built-in typo tolerance, Rust binary                  |
| **Primary OLTP**           | PostgreSQL                                   | Strong ACID for financial data, mature ecosystem                     |
| **Time-series**            | ScyllaDB                                     | Linear scaling, tunable consistency, no sharding needed              |
| **State machine**          | Formal directed graph with append-only audit | Every transition validated, logged, and audited                      |
| **Modular monolith first** | Bounded contexts in same deployment          | Extract to microservices only when latency/team/cache thresholds hit |

> Full ADR index: [`docs/DECISIONS.md`](docs/DECISIONS.md) (23 architecture decision records) | Template:
> [`docs/adr/TEMPLATE.md`](docs/adr/TEMPLATE.md)

---

## 3. Features

### Core Capabilities

| Feature                  | Description                                                        | Owner Service                       | SLA Impact                |
| ------------------------ | ------------------------------------------------------------------ | ----------------------------------- | ------------------------- |
| **Order Lifecycle**      | 18-state formal state machine with append-only event audit         | Order (:3002)                       | p95 < 10 min              |
| **Multi-PSP Payments**   | Razorpay primary, PSP-agnostic interface, circuit-breaker failover | Payment (:3004)                     | Session creation < 2 s    |
| **Real-Time Dispatch**   | Multi-factor rider scoring (proximity, ETA, rating, surge)         | Delivery Matching (:3017)           | Assignment < 60 s         |
| **Fleet Telemetry**      | GPS ingestion, Eagle Eye monitoring, demand clustering             | Dispatch (:3007) + Location (:3013) | 1 write/5 s per rider     |
| **Picker Orchestration** | Zone-sorted picklists, slot contention, batch picking              | Picker (:3011)                      | Prep < 3 min              |
| **Inventory Management** | Redis DECR hot path, PostgreSQL snapshots, FEFO picking            | Inventory (:3012)                   | Stock accuracy > 99%      |
| **Financial Settlement** | Weekly batch payout for riders/partners, idempotent                | Payout (:3008)                      | 100% accuracy             |
| **Push Notification**    | FCM + SMS + WhatsApp, fire-and-forget from event bus               | Notification (:3005)                | Best-effort, never blocks |
| **ETA Engine**           | Weighted ensemble: historical + live traffic + ML model            | Logistics (:3003)                   | p99 < 30 s                |
| **Fraud Detection**      | Three-tier: rules + ML + LLM, real-time scoring                    | Fraud Detection (:3023)             | Real-time                 |
| **Geospatial Index**     | H3 hexagons (res 12), O(1) GeoHash serviceability                  | Serviceability (:3018)              | No DB query at runtime    |
| **Search**               | Hybrid BM25 + vector (Qwen2) via Typesense                         | Search (:3010)                      | < 50 ms p99               |
| **Dynamic Pricing**      | ML surge detection, zone-based multipliers                         | Dynamic Pricing (:3015)             | Pre-computed, 5 min cache |
| **Shopping Cart**        | Cross-device, TTL-based expiry (24 h), stock validation            | Cart (:3019)                        | < 200 ms p99              |
| **User Management**      | Firebase Auth, 9 RBAC roles, address book with geo-tags            | User (:3014)                        | < 200 ms p99              |
| **Analytics**            | Async-only via Redpanda consumer, never on hot path                | Analytics (:3006)                   | No latency budget         |

### AI & Intelligence

| Feature                                     | Stage     | Stack                     |
| ------------------------------------------- | --------- | ------------------------- |
| Semantic Search (BM25 + Vector RRF)         | Stage 2   | Qwen2 → HNSW ANN          |
| AI Reorder Button                           | Stage 2.5 | LLM single-call           |
| AI Shopping Assistant (7-stage state graph) | Stage 5   | Shared LLM State Graph    |
| MCP Consumer Gateway (agentic commerce)     | Stage 5   | UCP + AP2 protocols       |
| Smart Substitutions V1 (deterministic)      | Stage 4   | Cosine similarity scoring |
| Agentic Experimentation Pipeline            | Stage 6   | 7-agent LLM pipeline      |

### Edge Cases

| ID   | Scenario                            | Handling                                                              |
| ---- | ----------------------------------- | --------------------------------------------------------------------- |
| EC-1 | Payment failure mid-checkout        | Order stays `PENDING_PAYMENT`. Soft reservation TTL expires.          |
| EC-2 | Out of stock during picking         | `INSUFFICIENT_STOCK` error. Buyer notified. Full cancel.              |
| EC-3 | Duplicate webhook                   | `INSERT ON CONFLICT DO NOTHING` on `processed_webhooks`. Return 200.  |
| EC-4 | Rider rejection/timeout             | Re-assign next nearest rider. Escalation: admin force-assign.         |
| EC-5 | Two concurrent orders for last unit | `SELECT FOR UPDATE` row lock. One succeeds, one fails.                |
| EC-6 | Firestore listener disconnect       | App detects disconnect, shows stale-data indicator, fallback polling. |
| EC-7 | AI assistant timeout (>5 s)         | Deterministic fallback: skip LLM, return keyword search results.      |
| EC-8 | Order stuck in PENDING_PAYMENT      | Async retry with exponential backoff (1 s, 2 s, 4 s). Alert at 30 s.  |

---

## 4. Tech Stack

### Persistence Engines

| Engine         | Workload                                               | Consistency                 | Scaling Strategy                     | Services Using It                                             |
| -------------- | ------------------------------------------------------ | --------------------------- | ------------------------------------ | ------------------------------------------------------------- |
| **PostgreSQL** | Financial ledger, orders, users, catalog               | Strong (ACID)               | Read replicas, pg_partman, PgBouncer | Order, Payment, Payout, User, Catalog, Cart, Support, B2B, QC |
| **Redis**      | Inventory DECR, sessions, GeoHash, rate-limit counters | Strong (single-key)         | Memory-tiered, LFU eviction          | Inventory, Serviceability, Dispatch, Location, User, Cart     |
| **Redpanda**   | Event bus (Kafka API-compatible)                       | At-least-once               | Partition per city, tiered → S3      | Order, Notification, Analytics, Location, Fraud               |
| **Typesense**  | Product/store full-text search                         | Eventually consistent       | Shard by city                        | Search                                                        |
| **OpenSearch** | Log analytics, support tickets                         | Eventually consistent       | Shard by city                        | Support, Content Moderation                                   |
| **ScyllaDB**   | Time-series: GPS history, analytics events             | Tunable (default: eventual) | Linear scaling (no sharding needed)  | Logistics, Analytics, Location                                |

### Runtime & Languages

| Component              | Language/Framework                    | Rationale                                                 |
| ---------------------- | ------------------------------------- | --------------------------------------------------------- |
| Backend Services       | Node.js 24 LTS, Express, TypeScript 7 | Consistent with frontend, fast iteration, large ecosystem |
| Mobile Apps            | Expo / React Native                   | Cross-platform, OTA updates via EAS                       |
| Search Engine          | Typesense (Rust single binary)        | Sub-20 ms p99, minimal ops                                |
| Event Bus              | Redpanda (C++, Kafka API-compatible)  | 1–3 ms latency, no JVM                                    |
| Workflow Orchestration | Temporal (Go SDK)                     | Deterministic replay, saga support                        |
| ML Inference           | Python (ONNX runtime) + Qwen2         | Embedding, classification, scoring                        |

### Cross-Cutting Packages

All shared packages live under `packages/` with `@faltu/*` scope:

```text
packages/
├── types/             # Domain schemas — the universe starts here
├── api/               # RTK Query definitions, cache tags
├── ui/                # Shared React Native components (Liquid Design System)
├── utils/             # Pure logic, no side effects
├── resilience/        # Structured logging, circuit breakers
├── event-bus/         # Redpanda producer/consumer wrappers
├── location/          # Rider location pub/sub
├── streaming-sql/     # Push-based LISTEN/NOTIFY
├── order-state-machine/  # Formal transition graph
├── firebase-config/   # Client SDK wrappers
├── testing-utils/     # Test shims + factories
└── ops-mcp-server/    # MCP server for AI-assisted ops
```

### Infrastructure

```mermaid
graph LR
    subgraph Local["Local Development"]
        DC[Docker Compose] --> PG[PostgreSQL]
        DC --> RD[Redis]
        PN[pnpm eco dev] --> S1[Services natively<br/>on host]
    end

    subgraph Production["Production (Stage 2+)"]
        K8s[Kubernetes / Cloud Run] --> PG2[PostgreSQL<br/>with replicas]
        K8s --> R2[Redis Cluster]
        K8s --> SC[ScyllaDB]
        K8s --> TY[Typesense]
        K8s --> OS[OpenSearch]
        K8s --> TP[Temporal]
    end

    style PN fill:#e1f5fe
    style DC fill:#e1f5fe
```

---

## 5. Project Structure

```
/
├── apps/
│   ├── backend/                      # 25 microservices
│   │   ├── api-gateway/              # :3000 — single entry point
│   │   ├── catalog/                  # :3001
│   │   ├── order/                    # :3002
│   │   ├── logistics/                # :3003
│   │   ├── payment/                  # :3004
│   │   ├── notification/             # :3005
│   │   ├── analytics/                # :3006
│   │   ├── dispatch/                 # :3007
│   │   ├── payout/                   # :3008
│   │   ├── support/                  # :3009
│   │   ├── search/                   # :3010
│   │   ├── picker/                   # :3011
│   │   ├── inventory/                # :3012
│   │   ├── location-ingestion/       # :3013
│   │   ├── user-service/             # :3014
│   │   ├── dynamic-pricing/          # :3015
│   │   ├── ratings-service/          # :3016
│   │   ├── delivery-matching/        # :3017
│   │   ├── serviceability/           # :3018
│   │   ├── cart-service/             # :3019
│   │   ├── recommendations/          # :3020
│   │   ├── b2b-supply/               # :3021
│   │   ├── quick-commerce/           # :3022
│   │   ├── fraud-detection/          # :3023
│   │   ├── state-machine/            # :3024
│   │   └── moderation/               # :3025
│   ├── buyer-app/                    # Consumer ordering (Expo)
│   ├── delivery-app/                 # Rider delivery (Expo)
│   ├── picker-packer-app/            # Store picking & packing (Expo)
│   ├── kitchen-app/                  # Kitchen display system (Expo)
│   ├── partner-app/                  # Partner store management (Expo)
│   ├── manager-app/                  # Facility manager ops (Expo)
│   ├── admin-app/                    # System-wide admin (Expo)
│   └── support-agent-app/            # Customer support (Expo)
├── packages/                         # Shared packages (@faltu/*)
│   ├── types/
│   ├── api/
│   ├── ui/
│   ├── utils/
│   ├── resilience/
│   ├── event-bus/
│   ├── location/
│   ├── streaming-sql/
│   ├── order-state-machine/
│   ├── firebase-config/
│   ├── testing-utils/
│   └── ops-mcp-server/
├── docs/                             # All documentation
├── docker-compose.yml
├── pnpm-workspace.yaml
├── turbo.json
└── .env.example
```

> Every backend service owns its data via scoped Prisma clients (`@faltu/db/{service}`). No cross-service database
> access. Service-to-service communication goes through the API Gateway.

### Change Cost Gradient

The higher in this dependency graph, the more expensive the change:

| Layer                                    | Blast Radius                                 | Gate Requirement                              |
| ---------------------------------------- | -------------------------------------------- | --------------------------------------------- |
| Single app (`buyer/`, `delivery/`, etc.) | 1 app                                        | Standard test + typecheck                     |
| `packages/ui`                            | All apps                                     | Test all apps                                 |
| `packages/api`                           | All apps + consuming services                | Verify cache tag correctness everywhere       |
| `packages/types`                         | Every app, every service, every Prisma model | Migration plan required before first commit   |
| Service layering                         | All services                                 | Verify all services follow the 5-file pattern |

---

## 6. Installation

### Prerequisites

| Tool               | Version      | Purpose                                        | Verification             |
| ------------------ | ------------ | ---------------------------------------------- | ------------------------ |
| **Node.js**        | 24.x (LTS)   | Runtime for all apps and services              | `node --version`         |
| **pnpm**           | 10.33.0      | Mandatory—the only supported package manager   | `pnpm --version`         |
| **Docker**         | Latest (24+) | PostgreSQL, Redis, local service orchestration | `docker info`            |
| **Docker Compose** | v2           | Container orchestration                        | `docker compose version` |
| **Watchman**       | Latest       | React Native file watching (macOS/Linux)       | `watchman --version`     |

> **pnpm version enforcement:** The project uses the `packageManager` field in `package.json`—corepack auto-installs the
> correct version. Run `corepack enable` if you get version mismatch errors.

### Platform-Specific Setup

<details>
<summary><b>macOS</b></summary>

```bash
brew install node@24 pnpm docker watchman git
```

</details>

<details>
<summary><b>Linux (Ubuntu/Debian)</b></summary>

```bash
curl -fsSL https://deb.nodesource.com/setup_24.x | sudo -E bash -
sudo apt-get install -y nodejs
npm install -g pnpm@10.33.0
sudo apt-get install -y docker.io docker-compose-v2
sudo systemctl enable --now docker
sudo apt-get install -y watchman
```

</details>

<details>
<summary><b>Windows</b></summary>

```powershell
winget install OpenJS.NodeJS.LTS
winget install Docker.DockerDesktop
npm install -g pnpm@10.33.0
```

</details>

### Quick Start

```mermaid
flowchart LR
    A[Clone repo] --> B[pnpm install]
    B --> C[cp .env.example .env]
    C --> D[docker-compose up -d]
    D --> E[Prisma db push]
    E --> F[Prisma seed]
    F --> G[pnpm eco status]
    G --> H{Done}
```

```bash
# 1. Clone the repository
git clone <repo-url> faltu-project
cd faltu-project

# 2. Install dependencies (pnpm only — npm/yarn will fail)
pnpm install

# 3. Initialize environment
cp .env.example .env
```

> **What goes in `.env`?** At minimum: `DATABASE_URL`, `REDIS_URL`, `JWT_SECRET`, and Firebase credentials. See
> [ENV.md](docs/ENV.md) for the full reference.

```bash
# Install dependencies
pnpm install

# Start infrastructure (PostgreSQL + Redis)
docker compose up -d postgres redis

# Verify containers
docker ps --format "table {{.Names}}\t{{.Status}}\t{{.Ports}}"
```

Expected output:

```
NAMES              STATUS              PORTS
faltu-postgres-1   Up 5 seconds        0.0.0.0:5432->5432/tcp
faltu-redis-1      Up 5 seconds        0.0.0.0:6379->6379/tcp
```

```bash
# 5. Bootstrap database
pnpm --filter @faltu/db prisma db push
pnpm --filter @faltu/db prisma db seed

# 6. Check ecosystem health
pnpm eco status
```

Expected output:

```
  ✓  api-gateway         :3000  (up)
  ✓  order-service       :3002  (up)
  ✓  catalog-service     :3001  (up)
  ...
  Ecosystem Health Score: 92/100
```

> **Trouble with Prisma?** Run `pnpm --filter @faltu/db prisma generate` first if you see
> `PrismaClientInitializationError`. This can happen after a fresh pull.

---

## 7. Configuration

Configuration is managed through environment variables and a `.env` file at the project root. Service-specific overrides
live in `apps/backend/**/.env.example` and `apps/**/.env.example`.

### Key Configuration Files

| File                  | Purpose                                           | When to Modify                           |
| --------------------- | ------------------------------------------------- | ---------------------------------------- |
| `.env`                | Root environment variables (secrets, URLs, ports) | Before first run, when adding services   |
| `.env.example`        | Template with all documented variables            | When adding new env vars                 |
| `docker-compose.yml`  | Local development infrastructure                  | When adding new infra services           |
| `turbo.json`          | Turborepo pipeline configuration                  | When modifying build/test/lint pipelines |
| `pnpm-workspace.yaml` | Workspace package discovery                       | When adding new packages                 |

> **Best practice:** Never edit `.env.example` manually for env var additions. Instead, add the variable to your
> service's config and regenerate: `pnpm docs:update`.

### Configuration Priority

```
CLI flags (highest) > .env file > .env.example defaults > hardcoded defaults (lowest)
```

### Getting Firebase Credentials

```bash
# 1. Create a Firebase project at https://console.firebase.google.com
# 2. Enable Firebase Auth (Phone + Anonymous sign-in)
# 3. Create a service account:
#    Project Settings > Service Accounts > Generate New Private Key
# 4. Set the path in .env:
echo 'FIREBASE_SERVICE_ACCOUNT_KEY=/path/to/service-account.json' >> .env
```

### Getting Razorpay Test Keys

```bash
# 1. Register at https://dashboard.razorpay.com/signup
# 2. Navigate to Settings > API Keys
# 3. Generate test keys (they start with "rzp_test_")
```

Update `.env`:

```
RAZORPAY_KEY_ID=rzp_test_xxxxxxxxxxxx
RAZORPAY_KEY_SECRET=xxxxxxxxxxxxxxxx
RAZORPAY_WEBHOOK_SECRET=local-webhook-secret
```

> **Warning:** Never commit `.env` files or service account keys to git. The `.gitignore` excludes `.env`, but
> double-check before `git add`.

---

## 8. Environment Variables

> Full reference (80+ variables, auto-generated): [`docs/ENV.md`](docs/ENV.md). Regenerate with `pnpm docs:update`.

### Critical Variables (All Environments)

| Variable              | Required | Default | Example                                                        | Purpose                |
| --------------------- | -------- | ------- | -------------------------------------------------------------- | ---------------------- |
| `DATABASE_URL`        | Yes      | —       | `postgresql://werone:pw@localhost:5434/weronedb?schema=public` | PostgreSQL connection  |
| `REDIS_URL`           | Yes      | —       | `redis://localhost:6379`                                       | Primary Redis instance |
| `KAFKA_BROKER`        | Yes      | —       | `localhost:9092`                                               | Redpanda/Kafka broker  |
| `JWT_SECRET`          | Yes      | —       | _(change in production)_                                       | Token signing          |
| `FIREBASE_PROJECT_ID` | Yes      | —       | `werone-dev`                                                   | Firebase project       |
| `RATE_LIMIT_MAX`      | No       | `200`   | `200`                                                          | API Gateway rate limit |

### Payment Variables

| Variable                  | Required | Purpose                        |
| ------------------------- | -------- | ------------------------------ |
| `RAZORPAY_KEY_ID`         | Yes      | Razorpay API key               |
| `RAZORPAY_KEY_SECRET`     | Yes      | Razorpay secret                |
| `RAZORPAY_WEBHOOK_SECRET` | Yes      | Webhook signature verification |

### Service URLs

| Variable                   | Default                 | Services     |
| -------------------------- | ----------------------- | ------------ |
| `CATALOG_SERVICE_URL`      | `http://localhost:3001` | Catalog      |
| `ORDER_SERVICE_URL`        | `http://localhost:3002` | Order        |
| `PAYMENT_SERVICE_URL`      | `http://localhost:3004` | Payment      |
| `NOTIFICATION_SERVICE_URL` | `http://localhost:3005` | Notification |
| `ANALYTICS_SERVICE_URL`    | `http://localhost:3006` | Analytics    |

> **Security:** Never commit `.env` files. Use GCP Secret Manager in production. Rotate secrets every 90 days. All
> secrets in logs are auto-redacted by the `@faltu/resilience` logger.

---

## 9. Running Locally

### The `eco` CLI

The WerOne ecosystem is orchestrated via the `eco` CLI (`node scripts/eco.js`). This is the single entry point for all
development operations.

| Command                   | Purpose                          | Example                                 |
| ------------------------- | -------------------------------- | --------------------------------------- |
| `pnpm eco dev [filter]`   | Launch dev servers via Turborepo | `pnpm eco dev catalog,order`            |
| `pnpm eco status`         | Workspace health overview        | `pnpm eco status`                       |
| `pnpm eco health`         | Ecosystem health score (0–100)   | `pnpm eco health`                       |
| `pnpm eco gate`           | Pre-push verification pipeline   | `pnpm eco gate`                         |
| `pnpm eco audit`          | AGENTS.md invariant audit        | `pnpm eco audit --enforce-delta`        |
| `pnpm eco test [filter]`  | Run tests via Turborepo          | `pnpm eco test order-service`           |
| `pnpm eco e2e`            | Ecosystem integration tests      | `pnpm eco e2e --auto`                   |
| `pnpm eco logs <service>` | Stream service logs              | `pnpm eco logs order-service --tail 50` |
| `pnpm eco db:status`      | Database connection check        | `pnpm eco db:status`                    |

### Start Everything

```bash
# Starts all 25 backend services with hot-reload
pnpm eco dev
```

> **Memory note:** All 25 services + 11 apps require ~8 GB RAM. On machines with <16 GB, start only what you need (see
> below).

### Start Specific Services

```bash
pnpm eco dev catalog,order
pnpm eco dev payment,dispatch
```

Available service filters:

| Filter         | Service      | Port |
| -------------- | ------------ | ---- |
| `catalog`      | Catalog      | 3001 |
| `order`        | Order        | 3002 |
| `logistics`    | Logistics    | 3003 |
| `payment`      | Payment      | 3004 |
| `notification` | Notification | 3005 |
| `analytics`    | Analytics    | 3006 |
| `dispatch`     | Dispatch     | 3007 |
| `payout`       | Payout       | 3008 |
| `support`      | Support      | 3009 |

### Start Mobile Apps

```bash
pnpm eco dev buyer
pnpm eco dev delivery
```

| Filter               | App                    | Port |
| -------------------- | ---------------------- | ---- |
| `buyer`              | Buyer App              | 8081 |
| `delivery`           | Delivery App           | 8082 |
| `picker-packer`      | Picker-Packer App      | 8083 |
| `kitchen`            | Kitchen App            | 8084 |
| `partner`            | Partner App           | 8085 |
| `manager`            | Manager App            | 8086 |
| `admin`              | Admin App              | 8087 |
| `support-agent`      | Support Agent App      | 8088 |

### Running on Physical Devices

```bash
# Buyer app on iOS simulator
pnpm --filter buyer-app ios

# Buyer app on Android emulator
pnpm --filter buyer-app android

# Run on physical device (scan QR code)
pnpm --filter buyer-app start
# Then scan the Expo QR code with your device camera
```

> **Expo Go vs Development Build:** For local development, use Expo Go. For native module testing, use EAS Development
> Build (`pnpm --filter buyer-app eas:dev`).

### Verification

```bash
# Quick health overview
pnpm eco health

# Detailed status
pnpm eco status

# API Gateway health
curl http://localhost:3000/health

# Create a test order
curl -X POST http://localhost:3000/v1/orders \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer <your-test-jwt>" \
  -d '{
    "storeId": "test_store_1",
    "items": [{"productId": "test_product_1", "quantity": 1}],
    "deliveryAddress": {"lat": 28.4595, "lng": 77.0266}
  }'
```

---

## 10. Build & Deployment

### Building for Production

```bash
# Build all apps and services
pnpm eco build

# Build a specific service
pnpm --filter @faltu/order-service build
```

### Container Strategy

```dockerfile
# Multi-stage build pattern (example: order-service)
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

### Deployment Stages

| Stage                  | Infrastructure                     | Services                     | Milestone |
| ---------------------- | ---------------------------------- | ---------------------------- | --------- |
| **Stage 1 — MVP**      | Docker Compose, single-city        | 12 Core Fulfilment services  | Current   |
| **Stage 2 — Growth**   | Kubernetes (Cloud Run), multi-city | +10 Discovery services       | 2026 Q3   |
| **Stage 3 — Scale**    | Multi-region, CQRS, event-sourcing | +3 Ecosystem services        | 2026 Q4   |
| **Stage 4 — Next Gen** | AI-native, MCP gateway, robotics   | AI Assistant | 2027 H1+  |

### Graduated Rollout Policy

1. **Canary (1%)** — 1% of traffic for 1 hour. Monitor error rates, latency, business metrics.
2. **Ring A (10%)** — 10% for 4 hours. Validate against SLOs.
3. **Ring B (25%)** — 25% for 8 hours. Monitor support tickets for regression reports.
4. **Ring C (50%)** — 50% for 12 hours. Validate against cost budget.
5. **Full (100%)** — full rollout. Set feature flag to `true` or `100%`.
6. **Cleanup** — Remove feature flag and old code path after 7 days of stable operation.

### Feature Flags

All migrations and new features are gated behind feature flags in Redis (`feature_flags:{name}`):

| Flag                | Type       | Default | Rollback                                         |
| ------------------- | ---------- | ------- | ------------------------------------------------ |
| `search_split`      | boolean    | `false` | Set to `false`, traffic falls back to PostgreSQL |
| `new_dispatch_algo` | percentage | `0`     | Set to `0`, all traffic uses old algorithm       |
| `agentic_cart`      | percentage | `0`     | Set to `0`, fall back to standard cart           |
| `passkey_enabled`   | percentage | `0`     | Set to `0`, all users stay on Firebase Auth      |

---

## 11. API Reference

> Comprehensive documentation: [`docs/API.md`](docs/API.md) | Contract matrix:
> [`docs/API_CONTRACT_MATRIX.md`](docs/API_CONTRACT_MATRIX.md) | Versioning:
> [`docs/API_VERSIONING.md`](docs/API_VERSIONING.md)

All client requests go through the **API Gateway** (`:3000`). Every endpoint is prefixed with `/v1/`.

### Required Headers

| Header              | Value          | Purpose                                                  |
| ------------------- | -------------- | -------------------------------------------------------- |
| `Authorization`     | `Bearer <JWT>` | Firebase Auth token                                      |
| `X-Correlation-ID`  | UUID v4        | Distributed tracing                                      |
| `Accept-Version`    | `2026-07-01`   | API version negotiation                                  |
| `X-Idempotency-Key` | `string`       | Idempotency (optional for reads, required for mutations) |

### Response Format

```json
// Success (single resource)
{ "data": { ... } }

// Success (collection)
{ "data": [ ... ], "meta": { "total": 100, "page": 1, "limit": 50 } }

// Error
{ "error": { "message": "...", "code": "ERROR_CODE", "details": {...} } }
```

### Service Registry

| Service     | Port | Prefix             | Auth Required |
| ----------- | ---- | ------------------ | ------------- |
| API Gateway | 3000 | `/health`, `/auth` | None          |
| Catalog     | 3001 | `/v1/catalog`      | JWT           |
| Order       | 3002 | `/v1/orders`       | JWT           |
| Payment     | 3004 | `/v1/payments`     | JWT           |
| Dispatch    | 3007 | `/v1/dispatch`     | JWT (Admin)   |
| Search      | 3010 | `/v1/search`       | JWT           |
| User        | 3014 | `/v1/users`        | JWT           |
| Cart        | 3019 | `/v1/cart`         | JWT           |

### Endpoint Examples

<details>
<summary><b>Create an Order</b></summary>

```bash
curl -X POST http://localhost:3000/v1/orders \
  -H "Authorization: Bearer <jwt>" \
  -H "Content-Type: application/json" \
  -H "Accept-Version: 2026-07-01" \
  -H "X-Idempotency-Key: user123_store456_59900" \
  -d '{
    "storeId": "store_abc",
    "items": [
      { "productId": "prod_123", "quantity": 2 }
    ],
    "deliveryAddress": {
      "lat": 28.4595,
      "lng": 77.0266
    }
  }'
```

**Response:**

```json
{
  "data": {
    "id": "ord_abc123",
    "status": "CREATED",
    "totalAmount": 59900,
    "storeId": "store_abc",
    "createdAt": "2026-07-18T10:30:00.000Z"
  }
}
```

</details>

<details>
<summary><b>Search Products</b></summary>

```bash
curl "http://localhost:3000/v1/search?q=toned+milk&storeId=store_abc&lat=28.4595&lng=77.0266" \
  -H "Authorization: Bearer <jwt>" \
  -H "Accept-Version: 2026-07-01"
```

</details>

<details>
<summary><b>Get Order Status</b></summary>

```bash
curl http://localhost:3000/v1/orders/ord_abc123 \
  -H "Authorization: Bearer <jwt>" \
  -H "Accept-Version: 2026-07-01"
```

**Response:**

```json
{
  "data": {
    "id": "ord_abc123",
    "status": "IN_TRANSIT",
    "rider": {
      "name": "Raj",
      "phone": "+91xxxx",
      "location": { "lat": 28.4601, "lng": 77.027 }
    },
    "eta": 4
  }
}
```

</details>

### API Versioning

The platform uses **date-based versioning** via the `Accept-Version` header:

| Version      | Status     | Sunset Date |
| ------------ | ---------- | ----------- |
| `2026-07-01` | Active     | —           |
| `2026-04-01` | Deprecated | 2026-10-01  |

Version sunset returns `410 Gone` with `X-Sunset-Date` header.

---

## 12. Database Schema

> Full entity-relationship model: [`docs/DATA_MODEL.md`](docs/DATA_MODEL.md)

### Core Entities

```mermaid
erDiagram
    Order ||--o{ OrderEvent : "has"
    Order ||--o{ OrderItem : contains
    Order ||--o{ Transaction : "has payment"
    Order ||--|| PaymentProvider : "uses"
    PaymentProvider ||--o{ Transaction : processes
    User ||--o{ Order : places
    User ||--o{ Cart : "has"
    Cart ||--o{ CartItem : contains
    Store ||--o{ Product : "sells"
    Store ||--o{ Order : receives
    Product ||--o{ OrderItem : "in"
    Rider ||--o{ DispatchOffer : receives
    DispatchOffer ||--|| Order : "assigned to"
    Picker ||--o{ Picklist : picks
    Picklist ||--|| Order : "for"
    StockSlot ||--|| InventoryBatch : belongs
    StockSlot ||--|| OrderItem : reserved
```

| Entity           | Service   | Key Fields                                               | Notes                    |
| ---------------- | --------- | -------------------------------------------------------- | ------------------------ |
| `Order`          | Order     | `id`, `buyerId`, `storeId`, `status`, `totalAmount`      | Central entity           |
| `OrderEvent`     | Order     | `orderId`, `fromStatus`, `toStatus`, `timestamp`         | Append-only audit        |
| `Transaction`    | Payment   | `id`, `orderId`, `provider`, `amount`, `status`          | Immutable after creation |
| `Rider`          | Dispatch  | `id`, `status`, `location`, `rating`                     | `location` from GPS      |
| `StockSlot`      | Inventory | `id`, `sku`, `facilityId`, `status`, `ttl`               | Atomic stock unit        |
| `InventoryBatch` | Inventory | `batchNumber`, `mfgDate`, `expiryDate`, `fssaiCompliant` | FEFO tracking            |
| `Product`        | Catalog   | `id`, `storeId`, `name`, `price`, `category`             | Store-scoped             |
| `User`           | User      | `id`, `role`, `phone`, `addresses`                       | Firebase Auth linked     |
| `Cart`           | Cart      | `id`, `userId`, `items`, `expiresAt`                     | 24 h TTL                 |
| `Picker`         | Picker    | `id`, `facilityId`, `status`, `zone`                     | State machine            |
| `Payout`         | Payout    | `id`, `entityId`, `amount`, `batchKey`, `status`         | Weekly batch             |

### Data Sovereignty Rules

1. **PostgreSQL is the source of truth** for all financial data. Redis, Kafka, Typesense, OpenSearch, ScyllaDB, and
   Firestore are derived stores.
2. **The hot path bypasses PostgreSQL** for latency—Redis DECR for inventory, in-memory GeoHash for serviceability.
3. **No direct DB access between services**—every service owns its data via scoped Prisma clients.
4. **All monetary values are integers** in the smallest currency unit (100 paisa = ₹1). Never use floats for money.

---

## 13. Authentication

> Full security architecture: [`docs/SECURITY.md`](docs/SECURITY.md)

### Auth Flow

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
    Service->>Service: RBAC check (role-based access)
    Service-->>App: Response
```

### Auth Types

| Method             | Used By                             | Mechanism                                                        |
| ------------------ | ----------------------------------- | ---------------------------------------------------------------- |
| JWT                | All user-facing endpoints           | Firebase Auth, validated by API Gateway                          |
| Service-to-service | Notification, State Machine, Payout | Pre-shared service account keys                                  |
| Webhook            | Razorpay callbacks                  | HMAC-SHA256 signature verification with `crypto.timingSafeEqual` |

### RBAC Roles

| Role            | Access Scope                           |
| --------------- | -------------------------------------- |
| `buyer`         | Own orders, cart, profile              |
| `rider`         | Assigned deliveries, earnings          |
| `picker`        | Assigned picklists, facility inventory |
| `partner`       | Owned stores, analytics, catalog       |
| `admin`         | System-wide access, fraud, config      |
| `support_agent` | Tickets, order lookup                  |
| `manager`       | Single-facility ops                    |
| `kitchen`       | Food prep, orders                      |
| `packer`        | Packing, handoff shelf                 |

> **Future:** Migrating to Passkey-first authentication (WebAuthn, ADR-023) and adding ReBAC/ABAC (ADR-026) with BFF
> token management (ADR-024).

---

## 14. Security

### Layered Security Model

```mermaid
graph TB
    subgraph Transport["Layer 1: Transport"]
        TLS[TLS 1.3]
        CP[Certificate Pinning<br/>SPKI + dual-CA]
    end

    subgraph Auth["Layer 2: Authentication"]
        FA[Firebase Auth<br/>Phone OTP / Passkey]
        JWT[JWT Validation]
        DP[DPoP Sender-Constrained Tokens]
    end

    subgraph API["Layer 3: API Security"]
        Z[Zod Input Validation]
        RL[Rate Limiting]
        CORS[CORS + Helmet Headers]
        ID[Idempotency]
    end

    subgraph Data["Layer 4: Data Security"]
        AES[AES-256 at Rest]
        PII[Column-Level PII Encryption]
        SM[GCP Secret Manager]
    end

    subgraph Biz["Layer 5: Business Security"]
        F[Fraud Detection]
        WH[Webhook HMAC Verification]
        RBAC[RBAC / ReBAC]
    end

    Transport --> Auth --> API --> Data --> Biz
```

| Layer                    | Implementation                                                     |
| ------------------------ | ------------------------------------------------------------------ |
| **Transport**            | TLS 1.3 in transit, SPKI certificate pinning with dual-CA backup   |
| **At Rest**              | AES-256 encryption, column-level PII encryption                    |
| **API Security**         | Zod input validation, rate limiting, CORS, Helmet security headers |
| **Secrets**              | GCP Secret Manager, 90-day rotation                                |
| **Webhook Verification** | HMAC-SHA256 with `crypto.timingSafeEqual` (timing-attack safe)     |
| **Compliance**           | DPDP Act, GDPR, CCPA, PCI DSS 4.0, FSSAI                           |
| **Incident Response**    | 4 severity levels, containment playbooks, 72 h post-mortem         |

> **Critical rule:** Never log PII, tokens, or passwords. The `@faltu/resilience` logger auto-redacts sensitive fields.
> Direct `console.log` calls fail CI.

### Secret Management Rules

| Practice                                 | Enforcement                                       |
| ---------------------------------------- | ------------------------------------------------- |
| No `.env` in git                         | `.gitignore` + CI scan                            |
| Production secrets in GCP Secret Manager | Runtime injection                                 |
| Key rotation                             | Every 90 days, automated                          |
| Prohibited patterns                      | `console.log(password/token/secret)` → CI failure |

---

## 15. Error Handling

### HTTP Status Codes

| Status | Meaning                    | Common Causes                           | Response Code      |
| ------ | -------------------------- | --------------------------------------- | ------------------ |
| 200    | Success (or webhook dedup) | Normal operation                        | —                  |
| 201    | Created                    | Resource created                        | —                  |
| 400    | Bad Request                | Validation failure, invariant violation | `VALIDATION_ERROR` |
| 401    | Unauthorized               | Missing/invalid JWT                     | `UNAUTHORIZED`     |
| 403    | Forbidden                  | Valid JWT, insufficient role            | `FORBIDDEN`        |
| 404    | Not Found                  | Resource missing                        | `NOT_FOUND`        |
| 409    | Conflict                   | Idempotency collision, state rejection  | `CONFLICT`         |
| 410    | Gone                       | API version sunset                      | `VERSION_SUNSET`   |
| 429    | Rate Limit                 | Too many requests                       | `RATE_LIMITED`     |
| 500    | Internal Error             | Unhandled exception                     | `INTERNAL_ERROR`   |
| 503    | Maintenance                | Platform in maintenance mode            | `MAINTENANCE_MODE` |

### Application Error Codes

| Code                        | Source         | Trigger                                                         |
| --------------------------- | -------------- | --------------------------------------------------------------- |
| `INVALID_STATE_TRANSITION`  | Order          | State machine rejected transition (e.g., `CREATED → DELIVERED`) |
| `ORDER_ALREADY_EXISTS`      | Order          | Duplicate creation (idempotency hit)                            |
| `RIDER_BUSY`                | Dispatch       | Rider on another delivery                                       |
| `OUT_OF_BOUNDS`             | Serviceability | Location outside delivery area                                  |
| `INSUFFICIENT_STOCK`        | Inventory      | Item unavailable at pick time                                   |
| `WEBHOOK_ALREADY_PROCESSED` | Payment        | Duplicate webhook (no-op)                                       |
| `REFUND_EXCEEDS_LIMIT`      | Support        | Amount requires supervisor approval                             |
| `MAINTENANCE_MODE`          | Gateway        | Platform in maintenance                                         |

### Error Response Format

```json
{
  "error": {
    "message": "Insufficient stock for product prod_456",
    "code": "INSUFFICIENT_STOCK",
    "details": {
      "productId": "prod_456",
      "requested": 2,
      "available": 0
    },
    "correlationId": "ord_abc123"
  }
}
```

### Idempotency

All mutating cross-service calls use deterministic idempotency keys:

| Operation         | Key                               | TTL     |
| ----------------- | --------------------------------- | ------- |
| Order creation    | `userId + vendorId + totalAmount` | 24 h    |
| Order transitions | `orderId:nextStatus`              | 24 h    |
| Payment webhooks  | `gatewayTxId`                     | 7 days  |
| Payout processing | `orderId`                         | 90 days |
| Weekly sync       | `YYYY-WW`                         | 14 days |

> The API Gateway provides `idempotentOperation()` middleware for services without built-in idempotency. Payment service
> has a separate `ProcessedWebhook` dedup mechanism keyed by `gatewayTxId`.

---

## 16. Performance Considerations

> Load testing baselines: [`docs/LOAD_TESTING.md`](docs/LOAD_TESTING.md) | SLA targets:
> [`docs/SLA_SLO.md`](docs/SLA_SLO.md)

### Service-Level SLA Targets

| Service           | Metric           | Target (p99) |
| ----------------- | ---------------- | ------------ |
| Search            | Query latency    | < 50 ms      |
| Order creation    | End-to-end       | < 500 ms     |
| Payment checkout  | Session creation | < 2 s        |
| Delivery matching | Rider assignment | < 60 s       |
| All API endpoints | Response time    | < 200 ms     |

### Performance Patterns

| Pattern                  | Where              | Why                                                      |
| ------------------------ | ------------------ | -------------------------------------------------------- |
| **Redis DECR**           | Inventory hot path | Atomic stock deduction in microseconds                   |
| **GeoHash in-memory**    | Serviceability     | O(1) store eligibility—no DB query at runtime            |
| **H3 kRing**             | Nearest rider      | O(1) neighbor lookup from hex index                      |
| **WeightedEnsemble ETA** | Logistics          | Historical + live traffic + ML, fallback to static table |
| **Typesense**            | Search             | Sub-20 ms p99, built-in typo tolerance, no JVM           |
| **Tiered Redpanda**      | Event bus          | Hot SSD (7 d) → cold S3 (30 d), partition per city       |

### Capacity Planning

| Metric                  | Value (per city, peak) | Basis                                  |
| ----------------------- | ---------------------- | -------------------------------------- |
| Orders per second       | 500                    | Blinkit Mumbai peak (~1.5M orders/day) |
| Concurrent users        | 50,000                 | 10% of DAU at peak                     |
| Rider location writes/s | 10,000                 | 10,000 riders × 1 write/5 s            |
| Search queries/s        | 2,500                  | 5× order rate (browse-to-buy ratio)    |
| Payment transactions/s  | 250                    | 50% of order rate                      |

### Auto-Scaling Triggers (Kubernetes HPA)

| Metric                     | Target | Scale Up           | Scale Down         |
| -------------------------- | ------ | ------------------ | ------------------ |
| CPU utilization            | 70%    | > 70% for 2 min    | < 50% for 5 min    |
| Memory utilization         | 80%    | > 80% for 2 min    | < 60% for 5 min    |
| Request latency (p99)      | 200 ms | > 200 ms for 1 min | < 100 ms for 5 min |
| Queue depth (Redpanda lag) | 1,000  | > 1,000 for 30 s   | < 100 for 2 min    |

### Circuit Breakers

Every cross-service HTTP call uses a circuit breaker with these defaults:

| Parameter           | Default | Description                                     |
| ------------------- | ------- | ----------------------------------------------- |
| `failure_threshold` | 5       | Consecutive failures before opening             |
| `success_threshold` | 3       | Consecutive successes before half-open → closed |
| `timeout_ms`        | 3,000   | Request timeout per call                        |
| `reset_timeout_ms`  | 30,000  | Time in open state before attempting half-open  |

### Known Constraints

| Constraint                    | Mitigation                                      | Timeline |
| ----------------------------- | ----------------------------------------------- | -------- |
| Firestore read costs at scale | WebSocket push layer                            | Stage 2  |
| ETA accuracy (rule-based)     | ML model on historical data                     | Stage 2  |
| PostgreSQL dead tuple bloat   | pg_repack + auto-vacuum tuning                  | Stage 1  |
| Typesense index freshness     | CDC via Debezium → Redpanda                     | Stage 2  |
| Redpanda rebalance lag        | Static membership + cooperative sticky assignor | Stage 3  |

---

## 17. Testing

> Full strategy: [`docs/TESTING_STRATEGY.md`](docs/TESTING_STRATEGY.md) | Load testing:
> [`docs/LOAD_TESTING.md`](docs/LOAD_TESTING.md)

### Testing Pyramid

```mermaid
graph TB
    subgraph Pyramid
        E2E["E2E (Detox / Playwright)<br/>Full user flows | Nightly"]
        PACT["PACT<br/>Cross-service contracts | Every PR"]
        INT["Integration (Testcontainers)<br/>Repository, DB queries | Every commit"]
        UNIT["Unit (Vitest)<br/>Business logic, service layer | Every commit"]
    end

    subgraph Additional
        LOAD["Load (k6)<br/>Performance baselines | Per release"]
        CHAOS["Chaos (Litmus)<br/>Failure injection | Per release"]
    end

    UNIT --> INT --> PACT --> E2E
    LOAD -.->|complementary| E2E
    CHAOS -.->|complementary| LOAD
```

| Layer           | Tool               | Scope                         | CI Frequency |
| --------------- | ------------------ | ----------------------------- | ------------ |
| **Unit**        | Vitest             | Business logic, service layer | Every commit |
| **Integration** | Testcontainers     | Repository, DB queries        | Every commit |
| **PACT**        | PACT JS            | Cross-service contracts       | Every PR     |
| **E2E**         | Detox / Playwright | Full user flows               | Nightly      |
| **Load**        | k6                 | Performance baselines         | Per release  |
| **Chaos**       | Litmus             | Failure injection             | Per release  |

### Running Tests

```bash
# All tests
pnpm eco test

# Specific service
pnpm --filter @faltu/order-service test

# Type checking
pnpm eco typecheck

# Lint
pnpm eco lint

# Ecosystem gate (must pass before PR)
pnpm eco gate
```

### Quality Gates

```bash
pnpm eco gate  # Runs: test → typecheck → lint → build → audit
```

| Step      | Command                          | Failure Action |
| --------- | -------------------------------- | -------------- |
| Install   | `pnpm install --frozen-lockfile` | Block PR       |
| Lint      | `pnpm eco lint`                  | Block PR       |
| Typecheck | `pnpm eco typecheck`             | Block PR       |
| Test      | `pnpm eco test`                  | Block PR       |
| Build     | `pnpm eco build`                 | Block PR       |
| Audit     | `pnpm eco audit --enforce-delta` | Block PR       |
| PACT      | `pnpm eco pact:verify`           | Block merge    |

> **Enforcement:** If `pnpm eco gate` fails on **any** app (not just yours), you own that regression. Direct
> `console.log` and `any` types fail CI.

---

## 18. CI/CD

### Pipeline Overview

```mermaid
flowchart LR
    A[Push / PR] --> B[Install<br/>pnpm install --frozen-lockfile]
    B --> C[Gate<br/>pnpm eco gate]
    C --> D{Pass?}
    D -->|Yes| E[Build<br/>pnpm eco build]
    D -->|No| F[Reject]
    E --> G[Image<br/>Docker build]
    G --> H[Deploy<br/>Cloud Run / K8s]
    H --> I[Health Check]
    I --> J{Healthy?}
    J -->|Yes| K[Feature Flag<br/>Graduated Rollout]
    J -->|No| L[Rollback]
```

### Merge Requirements

1. `pnpm eco gate` passes
2. At least 1 review approval
3. All comments resolved
4. Branch up-to-date with `main`
5. AGENTS.md audit delta not increased

### Branch Naming

```
<type>/<short-description>

feat/rider-surge-detection
fix/payment-webhook-dedup
refactor/order-service-cleanup
docs/api-reference-update
```

| Type        | When                                 |
| ----------- | ------------------------------------ |
| `feat/`     | New feature or capability            |
| `fix/`      | Bug fix                              |
| `refactor/` | Code restructure, no behavior change |
| `docs/`     | Documentation only                   |
| `test/`     | Test additions or fixes              |
| `infra/`    | CI/CD, Docker, tooling               |

### Commit Messages

```
<type>(<scope>): <description>

feat(order-service): add 90-second acceptance timeout
fix(buyer-app): handle Firestore listener disconnect
```

> **Security:** Secrets managed via GitHub Actions Secrets, scoped to environment. SAST scanning on every PR.

---

## 19. Monitoring & Logging

> Runbook: [`docs/RUNBOOK.md`](docs/RUNBOOK.md) | Incident management:
> [`docs/INCIDENT_MANAGEMENT.md`](docs/INCIDENT_MANAGEMENT.md) | Crash reporting:
> [`docs/CRASH_REPORTING.md`](docs/CRASH_REPORTING.md)

### Structured Logging

Every service emits JSON logs with a consistent schema for OpenSearch ingestion:

```json
{
  "timestamp": "2026-07-18T10:30:00.000Z",
  "level": "INFO",
  "service": "order-service",
  "trace_id": "0af7651916cd43dd8448eb211c80319c",
  "span_id": "b7ad6b7169203331",
  "correlation_id": "ord_abc123",
  "message": "Order created",
  "order_id": "ord_abc123",
  "status": "CREATED"
}
```

| Field            | Required | Description                                |
| ---------------- | -------- | ------------------------------------------ |
| `timestamp`      | Yes      | UTC ISO-8601                               |
| `level`          | Yes      | `DEBUG`, `INFO`, `WARN`, `ERROR`, `FATAL`  |
| `service`        | Yes      | Service name matching RUNBOOK.md           |
| `trace_id`       | Yes      | W3C trace context                          |
| `correlation_id` | Yes      | Business entity ID for request tracing     |
| `error`          | On ERROR | `{kind, stack}`—always include stack trace |

> **Rules:** No `console.log`, no secrets in logs, correlation ID on every line, error logs always include stack traces.

### Distributed Tracing

Every cross-service call carries a W3C `traceparent` header:

```
traceparent: 00-0af7651916cd43dd8448eb211c80319c-b7ad6b7169203331-01
```

| Trace Type                                   | Sampling Rate |
| -------------------------------------------- | ------------- |
| Hot path (checkout, payment, dispatch)       | 100%          |
| Cold path (search, catalog, recommendations) | 10%           |
| Error traces                                 | 100%          |

### Alerting

| Severity                   | Response Time     | Examples                                |
| -------------------------- | ----------------- | --------------------------------------- |
| **P0**—Revenue-impacting   | < 5 min           | Payment webhook down, DB pool exhausted |
| **P1**—Degraded experience | < 15 min          | Slow ETA, stale rider location          |
| **P2**—Non-critical        | < 1 hour          | Analytics dashboard down                |
| **P3**—Cosmetic            | Next business day | Lint regressions, minor UI bugs         |

### Service-Specific Log Fields

| Service  | Additional Fields                                         |
| -------- | --------------------------------------------------------- |
| Order    | `order_id`, `status`, `store_id`, `rider_id`              |
| Payment  | `transaction_id`, `provider`, `amount`, `idempotency_key` |
| Dispatch | `batch_id`, `rider_id`, `sector_key`, `surge_intensity`   |
| Location | `rider_id`, `h3_index`, `speed`, `rate_limited`           |

---

## 20. Troubleshooting

> Comprehensive failure analysis: [`docs/FAILURE_MODES.md`](docs/FAILURE_MODES.md)

### First Response Protocol

```bash
# 1. Check ecosystem health
pnpm eco health
pnpm eco status

# 2. Check service health endpoints
curl http://localhost:3000/health   # API Gateway
curl http://localhost:3002/health   # Order
curl http://localhost:3004/health   # Payment

# 3. Check logs
pnpm eco logs order-service --tail 50

# 4. Check database
pnpm eco db:status
```

### Common Issues

| Symptom                              | Likely Cause                 | Resolution                               |
| ------------------------------------ | ---------------------------- | ---------------------------------------- |
| `pnpm eco status` shows service down | Docker container not running | `docker-compose up -d <service>`         |
| Database connection refused          | PostgreSQL not started       | `docker-compose up -d postgres`          |
| Prisma migration fails               | Schema drift                 | `pnpm --filter @faltu/db prisma db push` |
| JWT validation fails                 | Expired token                | Re-authenticate via Firebase             |
| Webhook returns 401                  | Missing/invalid signature    | Check `RAZORPAY_WEBHOOK_SECRET`          |
| Rider location not updating          | GPS rate limiting            | Max 1 write per 5 seconds (by design)    |
| Order stuck in PENDING_PAYMENT       | Payment not confirmed        | Check Razorpay dashboard for session     |

### Port Conflicts

| Symptom             | Fix                                               |
| ------------------- | ------------------------------------------------- |
| `EADDRINUSE:3000`   | `lsof -ti:3000 \| xargs kill -9`                  |
| `EADDRINUSE:5432`   | `sudo systemctl stop postgresql`                  |
| Metro bundler fails | `killall node` or find and kill the Metro process |

### Known Failure Modes

| Failure                         | Impact                        | Mitigation                                   |
| ------------------------------- | ----------------------------- | -------------------------------------------- |
| Payment gateway timeout         | Order stuck `PENDING_PAYMENT` | Async retry with backoff (1 s, 2 s, 4 s)     |
| Redis out of memory             | Stock DECR fails              | LFU eviction policy, memory-tiered instances |
| Rider batch assignment deadlock | Riders stuck in `ASSIGNED`    | `trySetRiderBusy()` with TOCTOU guard        |
| Webhook replay attack           | Duplicate payment             | `ProcessedWebhook` dedup by `gatewayTxId`    |

### Debugging Checklist

```bash
# 1. Are containers running?
docker ps | grep -E 'postgres|redis'

# 2. Can the database accept connections?
psql "$DATABASE_URL" -c "SELECT 1"

# 3. Are services running?
pnpm eco status

# 4. Check logs for errors
pnpm eco logs order-service --tail 50 | grep ERROR

# 5. Check Turborepo cache (stale cache causes weird issues)
pnpm clean && pnpm install && pnpm eco dev
```

---

## 21. FAQ

<details>
<summary><b>Why 10 minutes? How is that possible?</b></summary>

Prep Time (picker assembles order) runs in parallel with the rider traveling to the store. The `Max()` expression in the
Delivery Time Equation means only the slower path determines total time. Dark stores are positioned within a 2–3 km
radius of dense catchment areas.
</details>

<details>
<summary><b>How do I add a new store to the platform?</b></summary>

Create the store via Catalog Service (`POST /v1/catalog/stores`), configure inventory in Inventory Service, assign
pickers, set up GeoHash serviceability zones, and onboard riders in the delivery zone.
</details>

<details>
<summary><b>How do I add a new microservice?</b></summary>

Follow the new service checklist in [CONTRIBUTING.md](docs/CONTRIBUTING.md): create directory in `apps/backend/`, add
`package.json` with `@faltu/` scope, add Dockerfile, add to `pnpm-workspace.yaml`, add proxy route in API Gateway, add
port to `.env.example`, update docs.
</details>

<details>
<summary><b>What happens when a payment fails?</b></summary>

The order stays in `PENDING_PAYMENT`. An async retry queue with exponential backoff (1 s, 2 s, 4 s) attempts
reprocessing. If unresolved in 30 s, an alert fires. The SLA timer does **not** start until `PAYMENT_CONFIRMED`.
</details>

<details>
<summary><b>How does fraud detection work?</b></summary>

Three-tier system: (1) rule-based (speed > 250 km/h, hex jump > 5 hex/5 s), (2) ML anomaly scoring on transaction
sequences, (3) LLM reasoning for edge cases. Flagged events enter a human review queue.
</details>

<details>
<summary><b>Can I run the platform without Docker?</b></summary>

No. PostgreSQL and Redis are mandatory dependencies. Docker Compose provides the standardized local development
environment.
</details>

<details>
<summary><b>How much RAM do I need?</b></summary>

All 25 services + 11 apps: ~8 GB RAM. For machines with 8 GB total, start only what you need:
`pnpm eco dev catalog,order,payment`.
</details>

<details>
<summary><b>Can I use npm or yarn instead of pnpm?</b></summary>

No. The `packageManager` field in `package.json` enforces pnpm. npm/yarn will fail. This is intentional—pnpm's
content-addressable store is required for CI caching and workspace linking.
</details>

<details>
<summary><b>How do I reset my local database?</b></summary>

```bash
docker-compose down -v    # Destroys volumes (data)
docker-compose up -d      # Fresh start
pnpm --filter @faltu/db prisma db push
pnpm --filter @faltu/db prisma db seed
```

> **Warning:** `docker-compose down -v` destroys all data. Only do this for a full reset.

</details>

---

## 22. Roadmap

> Full detailed roadmap: [`docs/ROADMAP.md`](docs/ROADMAP.md) | Changelog: [`docs/CHANGELOG.md`](docs/CHANGELOG.md)

| Phase                         | Focus                           | Key Deliverables                                             | Timeline   |
| ----------------------------- | ------------------------------- | ------------------------------------------------------------ | ---------- |
| **Phase 1 — Hardening**       | Stability, types, observability | Zero `any`, Paisa migration, structured logging              | Current    |
| **Phase 2 — Performance**     | Real-time, low-latency          | WebSocket push, PostGIS, image optimization                  | 2026 Q3    |
| **Phase 2.5 — AI Foundation** | LLM infrastructure              | AI Gateway, semantic search, AI Reorder                      | 2026 Q3    |
| **Phase 3 — Reliability**     | Fault tolerance                 | Circuit breakers, chaos engineering, multi-region DR         | 2026 Q4    |
| **Phase 3.5 — Identity**      | Modern auth                     | Passkeys, BFF, DPoP, SCIM, ReBAC                             | 2026 Q3–Q4 |
| **Phase 4 — Smart Commerce**  | Data-driven ops                 | Smart substitutions, premium gourmet                         | 2026 H2    |
| **Phase 5 — AI-Native**       | Conversational commerce         | AI Shopping Assistant, MCP Gateway, subscriptions & loyalty; voice commerce (deferred) | 2027 H1    |
| **Phase 6 — Autonomous**      | Self-driving ops                | Agentic experiments, dark store robotics, brand intelligence | 2027 H2+   |

### Key Milestones

```mermaid
gantt
    title WerOne Roadmap
    dateFormat  YYYY-MM
    section Hardening
    Phase 1: 2026-07, 2026-09
    section Performance
    Phase 2: 2026-08, 2026-10
    section AI Foundation
    Phase 2.5: 2026-09, 2026-11
    section Reliability
    Phase 3: 2026-10, 2026-12
    section Identity
    Phase 3.5: 2026-09, 2027-01
    section Smart Commerce
    Phase 4: 2026-10, 2027-03
    section AI-Native
    Phase 5: 2027-01, 2027-06
    section Autonomous
    Phase 6: 2027-06, 2027-12
```

---

## 23. Contributing

> Full contribution guide: [`docs/CONTRIBUTING.md`](docs/CONTRIBUTING.md) | ADR index:
> [`docs/DECISIONS.md`](docs/DECISIONS.md)

### Contribution Workflow

```mermaid
flowchart LR
    A[Branch<br/>feat/description] --> B[Implement]
    B --> C[Test<br/>pnpm eco test]
    C --> D[Gate<br/>pnpm eco gate]
    D --> E[PR<br/>Fill template]
    E --> F[Review<br/>≥1 approval]
    F --> G[Merge]
    G --> H[Deploy]
```

### Before Opening a PR

1. **Run the gate:** `pnpm eco gate`—if it fails on any app, you own that regression
2. **Run the audit:** `pnpm eco audit --enforce-delta`—violations must not increase vs baseline
3. **Self-review:** Zero `any`, zero `console.log`, zero empty catches, all env vars in `.env.example`

### Code Standards

| Rule                                   | Enforcement                              |
| -------------------------------------- | ---------------------------------------- |
| No `any` types                         | TypeScript strict mode                   |
| No `console.log`                       | ESLint rule + CI failure                 |
| All env vars documented                | Missing from `.env.example` = CI warning |
| 5-file layering pattern                | Code review                              |
| All monetary values in paisa (integer) | Code review + type system                |

---

## 24. License

**Proprietary — All Rights Reserved.**

Copyright © 2026 WerOne (FaltU). All rights reserved.

This software and associated documentation files are proprietary and confidential. Unauthorized copying, distribution,
modification, or use of this software, via any medium, is strictly prohibited.

Enterprise licensing inquiries: contact the WerOne team.

---

_Document maintained by the WerOne engineering team. Last updated: 2026-07-18._
