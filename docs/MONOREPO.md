# Monorepo Layout (Stage 1)

**Last Updated:** 2026-11-21
**Status: Partial** — backend live; 9 Vite web UIs + Expo mobile (buyer-mobile is a real app; other `*-mobile` shells); only `buyer-app`/`delivery-app` TS domain shells remain

> Canonical workspace map. Live HTTP: [API.md](./API.md). Backend mounts: [BACKEND_CANONICAL.md](./BACKEND_CANONICAL.md).
> Naming: [NAMING.md](./NAMING.md) · Reading list: [STAGE1_READING_LIST.md](./STAGE1_READING_LIST.md)

---

## Safe local maintenance (2026-11-22)

`make clean` removes generated dependencies and build output only. It **does not**
stop Docker, remove named volumes or reset PostgreSQL/Redis. Do not use
`docker compose down -v` for ordinary cleanup.

`make setup` initializes and demo-seeds a database, so it now requires a
deliberate, local-only opt-in before any setup steps start. Export a valid
**local development** `DATABASE_URL` through your usual secure shell
environment first. Then invoke:

```bash
DB_INIT_CONFIRM=yes ALLOW_DEMO_SEED=yes make setup
```

`make db-reset` is destructive: it deletes the local Compose volumes,
recreates the database and seeds demo rows. It requires a separate exact
confirmation and the same local URL:

```bash
DB_INIT_CONFIRM=yes ALLOW_DEMO_SEED=yes CONFIRM_DB_RESET=ERASE_LOCAL_VOLUMES make db-reset
```

Both commands reject production, remote database/Redis/Typesense targets and
remote Docker endpoints. Do not use them on shared or valuable data. For
forward-only migrations, use the existing guarded `pnpm db:deploy` path
instead. The Makefile guard does not replace a database backup or a Docker
context/volume review.

## Workspace packages

Defined in `pnpm-workspace.yaml`:

| Package | Path | Role |
| --- | --- | --- |
| `faltu` | `.` | Root scripts, gate, docs checks |
| `@faltu/monolith` | `apps/backend/monolith` | HTTP API `:3000` |
| `@faltu/ws-gateway` | `apps/backend/ws-gateway` | WebSocket + `GET /health` `:3001` |
| `@faltu/api-client` | `packages/api-client` | Stage 1 fetch client for all apps |
| `@faltu/buyer-app` / `@faltu/delivery-app` | `apps/buyer-app`, `apps/delivery-app` | Client domain shells — `createApp()` + Stage 1 API (only 2 remaining) |
| `@faltu/*-web` | `apps/*-web` (9) | Vite role UIs; exact ports are listed below |
| `@faltu/*-mobile` | `apps/*-mobile` (9) | Expo; **buyer-mobile is a real app**, others shells |
| `@faltu/db` | `packages/db` | Prisma schema + client — [modules/db.md](./modules/db.md) |
| `@faltu/types` | `packages/types` | Shared types — [modules/types.md](./modules/types.md) |
| `@faltu/utils` | `packages/utils` | Subpath exports — [modules/utils.md](./modules/utils.md) |
| `@faltu/api-client` | `packages/api-client` | Fetch client |
| `@faltu/analytics` | `packages/analytics` | Client analytics SDK (batched, offline-tolerant) + ingest validation — [ANALYTICS_INSTRUMENTATION.md](./ANALYTICS_INSTRUMENTATION.md) |
| `@faltu/ai-gateway` | `packages/ai-gateway` | Cross-cutting seam (prototype-grade); `session-manager`, `feature-flags` + `mcp-gateway` never shipped/removed (zero consumers) |
| `@faltu/modules/*` (24 directories) | `packages/modules/*` | 22 package namespaces are imported by the monolith composition root; two directories are `rider-onboarding` (unwired lifecycle scaffold) and `web-tokens` (frontend tokens). See [modules/README.md](./modules/README.md). |

**Client workspaces:** 20 direct `apps/*` package manifests are present: 9 `*-web`, 9 `*-mobile`, and the `buyer-app` / `delivery-app` TypeScript domain shells. Workspace presence does not certify screen completeness, build success, role acceptance or release readiness.

**Vite web ports (verified from each workspace's `vite.config.ts`):**

| Workspace | Port |
| --- | ---: |
| Buyer | 5173 |
| Admin | 5174 |
| Dark Store | 5175 |
| Support | 5176 |
| Picker | 5177 |
| Rider | 5178 |
| Manager | 5180 |
| Supplier | 5181 |
| Restaurant Partner | 5182 |

Port 5179 is unused by the current web workspace Vite configurations.

---

**Current inventory note (2026-11-13):** The source tree has 24 `packages/modules/*` package directories; 22 are imported by `apps/backend/monolith/src/server.ts`. Import does not imply an HTTP mount. The exact list and dispositions are maintained in [modules/README.md](./modules/README.md).

## Package exports

Library packages export **built** artifacts under `dist/`:

| Pattern | Example |
| --- | --- |
| Root export | `@faltu/db`, `@faltu/modules/order` → `dist/index.js` |
| Subpath export | `@faltu/utils/auth` → `dist/auth.js` |
| Legacy shim | Some packages also have root `index.js` re-exporting `./dist` for tooling edge cases |

Rules of thumb:

- Consumers import workspace names only (`workspace:*` protocol).
- `pnpm eco dev` / `make setup` build `./packages/**` before servers.
- Production Docker images build then `node dist/server.js`.
- Typecheck uses root `tsconfig.json` `paths` into `src/` for editor speed; **runtime** uses `dist/`.

---

## Commands

| Command | Purpose |
| --- | --- |
| `make setup` | First-time: install, docker, schema, seed, build packages |
| `make dev` / `pnpm eco dev` | Build packages + monolith + WS gateway |
| `pnpm verify` | Exact chain is defined in the root `package.json`: package builds, typecheck, unit coverage, buyer-mobile TSX tests, app coverage, lint, workspace build and repository integrity checks. Inspect the script on the target branch before relying on this summary. |
| `pnpm check:workspace` | Package naming, private/module, exports→dist, no cross-module deps |
| `pnpm check:monorepo` | workspace + API contract + env docs + hook order + docs + migration-chain checks |
| `pnpm check:api-contract` | OpenAPI ↔ routes ↔ matrix ↔ API.md |
| `pnpm check:env-docs` | Stage 1 `getEnv()` keys ↔ `.env.example` ↔ ENV.md |
| `pnpm check:docs` | Docs quality (Status, links, fences, contract, env, workspace) |
| `pnpm openapi:json` | Regenerate `docs/openapi.json` from YAML |
| `pnpm eco health` | Curl monolith + gateway `/health` |
| `pnpm eco status` | Workspace integrity + package list |
| `pnpm eco workspace` | Workspace conventions only |
| `pnpm db:seed` / `pnpm eco db:seed` | Demo seed (fixed UUIDs) |
| `make db-reset` | Wipe volumes, push schema, re-seed |

CI (`.github/workflows/ci.yml`) defines a `pnpm verify` gate, a separate PostgreSQL + Redis integration job, Docker builds and a required aggregate. The Expo Android matrix runs only for pull requests whose head branch starts with `chore/expo-sdk58-upgrade-`. Workflow definitions are not execution evidence: check the exact-head run, job steps and artifacts before reporting a pass. The workflow currently targets Node 24; the root engine declaration and lockfile package-manager version are defined in `package.json`.

---

## Infra (Docker Compose)

| Service | Port | Purpose |
| --- | --- | --- |
| postgres | 5434→5432 | Primary OLTP |
| redis-state | 6379 | Rate limit + WS pub/sub |
| redis-cache | 6380 | Cache tier (optional consumers) |
| monolith | 3000 | API (when compose starts apps) |
| ws-gateway | 3001 | Real-time |

---

## Dependency graph (Stage 1)

```text
@faltu/monolith
  ├── @faltu/modules/{order, payment, inventory, notification, dispatch, catalog, cart, config, …}  (20+ mounts)
  ├── @faltu/db
  └── @faltu/utils
        └── (jose, pino, zod, express types)

modules/* → @faltu/db, @faltu/types, @faltu/utils
@faltu/ws-gateway → @faltu/utils (and Redis)

@faltu/*-web / *-mobile / buyer-app / delivery-app
  └── @faltu/api-client → @faltu/types
```

**Invariant (enforced by `pnpm check:workspace`):** domain modules must **not** depend on sibling `@faltu/modules/*`.

---

## Adding a package

1. Create under `packages/`, `packages/modules/`, or `apps/` with `package.json` (`@faltu/…`, `private: true`, `type: module`, `exports` → `dist` for libraries).
2. Ensure path is covered by the current `pnpm-workspace.yaml` globs: `apps/*`, `apps/backend/*` and `packages/**/*`.
3. Client apps must depend on `@faltu/api-client`. Domain modules must not depend on sibling modules.
4. `pnpm install` + `pnpm --filter <name> build` + `pnpm check:workspace`.
5. Wire into monolith only when the HTTP surface is ready.
6. If HTTP surface changes: OpenAPI, API.md, matrix, `pnpm check:api-contract`.
7. Document in this file + [IMPLEMENTATION_STATUS.md](./IMPLEMENTATION_STATUS.md).

---

## Toolchain

| Tool | Version / notes |
| --- | --- |
| Node | ≥ 24 (CI uses 24) |
| pnpm | 10.33.0 (Corepack / `packageManager` field) |
| TypeScript | Project dual: root tooling TS 6 API + package builds TS 7 |
| Test | Vitest (`pnpm test`, `pnpm test:integration`) |
| Lint | ESLint flat config + Prettier via lint-staged |
| Pre-push | Husky → `pnpm verify` |

Do not introduce `npm` / `yarn` lockfiles.
