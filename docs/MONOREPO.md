# Monorepo Layout (Stage 1)

**Last Updated:** 2026-07-25
**Status: Partial** — backend live; client apps are TS shells (no Expo/Vite host)

> Canonical workspace map. Live HTTP: [API.md](./API.md). Backend mounts: [BACKEND_CANONICAL.md](./BACKEND_CANONICAL.md).
> Naming: [NAMING.md](./NAMING.md) · Reading list: [STAGE1_READING_LIST.md](./STAGE1_READING_LIST.md)

---

## Workspace packages

Defined in `pnpm-workspace.yaml`:

| Package | Path | Role |
| --- | --- | --- |
| `werone` | `.` | Root scripts, gate, docs checks |
| `@faltu/monolith` | `apps/backend/monolith` | HTTP API `:3000` |
| `@faltu/ws-gateway` | `apps/backend/ws-gateway` | WebSocket + `GET /health` `:3001` |
| `@faltu/api-client` | `packages/api-client` | Stage 1 fetch client for all apps |
| `@faltu/*-app` / `@faltu/ad-platform` | `apps/*-app`, `apps/ad-platform` | Client shells — `createApp()` + Stage 1 API |
| `@faltu/db` | `packages/db` | Prisma schema + client — [modules/db.md](./modules/db.md) |
| `@faltu/types` | `packages/types` | Shared types — [modules/types.md](./modules/types.md) |
| `@faltu/utils` | `packages/utils` | Subpath exports — [modules/utils.md](./modules/utils.md) |
| `@faltu/modules/order` | `packages/modules/order` | Orders domain — [modules/order.md](./modules/order.md) |
| `@faltu/modules/payment` | `packages/modules/payment` | Payments domain — [modules/payment.md](./modules/payment.md) |
| `@faltu/modules/inventory` | `packages/modules/inventory` | Inventory domain — [modules/inventory.md](./modules/inventory.md) |

**Client shells (Partial):** domain config + API capabilities; **not** Expo/React Native or Vite UI hosts yet.

---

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
| `pnpm verify` / `pnpm gate` / `make gate` | typecheck → test → lint → build → **workspace** → api-contract → docs |
| `pnpm polish` | Same as `verify` (alias for “make it green”) |
| `pnpm check:workspace` | Package naming, private/module, exports→dist, no cross-module deps |
| `pnpm check:monorepo` / `pnpm eco monorepo` | workspace + api-contract + env-docs + docs |
| `pnpm check:api-contract` | OpenAPI ↔ routes ↔ matrix ↔ API.md |
| `pnpm check:env-docs` | Stage 1 `getEnv()` keys ↔ `.env.example` ↔ ENV.md |
| `pnpm check:docs` | Docs quality (Status, links, fences, contract, env, workspace) |
| `pnpm openapi:json` | Regenerate `docs/openapi.json` from YAML |
| `pnpm eco health` | Curl monolith + gateway `/health` |
| `pnpm eco status` | Workspace integrity + package list |
| `pnpm eco workspace` | Workspace conventions only |
| `pnpm db:seed` / `pnpm eco db:seed` | Demo seed (fixed UUIDs) |
| `make db-reset` | Wipe volumes, push schema, re-seed |

CI (`.github/workflows/ci.yml`) runs typecheck, lint, test, build, **api-contract**, and **docs** on every PR; integration job uses Postgres + Redis.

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
  ├── @faltu/modules/order
  ├── @faltu/modules/payment
  ├── @faltu/modules/inventory
  ├── @faltu/db
  └── @faltu/utils
        └── (jose, pino, zod, express types)

modules/* → @faltu/db, @faltu/types, @faltu/utils
@faltu/ws-gateway → @faltu/utils (and Redis)

@faltu/*-app / @faltu/ad-platform
  └── @faltu/api-client → @faltu/types
```

**Invariant (enforced by `pnpm check:workspace`):** domain modules must **not** depend on sibling `@faltu/modules/*`.

---

## Adding a package

1. Create under `packages/`, `packages/modules/`, or `apps/*-app` with `package.json` (`@faltu/…`, `private: true`, `type: module`, `exports` → `dist` for libraries).
2. Ensure path is covered by `pnpm-workspace.yaml` globs (`apps/backend/*`, `apps/*-app`, `apps/ad-platform`, `packages/*`, `packages/modules/*`).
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
