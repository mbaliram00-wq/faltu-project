# Repository Overview

## 1. Repository structure

Top-level layout observed on 2026-11-21:

- `apps/`: 20 application workspaces plus `tsconfig.base.json`.
- `apps/backend/`: `monolith` and `ws-gateway`.
- `packages/`: shared packages and 24 module packages under `packages/modules`.
- `docs/`: extensive architecture, API, module, standards, and audit documentation.
- `scripts/`: database, seed, smoke, reindex, and test-guard scripts.
- `.github/workflows/`: CI, mobile CI, security, and E2E workflows.
- `.worktrees/`: 17+ Git worktree copies inside the working tree.

Root configuration:

- `package.json`: private root package, pnpm 10.33.0, Node `>=24.3.0`.
- `pnpm-workspace.yaml`: `apps/*`, `apps/backend/*`, `packages/**/*`.
- `tsconfig.json`: strict TypeScript base config; excludes `apps/*` and `apps/backend/*`.
- `vitest.config.ts`: root test config; includes `**/*.test.ts` and `docs/scripts/**/*.test.mjs`.
- `eslint.config.js`: flat ESLint config with broad ignores.
- `.env`, `.env.example`, `.env.production.example`.

## 2. Monorepo and workspace architecture

The repository is a pnpm workspace monolith. Shared packages are consumed through `workspace:*`. Backend domain logic is packaged under `packages/modules/*`; `apps/backend/monolith` is the composition root that imports 22 module namespaces and mounts 19 routers. `apps/backend/ws-gateway` is a separate WebSocket process.

Module boundary evidence: no module package was found importing another module package directly (`grep` for `@faltu/modules/*` inside `packages/modules` returned no cross-module imports). Applications import modules directly in 20+ places, mostly through the backend or API client.

## 3. Package manager and lockfiles

- Package manager: pnpm 10.33.0 (`packageManager` field).
- Lockfile: `pnpm-lock.yaml` present (477,773 bytes).
- No `package-lock.json` is committed (`.gitignore` ignores it).
- `pnpm.onlyBuiltDependencies` includes Prisma and Ponytail.
- Overrides pin React versions for mobile apps.

## 4. Applications and shared packages

Application inventory: 9 web consoles, 9 mobile apps, and 2 TypeScript domain shells (`buyer-app`, `delivery-app`).

Web apps: `admin-web`, `buyer-web`, `dark-store-web`, `manager-web`, `picker-web`, `restaurant-web`, `rider-web`, `supplier-web`, `support-web`.

Mobile apps: `admin-mobile`, `buyer-mobile`, `dark-store-mobile`, `delivery-mobile`, `manager-mobile`, `picker-mobile`, `restaurant-mobile`, `supplier-mobile`, `support-mobile`.

Shared packages:

- `packages/types`, `packages/db`, `packages/utils`, `packages/api-client`, `packages/analytics`, `packages/ai-gateway`.
- 24 packages under `packages/modules`, including `web-tokens`.

## 5. Backend services and APIs

- Primary backend: `apps/backend/monolith` (Express, TypeScript).
- WebSocket gateway: `apps/backend/ws-gateway` (ws, Redis pub/sub).
- API surface: 217 OpenAPI paths and 263 operations.
- Route mounts include `/orders`, `/payments`, `/inventory`, `/catalog`, `/cart`, `/config`, `/dispatch`, `/darkstore`, `/supplier`, `/returns`, `/support`, `/notifications`, `/compliance`, `/payouts`, `/ads`, `/map-match`, `/images`, `/webhooks`, `/moderation`, `/favorites`.
- `eta`, `event-bus`, and `risk-engine` are used as libraries without standalone routers.
- `rider-onboarding` and `web-tokens` are not imported by the monolith.

## 6. Database architecture

- Database package: `@faltu/db`.
- ORM: Prisma 7.10.1 with PostgreSQL adapter.
- Schema: `packages/db/prisma/schema.prisma`, 1,315 lines, 49 models, 89 `@@index` declarations, 12 `@@unique` declarations, 2 enums.
- Migrations: 31 migration directories.
- Redis is used for cart, idempotency, rate limiting, dispatch geo, notifications, and ephemeral coordination.
- `pnpm check:migration-chains` passed with 0 problems across 11 migration directories.

## 7. Technology stack and dependency versions

Observed major stack:

- Node.js target: `>=24.3.0`; local runtime observed v26.7.0.
- pnpm 10.33.0.
- TypeScript: root uses `@typescript/typescript6@^6.0.2`; some packages use `typescript@^7.0.2`.
- Express 4.x.
- Prisma 7.10.1.
- React 19.3.x for web apps; React Native/Expo for mobile apps.
- Vite 6.x for web apps.
- Vitest 4.1.10.
- ESLint 10.15.0.
- ioredis 6.0.0.
- h3-js, sharp, helmet, cors, compression, express-rate-limit.

## 8. Build, test, and deployment infrastructure

Build:

- `pnpm build` runs `pnpm -r build`.
- `pnpm build:packages` builds packages plus buyer/delivery apps.
- Web apps run `tsc -b && vite build`.
- Mobile apps run `tsc -p tsconfig.json --noEmit`.
- Backend runs `tsc -b`.

Test:

- Unit: Vitest root config.
- Integration: separate config against disposable PostgreSQL/Redis.
- Buyer mobile TSX tests: `pnpm --filter @faltu/buyer-mobile test:tsx`.
- E2E/smoke scripts: `demo:e2e`, `ws:smoke`.

Deployment/CI:

- `.github/workflows/ci.yml`: Node 24, pnpm, `pnpm verify`, integration job, Docker.
- `.github/workflows/mobile-ci.yml`: mobile typecheck/tests and optional native builds.
- `.github/workflows/security.yml`: production dependency audit, dependency review, Gitleaks, Trivy container scan, SBOM, optional CodeQL.
- Dockerfiles exist for monolith and ws-gateway.

## 9. Environment and configuration management

- `.env.example` documents a large environment surface.
- `.env` is gitignored and has mode `0600`.
- `SKIP_ENV_VALIDATION=true` is set in the local `.env`.
- `AUTH_DEV_LOGIN=1` is enabled locally.
- `pnpm check:env-docs` passed.
- Secret values were not printed in this report.