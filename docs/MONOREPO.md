# Monorepo Layout (Stage 1)

**Last Updated:** 2026-11-23
**Status:** Partial — source inventory: 7 Vite web UIs + 5 Expo mobile apps; buyer and delivery domain packages remain shared client libraries. Build, CI and device acceptance are not established by this inventory.

> Canonical workspace map. Live HTTP: [API.md](./API.md). Backend mounts: [BACKEND_CANONICAL.md](./BACKEND_CANONICAL.md).
> Naming: [NAMING.md](./NAMING.md) · Reading list: [STAGE1_READING_LIST.md](./STAGE1_READING_LIST.md)

---

## Workspace packages

Defined in `pnpm-workspace.yaml`:

| Package | Path | Role |
| --- | --- | --- |
| `faltu` | `.` | Root scripts, gate, docs checks |
| `@faltu/monolith` | `apps/backend/monolith` | HTTP API `:3000` |
| `@faltu/ws-gateway` | `apps/backend/ws-gateway` | WebSocket + `GET /health` `:3001` |
| `@faltu/api-client` | `packages/api-client` | Stage 1 fetch client for all apps |
| `@faltu/buyer-app` / `@faltu/delivery-app` | `apps/buyer-app`, `apps/delivery-app` | Client domain shells — `createApp()` + Stage 1 API (only 2 remaining) |
| `@faltu/*-web` | `apps/*-web` (7) | Buyer, admin, dark-store, manager, restaurant-partner, supplier-receiving and support web UIs |
| `@faltu/*-mobile` | `apps/*-mobile` (5) | Buyer, delivery/rider, restaurant-partner, dark-store and picker apps |
| `@faltu/db` | `packages/db` | Prisma schema + client — [modules/db.md](./modules/db.md) |
| `@faltu/types` | `packages/types` | Shared types — [modules/types.md](./modules/types.md) |
| `@faltu/utils` | `packages/utils` | Subpath exports — [modules/utils.md](./modules/utils.md) |
| `@faltu/analytics` | `packages/analytics` | Client analytics SDK (batched, offline-tolerant) + ingest validation — [ANALYTICS_INSTRUMENTATION.md](./ANALYTICS_INSTRUMENTATION.md) |
| `@faltu/ai-gateway` | `packages/ai-gateway` | Cross-cutting seam (prototype-grade); `session-manager`, `feature-flags` + `mcp-gateway` never shipped/removed (zero consumers) |
| `@faltu/modules/*` (24 directories) | `packages/modules/*` | 22 package namespaces are imported by the monolith composition root; two directories are `rider-onboarding` (unwired lifecycle scaffold) and `web-tokens` (frontend tokens). See [modules/README.md](./modules/README.md). |

**Client workspaces:** 14 direct `apps/*` package manifests remain: 7 `*-web`, 5 `*-mobile`, and the `buyer-app` / `delivery-app` TypeScript domain libraries. Six standalone clients were removed by merged [PR #295](https://github.com/mbaliram00-wq/faltu-project/pull/295); launch-critical workflows still require independent parity verification in retained clients. Supplier-web remains for replenishment receiving. Workspace presence does not certify screen completeness, build success, role acceptance or release readiness.

**Vite web ports (verified from each workspace's `vite.config.ts`):**

| Workspace | Port |
| --- | ---: |
| Buyer | 5173 |
| Admin | 5174 |
| Dark Store | 5175 |
| Support | 5176 |
| Manager | 5180 |
| Restaurant Partner | 5182 |
| Supplier Receiving | 5181 |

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
- TypeScript and the development watcher can resolve source through the root `tsconfig.json` paths. To check the compiled backend locally, use the commands below.
- Packaged backend images run `node dist/server.js` with an export map in the production package. Local builds use the same compiled module entry points through a workspace-only preload.

### Run the compiled backend locally

Use the pinned Node and pnpm versions, an installed workspace and [configured local services](RUNBOOK.md). Build the dependencies and both apps after source changes.

```bash
pnpm build:packages
pnpm --filter @faltu/monolith build
pnpm --filter @faltu/ws-gateway build
```

Run these commands in separate terminals from the repository root.

```bash
pnpm --filter @faltu/monolith start:local
pnpm --filter @faltu/ws-gateway start:local
```

The local preload handles nested `@faltu/modules/<name>` directory imports from the two compiled apps. A missing build still fails. Use `pnpm eco dev` for source watching.

---

## Commands

| Command | Purpose |
| --- | --- |
| `make setup` | First-time: install, docker, schema, seed, build packages |
| `make dev` / `pnpm eco dev` | Build packages + monolith + WS gateway |
| `pnpm verify` | build packages → typecheck → unit coverage → buyer-mobile TSX tests → app coverage → lint → build → workspace/API/hook/migration/docs checks (see root `package.json`) |
| `pnpm check:workspace` | Package naming, private/module, exports→dist, no cross-module deps |
| `pnpm check:monorepo` | workspace + API contract + env docs + hook order + docs + migration-chain checks |
| `pnpm check:api-contract` | OpenAPI ↔ routes ↔ matrix ↔ API.md |
| `pnpm check:env-docs` | Stage 1 `getEnv()` keys ↔ `.env.example` ↔ ENV.md |
| `pnpm check:docs` | Docs quality (Status, links, fences, contract, env, workspace) |
| `pnpm openapi:json` | Regenerate `docs/openapi.json` from YAML |
| `pnpm eco health` | Check monolith + gateway `/health` |
| `pnpm eco status` | Workspace integrity + package list |
| `pnpm eco workspace` | Workspace conventions only |
| `pnpm db:seed` / `pnpm eco db:seed` | Demo seed (fixed UUIDs) |
| `make db-reset` | Destructive: wipe local Docker volumes, reinitialize and re-seed (never run against shared data) |

CI (`.github/workflows/ci.yml`) defines a full `pnpm verify` gate, a PostgreSQL + Redis integration job, Docker builds and a required aggregate; the Expo Android matrix is conditional on SDK58 upgrade PRs. Workflow definitions are not execution evidence. Current runner allocation and exact-head results must be checked separately.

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
