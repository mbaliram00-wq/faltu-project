# AGENTS.md — AI Implementer Entry Point

Faltu: hyperlocal 10-minute delivery (q-commerce) platform. pnpm monorepo, TypeScript, Express modular monolith + Prisma/PostgreSQL + Redis.

## Truth hierarchy (when docs disagree, top wins)

1. **Code**
2. [`docs/IMPLEMENTATION_STATUS.md`](docs/IMPLEMENTATION_STATUS.md) — live (✅) vs prototype (🧪) vs absent (❌)
3. [`docs/API.md`](docs/API.md) + [`docs/openapi.yml`](docs/openapi.yml) — HTTP contract
4. [`docs/BACKEND_CANONICAL.md`](docs/BACKEND_CANONICAL.md) — backend layout
5. Everything else (ARCHITECTURE.md, ROADMAP.md, apps/* specs are partly aspirational)

Glossary/ubiquitous language: [`docs/CONTEXT.md`](docs/CONTEXT.md). Docs index: [`docs/README.md`](docs/README.md).
Visual map (truth hierarchy + implement/verify loop): [`docs/assets/ai-agent-onboarding.html`](docs/assets/ai-agent-onboarding.html).

## Commands

```bash
make setup            # first time: install, docker up, schema, seed, build packages
make dev              # monolith :3000 + ws-gateway :3001
pnpm verify           # FULL gate — run before commit: typecheck, test (+coverage floor), lint, build, workspace, api-contract, docs
pnpm check:monorepo   # fast subset: workspace + api-contract + env-docs + docs
pnpm test             # unit (vitest); pnpm test:integration for PG/Redis-backed
pnpm demo:e2e         # lifecycle smoke (needs RATE_LIMIT_MAX=100000 on monolith)
```

After a failed verify/fix: log the lesson in docs/audit/lessons-ledger.md (promotion path: rule → AGENTS.md hard rule → verify check).

`pnpm test:integration` runs against a **dedicated, disposable test database** — set
`TEST_DATABASE_URL` (see `.env.example`); the name must contain `test` and must differ from
`DATABASE_URL`. The guard (`scripts/test-db-guard.ts`) fails closed on a missing config, a
production `NODE_ENV`, or a URL that resolves to the working dev database. The suite creates
that database, pushes the schema into it (empty ⇒ nothing can be lost), seeds it, runs against
it on its own port and drops it on teardown. It never touches the dev database.

`pnpm typecheck` (root `tsc --noEmit`) **excludes `apps/*`** — app code is typechecked only by
`pnpm build` (`tsc -b` per app), which runs *after* `lint` in the verify chain. Touching app code?
Run `pnpm build` too, or a lint failure will hide the app's type errors.

## Hard rules (enforced by `pnpm verify` — violations fail CI)

- **Money:** integer paisa only (₹1 = 100 paisa). Never floats, never `cents`. ADR-005.
- **Order states:** `SCREAMING_SNAKE`; transitions only per `packages/modules/order/src/state-machine.ts` (mirrored in docs/CONTEXT.md §1). ADR-002/010.
- **Module boundaries:** domain modules (`packages/modules/*`) must NOT import sibling modules. Cross-module effects wired in monolith composition root (`apps/backend/monolith/src/server.ts`). ADR-013.
- **Package conventions:** `@faltu/*` name, `private: true`, `type: module`, library exports → `dist/`; consumers use `workspace:*`.
- **HTTP surface change** ⇒ update openapi.yml + API.md + API_CONTRACT_MATRIX.md, then `pnpm check:api-contract`. Prototype mounts stay out of contract by policy.
- **Env var change** ⇒ update `.env.example` + `docs/ENV.md`, then `pnpm check:env-docs`.
- **Docs:** every top-level `docs/*.md`, `docs/apps/*.md`, `docs/standards/*.md` needs `**Status:**` (Implemented | Partial | Planned | Historical) in first 40 lines. Checked by `pnpm check:docs`.
- **New module** ⇒ steps in [`docs/modules/README.md`](docs/modules/README.md#adding-a-domain-module-this-repo) (includes writing `docs/modules/<name>.md` + listing in indexes).
- Errors: `AppError` envelope (docs/ERROR_HANDLING.md). Logging: Pino structured, no `console.log` (ADR-007).

## Live vs prototype

- Stage 1 spine (✅): order, payment, inventory, notification, dispatch, catalog, cart, config, returns, compliance, payout-settlement → mounted under `/orders` `/payments` etc.
- The old `ENABLE_PROTOTYPES` runtime gate is gone; this does **not** mean every non-spine route or package was deleted. Supplier, ads, dark-store, map-match, moderation, webhooks and other capabilities are present in the current composition root. Use [docs/modules/README.md](docs/modules/README.md) for the package inventory and `server.ts` for route truth. `docs/PROTOTYPES.md` is policy, not a current package roster.
- Not built (❌): production HTTPS, real PSP payouts, push (FCM/APNs live as best-effort seams), multi-region, Temporal, ScyllaDB.

## Repo map (actual, 2026-08)

```text
apps/backend/monolith/    # Express HTTP edge :3000 — all mounts in src/server.ts
apps/backend/ws-gateway/  # WebSocket fan-out :3001
apps/*-web/               # 9 Vite role UIs; verify each app's current maturity before changing
apps/*-mobile/            # Expo role apps: buyer, restaurant, delivery, picker, dark-store, admin, support, manager, supplier; maturity varies
apps/buyer-app, delivery-app/  # TS domain shells (only 2 remain)
packages/modules/         # 23 domain packages (spine + in-process seams)
packages/{db,types,utils,api-client,analytics,ai-gateway}
docs/                     # engineering knowledge base (~100 docs)
```

## Key conventions for edits

- Monolith mounts: `apps/backend/monolith/src/server.ts`.
- Prisma = source of durable truth: `packages/db/prisma/schema.prisma`; migrate per docs/DATA_MIGRATION.md.
- Redis keyspace prefixes: `faltu:cart:*`, `faltu:geo:*`, `faltu:fraud:*`.
- Feature flags: Postgres `FeatureFlag` SoT + Redis overlay (`packages/modules/config`).
- Tests: vitest colocated `*.test.ts`; catalog in docs/TEST_CATALOG.md.
- Commits: conventional commits (`feat(scope): …`); pre-push hook runs `pnpm verify`.

## OpenCode specialist team

Project-native OpenCode V2 agent profiles live in `.opencode/agents/`. Use `faltu-lead` as the primary coordinator. The team is intentionally split into core delivery roles and an on-demand specialist bench; do not invoke everyone for every task.

### Core delivery roles

- **`faltu-lead`** (primary): task framing, limited delegation, integration, independent evidence check and final report.
- **`product-architect`** (read-only): user outcomes, domain boundaries, architecture, ADRs and sequencing.
- **`backend-data-engineer`**: general backend/domain/API/data implementation; payment, payout, webhook, auth and Prisma paths require approval.
- **`mobile-ux-engineer`**: exactly one assigned Expo/role-web app or shared mobile package.
- **`qa-reliability`**: independent acceptance/regression verification; test edits prompt for approval.
- **`security-reviewer`** (read-only): authentication, authorization, tenant isolation, privacy, payment and supply-chain review.
- **`devops-observability`** (read-only by default): CI/CD, infrastructure, telemetry, rollback and cost.
- **`rea-researcher`** (read-only): authorized observable product research; facts, inferences and unknowns kept separate.

### On-demand specialist bench

- **`payments-ledger-engineer`**: PSP/UPI/COD, webhooks, refunds, payout settlement and reconciliation. Every financial code edit requires approval.
- **`commerce-fulfillment-engineer`**: catalog, stock reservation, dark-store picking, supplier receiving, dispatch, ETA and returns.
- **`localization-accessibility-reviewer`** (read-only): Hindi/Bhojpuri/Maithili readiness, accessibility and low-end Android experience.
- **`analytics-experimentation-engineer`**: privacy-safe event contracts, product/operational metrics and experiments.
- **`data-migration-reviewer`** (read-only): Prisma/PostgreSQL migration, backfill, lock, compatibility and rollback review.

Privacy/legal stays with Security & Privacy (legal conclusions require qualified human review); cloud cost stays with DevOps; code quality stays with QA. Do not create more roles unless recurring work demonstrates a distinct scope and permission boundary.

### Delegation and tool rules

1. Every task brief must include goal, exact allowed paths, non-goals, acceptance criteria, constraints, edge cases, tests and expected handoff.
2. Use the smallest useful group: one implementer plus QA by default. Add specialists only when their trigger matches the task.
3. Default to no more than two concurrent subagents. Parallelize only independent work; serialize Prisma/schema, package/lockfile, API contract, state-machine and shared-component edits.
4. OpenCode child sessions are not automatically separate Git worktrees. Assume a shared working directory; do not run concurrent writers unless separate worktrees are explicitly created and verified.
5. Subagents deny recursive delegation. The lead verifies every child result and diff; output summaries are not proof.
6. Confirm MCP connectivity in the active session. Use codebase-memory/code-review-graph for navigation, REA for authorized research, Maestro for configured mobile E2E, Chrome DevTools for authorized browser debugging, claude-mem for stale context subject to source verification, and opencode_console for session diagnostics.
7. Read-only roles remain read-only. All production data/secrets are out of bounds. Human approval is required for auth/permissions, payments, migrations, secrets, infrastructure, push, merge, release and deployment.
8. Report agents actually invoked, paths changed, commands/exit codes, CI evidence, risks and not-verified items.

See [`docs/standards/OPENCODE_AGENT_TEAM.md`](docs/standards/OPENCODE_AGENT_TEAM.md) and [`.opencode/agents/README.md`](.opencode/agents/README.md).
