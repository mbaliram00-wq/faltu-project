# Faltu — Hyperlocal 10-Minute Delivery Platform

> Instant q-commerce constrained by one SLO: **10 minutes order-to-doorstep, p95** (product target).  
> **Stage 1 (live spine):** modular monolith — order/payment/inventory/cart/catalog/dispatch/notification + WS.  
> Prototypes exist beyond spine; trust [`docs/IMPLEMENTATION_STATUS.md`](docs/IMPLEMENTATION_STATUS.md).

| Start here | Link |
| --- | --- |
| **New engineer (short path)** | [`docs/STAGE1_READING_LIST.md`](docs/STAGE1_READING_LIST.md) |
| **Stage 1 freeze / sign-off** | [`docs/STAGE1_CHECKLIST.md`](docs/STAGE1_CHECKLIST.md) |
| **Stage 2–5 lite** | [`STAGE2`](docs/STAGE2_CHECKLIST.md) · [`STAGE3`](docs/STAGE3_CHECKLIST.md) · [`STAGE4`](docs/STAGE4_CHECKLIST.md) · [`STAGE5`](docs/STAGE5_CHECKLIST.md) |
| Clone → first API call | [`docs/ONBOARDING.md`](docs/ONBOARDING.md) |
| Live vs planned | [`docs/IMPLEMENTATION_STATUS.md`](docs/IMPLEMENTATION_STATUS.md) |
| Forward stages (A–E) | [`docs/IMPLEMENTATION_STAGES.md`](docs/IMPLEMENTATION_STAGES.md) |
| HTTP API | [`docs/API.md`](docs/API.md) · [`docs/openapi.yml`](docs/openapi.yml) |
| Docs index | [`docs/README.md`](docs/README.md) |
| **AI agent entry** | [`AGENTS.md`](AGENTS.md) |
| Security disclosure | [`SECURITY.md`](SECURITY.md) · License: [`LICENSE`](LICENSE) |

---

## Stage 1 at a glance

| Process | Port | Package |
| --- | --- | --- |
| HTTP monolith | 3000 | `@faltu/monolith` |
| WebSocket gateway | 3001 | `@faltu/ws-gateway` |
| PostgreSQL | 5434 (host) | `@faltu/db` (Prisma) |
| Redis | 6379 | Rate limit · WS pub/sub · **cart** |

**Core domain modules:** order · payment · inventory · notification · dispatch · catalog · cart  
**Current package inventory:** 24 directories under `packages/modules/*`; 22 are imported by the monolith composition root. Import does not imply a public route or production readiness; see [`docs/modules/README.md`](docs/modules/README.md).  

**Live HTTP (summary):** health, OpenAPI, `/me`, `/orders/*`, `/payments/*`, `/inventory/*`, `/stores/*`, `/catalog/search`, `/cart/*`, `/dispatch/*`, `/notifications/*`.  

**Roles:** buyer · admin · support · supplier · partner · picker · rider · kitchen · manager (`pnpm mint-token <role>`).  

**Lifecycle:** cart/order create (HARD reserve) → pay → kitchen/picker → **dispatch assign** → rider → deliver (consume) or fail→return (release).  

**Clients:** `@faltu/api-client` · **9 Vite UIs** (:5173–:5181) · **Expo** (`make buyer-mobile` is a real app; other `*-mobile` are shells).

---

## Quick start

```bash
# Prerequisites: Node 24+, pnpm 10.33 (Corepack), Docker
make setup          # install, docker up, schema, seed, build packages
make dev            # monolith + ws-gateway
curl -sS http://localhost:3000/health
pnpm demo:e2e       # full lifecycle smoke
pnpm ws:smoke       # WebSocket + Redis fanout
```

Full walkthrough with JWT mint and seed IDs: [`docs/ONBOARDING.md`](docs/ONBOARDING.md).

---

## Common commands

| Command | Purpose |
| --- | --- |
| `make dev` / `pnpm eco dev` | Run API + WS gateway |
| `make buyer-web` … `supplier-web` | Vite UIs :5173–:5181 |
| `make demo-e2e` | API smoke (order + cart + dispatch + notifs) |
| `make ws-smoke` | WS subscribe + Redis broadcast |
| `make buyer-mobile` … | Expo role shells |
| `pnpm verify` | Full repository gate (see root `package.json`; requires executed CI/local evidence) |
| `pnpm check:api-contract` | OpenAPI ↔ routes ↔ docs matrix |
| `pnpm check:docs` | Documentation quality |
| `pnpm test` | Unit tests |
| `make db-reset` | Wipe DB volumes and re-seed |

Workspace map: [`docs/MONOREPO.md`](docs/MONOREPO.md). Contributing: [`docs/CONTRIBUTING.md`](docs/CONTRIBUTING.md).

---

## Repository layout

```text
apps/backend/monolith/     # Express HTTP edge
apps/backend/ws-gateway/   # WebSocket fan-out
apps/*-web/                # Vite role UIs (9); buyer-web = React UI
apps/*-mobile/             # Expo; buyer-mobile real app, others shells
apps/buyer-app, delivery-app/  # TS domain shells (others removed 2026-08)
packages/modules/          # order, payment, inventory, notification,
                           # dispatch, catalog, cart
packages/api-client/       # Stage 1 fetch client
packages/db/               # Prisma
packages/utils/            # auth, env, error, logger, validate
packages/types/            # shared types
docs/                      # engineering knowledge base
```

---

## Truth hierarchy

1. **Code**  
2. [IMPLEMENTATION_STATUS.md](docs/IMPLEMENTATION_STATUS.md)  
3. [API.md](docs/API.md) + [openapi.yml](docs/openapi.yml)  
4. Everything else (ARCHITECTURE / apps/* product specs may be aspirational)
