# Faltu — Bihar-first food and grocery delivery

Faltu is a Bihar-first hyperlocal commerce product for **restaurant food delivery** and **grocery / quick commerce**. The product does not include dine-in, table booking, pharmacy, travel, events, or unrelated service verticals.

> **Delivery objective, not a measured SLO:** 10 minutes order-to-doorstep at p95 is a product target. Do not describe it as an achieved service level until production telemetry demonstrates it.

The backend is currently composed as a modular monolith plus a separate WebSocket gateway. Product specifications, prototypes, package imports and workspace presence do not prove a feature is complete or production-ready. Use [implementation status](docs/IMPLEMENTATION_STATUS.md) and source code for current truth.

## Start here

| Need | Document |
| --- | --- |
| New engineer | [Engineer onboarding](docs/ONBOARDING.md) |
| Local development setup | [Setup guide](docs/SETUP.md) |
| Live vs planned capabilities | [Implementation status](docs/IMPLEMENTATION_STATUS.md) |
| Current HTTP contract | [API reference](docs/API.md) · [OpenAPI](docs/openapi.yml) · [API contract matrix](docs/API_CONTRACT_MATRIX.md) |
| Workspace and package map | [Monorepo guide](docs/MONOREPO.md) · [Application portfolio](docs/APP_PORTFOLIO.md) · [Module inventory](docs/modules/README.md) |
| Contributing | [Contributing guide](docs/CONTRIBUTING.md) |
| Documentation index | [docs/README.md](docs/README.md) |
| Agent instructions | [AGENTS.md](AGENTS.md) |
| Security disclosure | [SECURITY.md](SECURITY.md) |
| License | [LICENSE](LICENSE) |

## Current system at a glance

| Component | Local address | Responsibility |
| --- | --- | --- |
| HTTP monolith | `http://localhost:3000` | API composition root and domain routing |
| WebSocket gateway | `http://localhost:3001` | Authenticated real-time delivery |
| PostgreSQL | `localhost:5434` | Durable application data |
| Redis | `localhost:6379` | Sessions, rate limits, real-time fan-out and ephemeral state |

**Source inventory:** 24 directories exist under `packages/modules/*`; 22 package namespaces are imported by the monolith composition root. Of these, 19 packages provide HTTP routers; `eta`, `event-bus` and `risk-engine` are imported capabilities, not standalone HTTP routers. `rider-onboarding` is an unwired scaffold and `web-tokens` is a frontend token package. See [the module inventory](docs/modules/README.md). Importing a package does not establish feature completion.

**Application workspaces:** 14 direct application workspaces remain: 7 web, 5 mobile and 2 shared TypeScript domain packages (`buyer-app`, `delivery-app`). The smaller portfolio keeps the actual buyer, partner, rider and fulfilment workflows while retiring redundant clients only after role-parity acceptance. Workspace presence is not proof of screen completeness, successful builds, role acceptance or production readiness.

**Web UI ports:** Buyer 5173 · Admin 5174 · Dark Store 5175 · Support 5176 · Manager 5180 · Supplier Receiving 5181 · Restaurant Partner 5182. Port 5179 is not assigned by the current Vite configurations. See [the full workspace map](docs/MONOREPO.md).

## Quick start

Prerequisites: Node.js `26.13.1` (local version pin; Node 24.3+ remains the supported CI/container baseline), pnpm `10.33.0`, Docker Engine/Desktop with Compose v2, and Git. On Node 26 install the pinned pnpm via npm; see [local setup](docs/SETUP.md). Node 26 runtime acceptance is pending.

```bash
# Create your local environment file and set OTP_HMAC_SECRET first.
cp .env.example .env
openssl rand -hex 32
# Put the generated value in .env as OTP_HMAC_SECRET=<generated-value>.

make setup
make dev
curl -fsS http://localhost:3000/health
curl -fsS http://localhost:3001/health
```

Full setup, environment and app commands are in [docs/SETUP.md](docs/SETUP.md). First authenticated local API call: [docs/ONBOARDING.md](docs/ONBOARDING.md).

> **Data safety:** `make db-reset` removes Docker volumes and destroys local database data. The current `pnpm demo:e2e` script performs payout-ledger cleanup and fixture mutations; run it only against a disposable local database, never a shared, staging or production database. Re-check this warning after the demo script's safety fix is merged and verified.

## Common commands

| Command | Purpose |
| --- | --- |
| `make setup` | Install dependencies, build workspace packages, start Compose services, initialize and seed the local database |
| `make dev` / `pnpm eco dev` | Build shared packages and start the HTTP monolith plus WebSocket gateway |
| `pnpm test` | Run unit tests |
| `pnpm test:integration` | Run PostgreSQL/Redis integration tests; requires a separate disposable `TEST_DATABASE_URL` |
| `pnpm verify` | Full repository gate: build, typecheck, unit coverage, buyer-mobile TSX tests, lint and integrity checks |
| `pnpm check:monorepo` | Workspace, API, environment-doc, hook-order, docs and migration-chain checks |
| `pnpm check:repo-hygiene` | Check tracked files for root screenshots, local secrets and generated build artifacts |
| `pnpm check:api-contract` | Compare OpenAPI, routes, matrix and API reference |
| `pnpm check:docs` | Documentation integrity and consistency checks |
| `pnpm ws:smoke` | WebSocket + Redis smoke test; requires running services |
| `pnpm demo:e2e` | End-to-end demo smoke; disposable local database only (see warning above) |

Use `make <role>-web` or `make <role>-mobile` to start the matching app where a Make target exists.

## Repository layout

```text
apps/backend/monolith/      # Express HTTP composition root
apps/backend/ws-gateway/    # WebSocket gateway
apps/*-web/                 # Seven retained Vite web workspaces
apps/*-mobile/              # Five retained Expo mobile apps
apps/buyer-app/             # TypeScript domain shell
apps/delivery-app/          # TypeScript domain shell
packages/modules/           # Domain modules and shared capabilities
packages/api-client/        # Shared client-to-backend transport
packages/db/                # Prisma schema, migrations and client
packages/utils/              # Auth, environment, errors, logging and utilities
packages/types/              # Shared types
docs/                        # Engineering docs, standards, research and audits
```

## Documentation and implementation authority

1. **Current code and configuration** — behavior that is actually implemented.
2. [IMPLEMENTATION_STATUS.md](docs/IMPLEMENTATION_STATUS.md) — source-backed live, partial, planned and blocked status.
3. [API.md](docs/API.md), [openapi.yml](docs/openapi.yml) and [API_CONTRACT_MATRIX.md](docs/API_CONTRACT_MATRIX.md) — HTTP contract.
4. Architecture, product, roadmap and research documents — design intent or evidence snapshots unless explicitly marked as implemented.

A test file, CI workflow definition, package import, mock screen or design specification is not execution evidence. Record the exact revision and successful command output before calling a build, test or release gate passed.
