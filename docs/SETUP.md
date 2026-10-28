# Local Development Setup

**Last Updated:** 2026-08-14
**Status: Implemented (Stage 1)**

> Clone to running system in a handful of commands.
>
> Prefer the short path first: [ONBOARDING.md](./ONBOARDING.md). Env details: [ENV.md](./ENV.md). Stuck: [TROUBLESHOOTING.md](./TROUBLESHOOTING.md).
>
> **Stage 1 monolith:** HTTP API at `apps/backend/monolith/` mounting **order**, **payment**, and **inventory** (unversioned paths). WS gateway on `:3001`. Multi-service topology is **Planned**. See [IMPLEMENTATION_STATUS.md](./IMPLEMENTATION_STATUS.md), [BACKEND_CANONICAL.md](./BACKEND_CANONICAL.md), [API.md](./API.md).

---

## Table of Contents

1. [Executive Summary](#1-executive-summary)
2. [Prerequisites](#2-prerequisites)
3. [Quick Start](#3-quick-start)
4. [Architecture](#4-architecture)
5. [Step-by-Step Setup](#5-step-by-step-setup)
6. [Port Map](#6-port-map)
7. [Verification](#7-verification)
8. [Daily Workflow](#8-daily-workflow)
9. [Performance Optimisation](#9-performance-optimisation)
10. [Troubleshooting](#10-troubleshooting)
11. [FAQ](#11-faq)
12. [Related Documentation](#12-related-documentation)

---

## 1. Executive Summary

This document covers the complete local development workflow for Faltu:

| Step | Duration (first time) | Duration (subsequent) |
|---|---|---|
| Prerequisites & clone | 30 min (tool installs) | — |
| `pnpm install` | 5–10 min | 30 s (cached) |
| Docker compose up | 3–5 min (image pulls) | 10 s |
| Database bootstrap | 1 min | — |
| Start services | 10 s | 10 s |
| **Total** | **~45 min** | **~30 s** |

All services run natively on the host (not in Docker) for hot-reload performance. Only data stores (PostgreSQL, Redis) run in containers.

---

## 2. Prerequisites

### Required Tools

| Tool | Version | Purpose | Verification |
|---|---|---|---|
| **Node.js** | 24.x LTS | Runtime for all apps and services | `node --version` |
| **pnpm** | 10.33.0 | Package manager (enforced by `package.json`) | `pnpm --version` |
| **Docker** | 24+ | Container runtime for data stores | `docker info` |
| **Docker Compose** | v2 | Container orchestration | `docker compose version` |
| **Git** | 2.40+ | Version control | `git --version` |
| **Watchman** | Latest | React Native file watching (macOS/Linux) | `watchman --version` |

> **pnpm version enforcement:** Corepack auto-installs the correct version from `packageManager` in `package.json`. Run `corepack enable` if you get version mismatch errors.

### Optional Tools

| Tool | Purpose | When You Need It |
|---|---|---|
| **Expo Go** (iOS/Android) | Run mobile apps on physical device | Developing buyer-app, delivery-app, or picker-packer-app |
| **Xcode** (macOS) | iOS simulator | Developing iOS-specific features |
| **Android Studio** | Android emulator | Developing Android-specific features |
| **Firebase CLI** | Deploy Firestore rules, auth config | Modifying auth or security rules |

### Hardware Requirements

| Configuration | Can Run |
|---|---|
| 16 GB+ RAM | Monolith + all apps + containers |
| 8 GB RAM | Monolith + 2 apps + containers |
| Apple Silicon (M1+) | Full stack |
| Intel Mac / Linux | Full stack |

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
# Watchman: download from https://facebook.github.io/watchman/docs/install.html
```

</details>

---

## 3. Quick Start

```bash
# 1. Clone the repository
git clone <repo-url> faltu
cd faltu

# 2. Full setup (tools check, infra start, schema push, seed)
make setup

# 3. Start monolith + WS gateway (order, payment, inventory modules)
make dev
# or: pnpm eco dev

# 4. Verify
curl http://localhost:3000/health
curl http://localhost:3001/health
curl http://localhost:3000/openapi.json | head -c 80

# Or use VS Code dev container:
#   Reopen in Container → Ctrl/Cmd+Shift+P → "Dev Containers: Reopen in Container"
```

> Full setup (`make setup`) takes ~5 min first time (image pulls). Subsequent startups: ~10 seconds. VS Code dev container is available at `.devcontainer/devcontainer.json` — reopen in container for a zero-config environment.

---

## 4. Architecture

### 4.1 Local Development Topology

Services run natively on the host for hot-reload performance. Only data stores run in Docker containers.

```mermaid
flowchart LR
    subgraph Host["Your Machine"]
        direction LR
        A[Docker Compose] --> B[PostgreSQL :5434 host / 5432 container]
        A --> C[Redis :6379]
        D[make dev] --> E[Monolith :3000]
        D --> F[WS Gateway :3001]
        D --> G[Mobile Apps Expo :8081]
    end
```

### 4.2 Process Architecture

```mermaid
graph TB
    subgraph Docker["Docker Containers"]
        PG[PostgreSQL :5434 host]
        RD[Redis :6379]
        RP[Redpanda :19092]
        TP[Temporal :7233]
    end

    subgraph Host["Host Processes (pnpm eco dev)"]
        ML[Monolith :3000<br/>order, payment, dispatch<br/>inventory, picker, notification<br/>user, catalog]
        WS[WS Gateway :3001]
    end

    subgraph Expo["Expo Metro Bundlers"]
        BA[Buyer App :8081]
        DA[Delivery App :8082]
        PA[Picker-Packer App :8083]
    end

    Host -->|localhost| Docker
    Expo -->|localhost| Host
```

> **Key principle:** Faltu uses a modular monolith deployment model for Stage 1. All services run in separate processes during development but maintain strict module boundaries. See [ARCHITECTURE.md](ARCHITECTURE.md#32-modular-monolith--extract-on-threshold) for the extraction triggers.

---

## 5. Step-by-Step Setup

### 5.1 Clone & Install

```bash
git clone <repo-url> faltu
cd faltu
pnpm install
```

The install produces:
- `node_modules/` with all dependencies (workspace-linked)
- `packages/*` built (TypeScript compiled)
- Husky git hooks installed (pre-commit lint, pre-push gate)

> **Troubleshooting:** If `pnpm install` fails with `ERR_PNPM_VERSION_MISMATCH`, run `corepack enable && corepack prepare`.

### 5.2 Environment Configuration

```bash
# Auto-generated (or copy manually):
make setup  # creates .env, generates OTP_HMAC_SECRET
```

> Environment is auto-configured by `make setup`. For manual reference: [`docs/ENV.md`](ENV.md). The monolith reads all config from the single `.env` at root — no per-service `.env` files needed until extraction to standalone service.

**Security warning:** Never commit `.env` files to git. The `.gitignore` excludes `.env`, but verify before `git add`. Use GCP Secret Manager in production (see [SECURITY.md](SECURITY.md#secrets-management)).

### 5.3 Start Infrastructure

```bash
make setup  # starts docker compose up -d for all containers
```

Expected output:
```
[+] Running 3/3
 ✔ Network faltu_default    Created
 ✔ Container faltu-postgres  Started
 ✔ Container faltu-redis     Started
```

Verify:
```bash
docker ps --format "table {{.Names}}\t{{.Status}}\t{{.Ports}}"
```

```
NAMES                STATUS              PORTS
faltu-postgres-1     Up 5 seconds        0.0.0.0:5434->5432/tcp
faltu-redis-1        Up 5 seconds        0.0.0.0:6379->6379/tcp
```

For full functionality (event bus, saga orchestration), start all infra:
```bash
docker compose up -d
```

### 5.4 Database Setup

```bash
make setup  # pushes schema + seeds in one step
# Or manually:
make db-reset  # wipes volumes, recreates DB, re-seeds
```

The `make setup` command automatically pushes the Prisma schema and seeds **demo data aligned with [API.md](./API.md)**:

| Entity | Seed ID |
| --- | --- |
| Buyer | `11111111-1111-4111-8111-111111111111` |
| Admin | `99999999-9999-4999-8999-999999999999` |
| Store | `22222222-2222-4222-8222-222222222222` |
| Product (Amul Butter, 4500 paisa) | `33333333-3333-4333-8333-333333333333` |
| Inventory | available **42**, reserved **3** |

Constants: `packages/db/prisma/seed-ids.ts`. Re-seed anytime: `pnpm eco db:seed`.

> **Schema changes:** After modifying any `schema.prisma` file, run `pnpm --filter @faltu/db prisma generate` to regenerate the Prisma client (outputs to `packages/db/src/generated/prisma/`). Then `pnpm --filter @faltu/db prisma db push` to apply.
> **Prisma 7:** Configuration is in `packages/db/prisma.config.ts`. The generated client uses `@prisma/adapter-pg` for PostgreSQL connectivity — no Rust binary is bundled.

### 5.5 Start Services

```bash
# Start monolith (:3000) + WebSocket gateway (:3001)
pnpm eco dev
# or: make dev
```

**Stage 1 monolith** mounts three domain modules in one Express process on port 3000:

| Mount | Module |
| --- | --- |
| `/orders` | `@faltu/modules/order` |
| `/payments` | `@faltu/modules/payment` |
| `/inventory` | `@faltu/modules/inventory` |

Also: `GET /health`, `GET /openapi.json`, `GET /openapi.yaml`.

The WebSocket gateway runs on port 3001 (`GET /health` + WebSocket `?token=` — JWT, `sub` = identity).

Each starts with:
- Hot-reload (file changes restart automatically)
- Source maps enabled
- Verbose logging to stdout
- Health endpoint at `GET /health`

### 5.6 Start Mobile Apps

```bash
# Start specific app
pnpm --filter buyer-app start

# Start on iOS simulator
pnpm --filter buyer-app ios

# Start on Android emulator
pnpm --filter buyer-app android

# Start with Expo Go (scan QR code)
pnpm --filter buyer-app start
```

| Filter | App | Port |
|---|---|---|
| `buyer` | Buyer App | 8081 |
| `delivery` | Delivery App | 8082 |
| `picker-packer` | Picker-Packer App | 8083 |
| `kitchen` | Kitchen App | 8084 |
| `partner` | Partner App | 8085 |
| `manager` | Manager App | 8086 |
| `admin` | Admin App | 8087 |
| `support-agent` | Support Agent App | 8088 |

---

## 6. Port Map

| Service | Port | Scope | Docker | Hot Reload |
|---|---|---|---|---|---|
| **Monolith** | 3000 | All traffic | No | Yes |
| **WS Gateway** | 3001 | Real-time push | No | Yes |
| **PostgreSQL** | 5434 (host) | Data | Yes | — |
| **Redis** | 6379 | Cache | Yes | — |
| **Redpanda** | 19092 (Kafka API) | Event Bus | Yes | — |
| **Temporal** | 7233 | Workflows | Yes | — |
| **Expo (buyer-app)** | 8081 | Mobile | No | Yes |
| **Expo (delivery-app)** | 8082 | Mobile | No | Yes |
| **Expo (picker-packer-app)** | 8083 | Mobile | No | Yes |

---

## 7. Verification

### 7.1 Health Checks

```bash
# Monolith health
curl http://localhost:3000/health

# WS Gateway health
curl http://localhost:3001/health
```

Expected output:
```json
{ "status": "ok" }
```

### 7.2 Smoke Test

```bash
# Create a test order against the monolith
curl -X POST http://localhost:3000/orders \
  -H "Content-Type: application/json" \
  -d '{
    "buyerId": "00000000-0000-0000-0000-000000000001",
    "storeId": "00000000-0000-0000-0000-000000000002",
    "items": [{"productId": "00000000-0000-0000-0000-000000000003", "quantity": 1}]
  }'
```

Expected response:
```json
{
  "id": "ord_abc123",
  "status": "CREATED",
  "items": [{"productId": "00000000-0000-0000-0000-000000000003", "quantity": 1, "unitPricePaisa": 0}],
  "totalPaisa": 0,
  "createdAt": "2026-07-20T10:30:00.000Z"
}
```

### 7.3 Pre-Push Gate

```bash
pnpm verify
```

Runs in order:
1. `pnpm typecheck` — TypeScript compilation check
2. `pnpm test` — unit + integration tests
3. `pnpm lint` — ESLint with `@typescript-eslint` strict ruleset
4. `pnpm build` — production build (dry run)

If any step fails, the gate exits immediately. Fix the failure before pushing.

---

## 8. Daily Workflow

### 8.1 Common Commands

| Task | Command |
|---|---|
| Full setup | `make setup` |
| Start monolith | `make dev` |
| Run tests | `pnpm test` |
| Check types | `pnpm typecheck` |
| Lint | `pnpm lint` |
| Pre-push gate | `pnpm verify` |
| Reset database | `make db-reset` |
| Build all | `pnpm build` |
| Clean + rebuild | `make clean && make setup` |

### 8.2 Database Commands

```bash
# Open Prisma Studio (GUI)
pnpm --filter @faltu/db prisma studio

# Create migration after schema change
pnpm --filter @faltu/db prisma migrate dev --name add-inventory-batch
```

---

## 9. Performance Optimisation

### 9.1 RAM Management

| Scenario | Command | RAM Usage |
|---|---|---|
| Backend only | `make dev` | ~1 GB |
| Full frontend + backend | `make dev` (backend) + separate Expo | ~3 GB |

### 9.2 Fast Iteration

```bash
# Watch mode for a shared package
pnpm --filter @faltu/types build --watch

# Skip typecheck for quick iteration (not for commits)
pnpm --filter @faltu/monolith dev
```

> **Warning:** `--no-typecheck` bypasses TypeScript compilation. Use only for rapid prototyping. Never push without typecheck.

---

## 10. Troubleshooting

### 10.1 Installation Issues

#### "pnpm version mismatch"

```
ERR_PNPM_VERSION_MISMATCH  This project requires pnpm X but Y is installed
```

**Fix:**
```bash
corepack enable
corepack prepare
pnpm --version  # should match packageManager in package.json
```

#### "Module not found: @faltu/types"

**Fix:**
```bash
pnpm --filter @faltu/types build
pnpm install  # re-link workspaces
```

### 10.2 Infrastructure Issues

#### Port conflicts

```
Error: listen EADDRINUSE :::3000
```

**Resolution:**
```bash
lsof -i :3000
kill -9 <PID>
```

#### Docker containers fail to start

```bash
docker logs faltu-postgres-1
lsof -i :5434
docker compose down -v && docker compose up -d
```

> **Warning:** `docker compose down -v` destroys volumes.

### 10.3 Database Issues

#### "PrismaClientInitializationError"

```
PrismaClientInitializationError: Can't reach database server
```

**Causes:**
- PostgreSQL container not running
- `DATABASE_URL` points to wrong host or port
- Schema not generated after pull

**Checklist:**
```bash
# 1. Is PostgreSQL running?
docker ps | grep postgres

# 2. Can you connect directly?
psql "$DATABASE_URL"

# 3. Regenerate Prisma client
pnpm --filter @faltu/db prisma generate
pnpm --filter @faltu/db prisma db push
```

#### Connection pool exhausted

```
Error: ConnectorError: Query pool P0 has been closed or pool is full
```

**Fix:** Increase `DATABASE_URL` connection limit or restart the service to release stale connections.

### 10.4 Auth Issues

### 10.5 Runtime Issues

#### Service not starting

```bash
# Check logs
pnpm eco logs monolith

# Verify dependencies: is PostgreSQL running?
pnpm eco db:status
```

#### Cross-service timeout

```bash
# Check service health
pnpm eco health

# Verify target service is running
curl http://localhost:<port>/health
```

#### Hot-reload not reflecting changes

**Causes:**
- TypeScript watch mode crashed
- Shared package (`packages/*`) not rebuilt
- Expo Metro bundler cache stale

**Fix:**
```bash
# Restart the service
pnpm eco dev

# Clear Metro cache
pnpm --filter buyer-app start --clear

# Rebuild shared packages
pnpm --filter @faltu/types build
```

### 10.6 Debugging Matrix

| Scenario | Debug Command |
|---|---|
| Service not starting | `pnpm eco logs monolith` |
| Database not responding | `pnpm eco db:status` |
| Slow queries | Enable Prisma logging: `DATABASE_URL?debug=true` |
| Cross-service timeout | `pnpm eco health` |
| Mobile app not connecting | `curl http://localhost:3000/health` (gateway must be running) |
| Event bus issues | `docker logs faltu-redpanda-1 --tail 50` |
| Type error after pull | `pnpm typecheck` to identify the break |

---

## 11. FAQ

**Q: Do I need to start all services and apps?**

No. The monolith runs Stage 1 domain modules (order, payment, inventory) in one process. Start only the mobile apps you need separately.

**Q: Why pnpm and not npm/yarn?**

The `packageManager` field in `package.json` enforces pnpm. npm/yarn produce `ERR_PNPM_VERSION_MISMATCH`. pnpm provides:
- Disk-efficient node_modules (content-addressable storage)
- Strict dependency isolation (no phantom dependencies)
- Workspace protocol for monorepo packages

**Q: How do I reset the database?**

```bash
docker compose down -v            # wipes volumes
docker compose up -d              # fresh start
pnpm --filter @faltu/db prisma db push && pnpm --filter @faltu/db prisma db seed
```

**Q: How much RAM do I need?**

Monolith + 2 apps + containers: ~3 GB. 8 GB machine is sufficient for all development work.

**Q: My changes aren't showing up in the running app.**

Three common causes:
1. **Monolith not watching:** Restart with `make dev`
2. **Shared package stale:** `pnpm --filter @faltu/types build`
3. **Metro cache:** Clear with `pnpm --filter buyer-app start --clear`

**Q: How do I update the Prisma schema after pulling changes?**

```bash
pnpm --filter @faltu/db prisma generate
pnpm --filter @faltu/db prisma db push
```

If there are pending migrations: `pnpm --filter @faltu/db prisma migrate dev`

**Q: Can I use VS Code dev containers?**

Yes. The project includes `.devcontainer/devcontainer.json`. Reopen in Container (Cmd/Ctrl+Shift+P → "Dev Containers: Reopen in Container") for a zero-config environment.

**Q: How do I extract a module into a standalone service?**

See [ADR-043](adr/043-single-language-mvp.md#consequences) — extraction triggers are documented per module. The extraction pathway: copy the module package to `apps/backend/{service}/`, implement the same interface in the target language, archive the TS module as reference.

---

## 12. Related Documentation

| Document | Purpose |
|---|---|
| [`../README.md`](../README.md) | Project overview, installation, API reference |
| [`ARCHITECTURE.md`](ARCHITECTURE.md) | System architecture, service topology, data flow |
| [`ENV.md`](ENV.md) | Environment variable reference (80+ variables) |
| [`CONTRIBUTING.md`](CONTRIBUTING.md) | PR workflow, code standards, testing |
| [`RUNBOOK.md`](RUNBOOK.md) | Operational runbook for on-call engineers |
| [`ECOSYSTEM_FUTURE_PROOF.md`](ECOSYSTEM_FUTURE_PROOF.md) | Phased build plan and phase priority corrections |
| [`BACKEND_CANONICAL.md`](BACKEND_CANONICAL.md) | Service layering conventions and patterns |
