# Local development setup

**Last Updated:** 2026-11-26  
**Status: Implemented** — describes the current monorepo setup flow; optional integrations and production deployment are outside this guide.

> Short path: [ONBOARDING.md](./ONBOARDING.md) · Environment reference: [ENV.md](./ENV.md) · Troubleshooting: [TROUBLESHOOTING.md](./TROUBLESHOOTING.md) · Current implementation: [IMPLEMENTATION_STATUS.md](./IMPLEMENTATION_STATUS.md).

## 1. Prerequisites

| Tool | Required version | Verify |
| --- | --- | --- |
| Node.js | `26.13.1` local pin (compatibility acceptance pending); CI/containers remain on 24 | `node --version` |
| pnpm | `10.33.0` | `pnpm --version` |
| Corepack | Optional on Node 24; not bundled from Node 25 onward | `command -v corepack` |
| Docker Engine or Docker Desktop | Compose v2 | `docker compose version` |
| Git | Installed and configured | `git --version` |

The repository's `package.json` pins `pnpm@10.33.0`. With an existing user-owned nvm installation, select the exact local version and install the pinned package manager (no sudo):

```bash
nvm install 26.13.1
nvm use 26.13.1
npm install --global pnpm@10.33.0
node --version
pnpm --version
docker compose version
```

Corepack is no longer bundled starting with Node 25 ([Node.js documentation](https://nodejs.org/download/release/v25.8.0/docs/api/corepack.html)). On the retained Node 24 baseline, the existing `corepack enable && corepack prepare pnpm@10.33.0 --activate` route is still supported. `make setup` selects Corepack when installed, otherwise uses npm, and rejects a mismatched pnpm version. Use a user-owned Node installation, not sudo or a forced overwrite of Corepack shims. The Node 26 pin is a candidate for local compatibility verification; do not infer production or native-build readiness until exact-head acceptance succeeds.

On Windows, use WSL2 with Docker Desktop integration for the Bash-based Makefile and shell scripts. Android Studio is needed for Android emulator/device builds; Xcode is needed for iOS builds on macOS. These are not required to run the backend.

## 2. Configure the local environment

Clone the private repository using an account with access:

```bash
git clone <repository-url> faltu
cd faltu
cp .env.example .env
```

Generate a unique local secret:

```bash
openssl rand -hex 32
```

Copy the generated value into `.env` as `OTP_HMAC_SECRET=<generated-value>`. The placeholder in `.env.example` is not a usable secret. **The Makefile does not generate this value for you.** Keep `.env` private and never commit real credentials.

Review at least these local settings before starting:

| Variable | Local purpose |
| --- | --- |
| `DATABASE_URL` | PostgreSQL; the checked-in example uses host port 5434 |
| `REDIS_URL` | Redis; the checked-in example uses port 6379 |
| `OTP_HMAC_SECRET` | OTP hashing and authentication-related secret material; must be set |
| `NODE_ENV` | Keep local development at `development` |
| `TEST_DATABASE_URL` | Separate disposable database for integration tests; never point it at the working development database |

See [ENV.md](./ENV.md) for the full variable inventory. Do not copy production credentials into a development environment.

## 3. Install and initialize local services

`make setup` is the repository's supported first-time setup target. It checks Node, pnpm and Docker; installs workspace dependencies; builds workspace packages; starts Docker Compose; waits for PostgreSQL; initializes the database; and seeds local demo data.

Configure the disposable local database and Redis settings first. Explicitly export the reviewed local `DATABASE_URL` matching your `.env` and any applicable local `REDIS_URL` / `TYPESENSE_URL`; do not source untrusted environment files or copy production credentials. Verify the effective Docker context is local. Once you have explicitly authorized local initialization and demo seeding for this invocation, run:

```bash
DB_INIT_CONFIRM=yes ALLOW_DEMO_SEED=yes make setup
```

`make setup` uses `pnpm install --frozen-lockfile`. The devcontainer bootstrap is code-only: it installs dependencies and builds packages without starting Compose, initializing the database or seeding. Run guarded local setup separately when runtime tests are needed. Keep forwarded HTTP and WebSocket ports private; never publish infrastructure ports. Worktrees do not isolate services or databases; see [remote and multi-agent development](./CONTRIBUTING.md#remote-and-multi-agent-development).

The target uses explicit local safeguards for database initialization and demo seeding. Review `Makefile` before adapting it for a remote environment. Do not use demo seeds against production or shared databases.

To inspect the containers:

```bash
docker compose ps
```

## 4. Start the backend

```bash
make dev
# Equivalent entry point:
pnpm eco dev
```

The command builds shared workspace packages, then starts:

| Process | Local address | Role |
| --- | --- | --- |
| HTTP monolith | `http://localhost:3000` | Express API composition root |
| WebSocket gateway | `http://localhost:3001` | WebSocket connections and health endpoint |
| PostgreSQL | `localhost:5434` | Durable database |
| Redis | `localhost:6379` | Session, rate-limit and ephemeral state |

Verify both processes:

```bash
curl -fsS http://localhost:3000/health
curl -fsS http://localhost:3001/health
curl -fsS http://localhost:3000/openapi.json
```

The HTTP monolith composes multiple domain routers and shared capabilities. For exact route-to-module mapping, use [BACKEND_CANONICAL.md](./BACKEND_CANONICAL.md), [modules/README.md](./modules/README.md), [API_CONTRACT_MATRIX.md](./API_CONTRACT_MATRIX.md) and [openapi.yml](./openapi.yml). A package import alone does not mean it has a standalone router or is production-ready.

## 5. Start web and mobile workspaces

### Web

Run the Make target for the UI you are changing:

```bash
make buyer-web
make admin-web
make dark-store-web
make support-web
make manager-web
make supplier-web
make restaurant-web
```

The current Vite port configuration is:

| Web workspace | Local port |
| --- | ---: |
| Buyer | 5173 |
| Admin | 5174 |
| Dark Store | 5175 |
| Support | 5176 |
| Manager | 5180 |
| Supplier Receiving | 5181 |
| Restaurant Partner | 5182 |

Port 5179 is not assigned by these Vite configurations. The Buyer Vite configuration proxies `/api` to the local monolith; other workspaces may have different API wiring.

### Mobile

Start only the mobile workspace you need:

```bash
make buyer-mobile
make delivery-mobile
make picker-mobile
make dark-store-mobile
make restaurant-mobile
```

You can also use pnpm filters, for example:

```bash
pnpm --filter @faltu/buyer-mobile start
```

Expo/Metro chooses or reports its development-server port. Do not hard-code an old port map from a historical setup guide. Physical-device acceptance requires a development build, USB/network configuration and the app-specific test plan; a Metro server or web preview is not device verification.

## 6. Testing and verification

| Goal | Command | Notes |
| --- | --- | --- |
| Unit tests | `pnpm test` | Vitest unit suite |
| Integration tests | `pnpm test:integration` | Requires PostgreSQL/Redis and a separate disposable `TEST_DATABASE_URL` |
| Buyer mobile TSX tests | `pnpm --filter @faltu/buyer-mobile test:tsx` | Included in `pnpm verify` |
| Full repository gate | `pnpm verify` | Build packages, typecheck, unit coverage, mobile TSX tests, app coverage, lint and repository checks |
| Monorepo integrity | `pnpm check:monorepo` | Workspace/API/env/docs/hook/migration checks |
| API contract | `pnpm check:api-contract` | OpenAPI/routes/matrix/API reference |
| Documentation | `pnpm check:docs` | Links, labels, fences and synchronized contract checks |
| WebSocket smoke | `pnpm ws:smoke` | Requires running backend and Redis |

**Integration database isolation:** Set `TEST_DATABASE_URL` to a fresh disposable PostgreSQL database name containing `test`, distinct from `DATABASE_URL` even across hosts. Follow the URL and identifier restrictions in [ENV.md](./ENV.md). The suite refuses to replace an existing database and drops only one it successfully created. If a prior interrupted run left a database behind, choose a new disposable name or have its owner verify and clean up the old database separately. Never point it at production or shared data.

**Integration Redis isolation:** Before each run, provision a fresh exclusive Redis instance (for example a separate disposable Redis container exposing only loopback port 6380) and set `TEST_REDIS_URL=redis://127.0.0.1:6380/0`. PostgreSQL must already be running. The harness never starts or stops shared Compose services or flushes Redis. Dispose of the exclusive instance after the run; never reuse a shared, tunneled or nonempty endpoint. CI provides a separate service. See [ENV.md](./ENV.md).

> **Demo smoke warning:** On the current `master` snapshot, `pnpm demo:e2e` includes payout-ledger cleanup and direct test-fixture mutations. Run it only against a disposable local database. Do not use it against shared development, staging or production. Remove this warning only after the demo safety correction is merged and verified on an executable CI run.

A workflow file or a test definition is not proof that the command ran. For release decisions, retain the exact commit SHA, command, exit code and CI logs/artifacts. See [TEST_CATALOG.md](./TEST_CATALOG.md) and [TESTING_STRATEGY.md](./TESTING_STRATEGY.md).

## 7. Database safety

- `make setup` initializes and seeds the local database.
- Use the documented migration workflow for schema changes: [DATA_MIGRATION.md](./DATA_MIGRATION.md).
- Do not use `prisma db push` as a substitute for a reviewed migration on shared or production data.
- **`make db-reset` is destructive:** it runs `docker compose down -v`, removing Docker volumes before recreating and seeding the database. It destroys local database data. Confirm the target environment and take a backup before running it.
- Never use `make db-reset` or demo seed commands against a shared, staging or production environment.

## 8. Common troubleshooting

| Symptom | First checks |
| --- | --- |
| pnpm version mismatch | Run `corepack enable` and activate pnpm 10.33.0 |
| API exits during startup | Confirm `.env` exists and `OTP_HMAC_SECRET` is set; inspect the monolith logs |
| Database connection fails | Check `docker compose ps`, `DATABASE_URL` host port and PostgreSQL health |
| Redis/session errors | Check `REDIS_URL` and Redis health |
| Workspace import cannot resolve | Run `pnpm install`, then `pnpm build:packages` |
| Mobile app has stale Metro output | Restart Expo with its cache-clear option and rebuild changed workspace packages |
| Port already in use | Identify the owning process before stopping it; do not kill arbitrary processes |

Useful references: [TROUBLESHOOTING.md](./TROUBLESHOOTING.md), [RUNBOOK.md](./RUNBOOK.md), [ENV.md](./ENV.md), [MONOREPO.md](./MONOREPO.md).
