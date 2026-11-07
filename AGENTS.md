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

Project-native OpenCode V2 agent profiles live in `.opencode/agents/`. Use `faltu-lead` as the primary coordinator. The team mirrors Faltu's domain boundaries and is informed by publicly documented Swiggy marketplace patterns; it does **not** copy Swiggy's private architecture or microservice topology.

### Core engineering roles

- **`faltu-lead`** (primary): scope, domain routing, delegation contracts, integration, conflict resolution and evidence-based final report.
- **`product-architect`** (read-only principal architect): reconstructs current system from code/wiring, models end-to-end product and role-app flows, defines domain/data/API boundaries, evaluates quality attributes and unit economics, compares design alternatives, and produces ADR-ready rollout/rollback plans. Adapts public Swiggy patterns without copying its microservice topology.
- **`backend-data-engineer`** (Backend & Data): scoped shared APIs/platform modules, Prisma data access, integrations and general modules. Must enforce transaction/idempotency/concurrency, event/retry safety, auth/tenant boundaries, API/migration discipline and measured performance. `order`, `payment`, `catalog/serviceability`, `dispatch`, inventory/fulfilment and settlement remain with their specialists; composition-root/auth/schema changes require approval.
- **`mobile-ux-engineer`** (Product UI/UX Designer + implementation): researches and designs the user task, audits the actual screen, defines interaction/visual hierarchy and resilient states, then implements one assigned mobile/role-web surface. Shared tokens/components require approval.
- **`qa-reliability`**: independent regression, marketplace lifecycle, resilience and release verification; test edits require approval.
- **`security-reviewer`** (read-only): authentication, authorization, tenant isolation, privacy, payment security and supply chain.
- **`devops-observability`** (read-only by default): CI/CD, dependency resilience, latency budgets, telemetry, rollback and cost.

### Domain specialists — on demand

- **`serviceability-marketplace-engineer`**: pre-order search/discovery, store/product eligibility, geo/travel promise, demand/supply-aware serviceability and checkout revalidation.
- **`dispatch-routing-engineer`**: rider availability/location, H3 candidate pool, assignment/offers, map matching, stage ETA and stuck/offline delivery recovery.
- **`order-lifecycle-engineer`**: canonical order state machine, OrderEvent/timeline, idempotency, acceptance SLA, cancellation/return coordination and lifecycle recovery.
- **`commerce-fulfillment-engineer`**: stock reservation/consume/release, picker/substitution, packing, dark-store, supplier receiving and physical returns/restock.
- **`payments-ledger-engineer`**: UPI/COD/PSP intents, webhook trust, refunds, payouts, ledger and reconciliation. Financial edits require approval.
- **`localization-accessibility-reviewer`** (read-only): Hindi/Bhojpuri/Maithili readiness, accessible interaction and low-end Android UX.
- **`analytics-experimentation-engineer`**: event contracts, product/ops metrics, locality ETA/serviceability scorecards and marketplace-safe experiments.
- **`data-migration-reviewer`** (read-only): Prisma/PostgreSQL migrations, backfills, locks, compatibility and rollback.
- **`rea-researcher`** (read-only): authorized observable research and dated public architecture evidence; facts, inferences and unknowns separate.

### Domain ownership

- Pre-order catalog/search/serviceability → Serviceability & Marketplace.
- Post-order rider assignment/routing/location → Dispatch & Routing.
- Canonical order status/timeline/idempotency → Order Lifecycle.
- Stock/picking/packing/supplier/physical returns → Commerce Fulfilment.
- Payment/refund/settlement/ledger truth → Payments & Ledger.
- Product UI/UX design and one-surface mobile/role-web implementation → Mobile UX; independent verification → QA. Shared design-system/token changes are approval-gated.

Cross-domain integration belongs in `apps/backend/monolith/src/server.ts`. Domain modules must not import sibling modules. Preserve the modular monolith; do not add services, queues or infrastructure just because Swiggy has them.

### Delegation and tool rules

1. Every task brief must include goal, exact allowed paths, non-goals, acceptance criteria, constraints, edge cases, test commands and expected handoff.
2. Use the smallest useful group: one implementation owner plus QA by default; add specialist reviewers only when their trigger matches.
3. Default to no more than two concurrent subagents. Parallelize only independent work; serialize Prisma/schema, package/lockfile, API contract, state-machine and composition-root edits.
4. OpenCode child sessions are not automatically separate Git worktrees. Assume a shared working directory; do not run concurrent writers unless separate worktrees are explicitly created and verified.
5. Subagents deny recursive delegation. The lead verifies every child diff and result; output summaries are not proof.
6. Confirm MCP connectivity in the active session. Use codebase-memory/code-review-graph for navigation, REA for authorized research, Maestro for configured mobile E2E, Chrome DevTools for authorized browser debugging, claude-mem for stale context subject to source verification, and opencode_console for session diagnostics.
7. Read-only roles remain read-only. Production data/secrets are out of bounds. Human approval is required for auth/permissions, payments, migrations, secrets, infrastructure, pushes, merge, release and deployment.
8. Report agents actually invoked, paths changed, exact commands/exit codes, CI evidence, risks and not-verified items.

See [`docs/standards/OPENCODE_AGENT_TEAM.md`](docs/standards/OPENCODE_AGENT_TEAM.md), [`docs/standards/SWIGGY_ARCHITECTURE_PATTERNS.md`](docs/standards/SWIGGY_ARCHITECTURE_PATTERNS.md) and [`.opencode/agents/README.md`](.opencode/agents/README.md).
