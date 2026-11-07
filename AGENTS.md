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

Project-native OpenCode agents live in `.opencode/agents/` and are loaded as primary/subagents by OpenCode.

- **faltu-lead** (primary): scopes tasks, delegates bounded work, integrates diffs and owns the final evidence report.
- **product-architect** (read-only): product outcomes, architecture, domain boundaries, ADRs and sequencing.
- **backend-data-engineer**: assigned backend/domain/API/data implementation.
- **mobile-ux-engineer**: exactly one assigned mobile or role-web app/package.
- **qa-reliability**: independent acceptance and regression verification; asks before changing tests.
- **security-reviewer** (read-only): security/privacy threat analysis with evidence.
- **devops-observability** (read-only by default): CI/CD, infrastructure, reliability, telemetry and cost.
- **rea-researcher** (read-only): authorized observable commerce research; facts/inferences/unknowns separated.

### Delegation rules
1. Use `faltu-lead` as the coordinator. It may invoke only the named specialists; specialists cannot recursively spawn agents.
2. Every task brief must include goal, allowed paths, non-goals, acceptance criteria, constraints, edge cases, test commands and expected handoff.
3. Use the smallest useful team: normally one implementer plus QA; add Security, Architecture, DevOps or REA only where risk/scope requires them.
4. Parallelize only independent tasks. Serialize edits to Prisma schema/migrations, lockfiles/manifests, API contracts, state machines and shared components.
5. Inspect each subagent diff and verify results. Child summaries are not proof.
6. Confirm MCP availability in the current session. Use codebase-memory and code-review-graph for navigation, REA for authorized research, Maestro for configured mobile E2E, Chrome DevTools for authorized browser debugging, claude-mem for context subject to source verification, and opencode_console for session diagnostics.
7. Security/architecture remain read-only; QA independently verifies and does not self-certify implementation.
8. Require explicit owner approval for auth, permissions, payments, migrations, secrets, infrastructure, git push, merge, release and deployment. Never access production secrets or production databases.
9. Report roles actually invoked, changed paths, exact commands/results, evidence, risks and not-verified items.

See [docs/standards/OPENCODE_AGENT_TEAM.md](docs/standards/OPENCODE_AGENT_TEAM.md) for role contracts and handoff standards.
