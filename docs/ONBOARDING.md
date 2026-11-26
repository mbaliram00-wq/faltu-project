# Engineer onboarding

**Last Updated:** 2026-11-26  
**Status: Partial** — covers the current local backend path; mobile, app-role and production acceptance remain separate workflows.

> **Audience:** backend and full-stack engineers.  
> **Reading path:** [STAGE1_READING_LIST.md](./STAGE1_READING_LIST.md) → this guide → [API.md](./API.md) → [CONTRIBUTING.md](./CONTRIBUTING.md).  
> **Truth hierarchy:** current code → [IMPLEMENTATION_STATUS.md](./IMPLEMENTATION_STATUS.md) → [API.md](./API.md) / [openapi.yml](./openapi.yml).

## 1. Understand the product and runtime

Faltu's product scope is restaurant food delivery and grocery / quick commerce. The current backend uses a modular monolith for HTTP and a separate WebSocket gateway.

| Process | Local address | Responsibility |
| --- | --- | --- |
| HTTP monolith | `localhost:3000` | API composition root and domain routes |
| WebSocket gateway | `localhost:3001` | Realtime delivery |
| PostgreSQL | `localhost:5434` | Durable application data |
| Redis | `localhost:6379` | Sessions, rate limits and ephemeral state |

There are 24 module package directories and 22 imported package namespaces; 19 packages provide HTTP routers. Other imports are shared capabilities. The app workspace inventory contains 7 web, 5 mobile and 2 TypeScript domain-shell workspaces. These counts describe source structure, not feature completion or release status. Read [modules/README.md](./modules/README.md) and [IMPLEMENTATION_STATUS.md](./IMPLEMENTATION_STATUS.md) before assuming a workflow is implemented.

## 2. Prerequisites

- Node.js `26.13.1` local pin (candidate; Node 24 CI/container baseline retained)
- pnpm `10.33.0`; see [SETUP.md](./SETUP.md) for installation
- Docker Engine/Desktop with Compose v2
- Git
- A local `.env` with a generated `OTP_HMAC_SECRET`

After selecting the Node version and installing the pinned pnpm as described in [SETUP.md](./SETUP.md), prepare the environment:

```bash
node --version
pnpm --version
cp .env.example .env
openssl rand -hex 32
# Copy the generated value into .env as OTP_HMAC_SECRET=<generated-value>.
```

The placeholder in `.env.example` is not a valid secret. See [SETUP.md](./SETUP.md) and [ENV.md](./ENV.md).

## 3. Start the local system

```bash
make setup
make dev
```

Verify the backend:

```bash
curl -fsS http://localhost:3000/health
curl -fsS http://localhost:3001/health
curl -fsS http://localhost:3000/openapi.json
```

## 4. Create a local development session

The local helper creates a Redis-backed session for a seeded demo identity. It does not issue a JWT and it does not exercise the public OTP flow.

```bash
export TOKEN="$(pnpm mint-token buyer)"
```

The helper requires Redis and built workspace packages. Its default buyer identity is the seeded buyer. Supported helper roles are `buyer`, `admin`, `partner`, `picker`, `packer`, `rider`, `kitchen`, `manager`, `support` and `supplier`. Use it only in local development; do not use demo identities or mint-token in production.

For the real client authentication flow, the monolith exposes OTP registration/send/verify, partner registration, refresh, logout and current-session routes. The SMS provider must be configured for OTP delivery. The dev-only `POST /auth/dev-login` route is enabled only when `NODE_ENV=development` and `AUTH_DEV_LOGIN=1`; it is disabled in production. Consult the exact route/auth rows in [API_CONTRACT_MATRIX.md](./API_CONTRACT_MATRIX.md) and [API.md](./API.md).

## 5. Make your first authenticated API request

The demo seed creates these records:

| Entity | ID |
| --- | --- |
| Buyer | `11111111-1111-4111-8111-111111111111` |
| Admin | `99999999-9999-4999-8999-999999999999` |
| Store | `22222222-2222-4222-8222-222222222222` |
| Product | `33333333-3333-4333-8333-333333333333` |

Canonical IDs are in `packages/db/prisma/seed-ids.ts`. The example product is priced at 4,500 paisa (₹45.00); money values in the API are integer paisa.

With the monolith running and `TOKEN` set:

```bash
curl -sS -X POST http://localhost:3000/orders \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d '{
    "storeId": "22222222-2222-4222-8222-222222222222",
    "items": [
      {
        "productId": "33333333-3333-4333-8333-333333333333",
        "quantity": 2
      }
    ]
  }'
```

This is a local seed-backed example. Use [API.md](./API.md) and the served OpenAPI document for the current schema, response shape and route-specific authorization rules.

## 6. Tests and verification

```bash
pnpm test
pnpm check:api-contract
pnpm check:docs
pnpm verify
```

For PostgreSQL/Redis integration tests, configure a separate disposable `TEST_DATABASE_URL` whose database name contains `test` and differs from `DATABASE_URL`, then run `pnpm test:integration`.

> **Data safety:** `make db-reset` removes Docker volumes. The current `pnpm demo:e2e` script mutates payout fixtures and must be used only with a disposable local database. Never run either against shared, staging or production data.

## 7. Where to change what

| Change | Primary source | Contract/docs to review |
| --- | --- | --- |
| HTTP route or validation | `apps/backend/monolith/src/server.ts`, `packages/modules/<domain>/src/` | `API.md`, `openapi.yml`, `API_CONTRACT_MATRIX.md` |
| Domain behavior | `packages/modules/<domain>/src/service.ts` | Module guide, tests, `IMPLEMENTATION_STATUS.md` if live status changes |
| Environment variable | `packages/utils/src/env.ts`, `.env.example` | `ENV.md` |
| Database schema | Prisma schema and migrations under `packages/db/` | `DATA_MODEL.md`, `DATA_MIGRATION.md` |
| Shared client transport | `packages/api-client/` | Client/API documentation and affected app tests |
| Architecture decision | `docs/adr/` | `DECISIONS.md`, architecture docs and relevant runbooks |

## 8. Essential references

- [SETUP.md](./SETUP.md) — complete local setup and safety notes
- [MONOREPO.md](./MONOREPO.md) — workspaces, package exports and commands
- [API.md](./API.md) — public HTTP contract
- [TEST_CATALOG.md](./TEST_CATALOG.md) — current test-file inventory
- [CONTRIBUTING.md](./CONTRIBUTING.md) — branch, review and documentation rules
- [RUNBOOK.md](./RUNBOOK.md) — operational procedures
