# AGENTS.md — Faltu engineering entry point

Faltu is a Bihar-first commerce product for **grocery / quick commerce** and **restaurant delivery** only. It is a pnpm/TypeScript monorepo with an Express modular monolith, Prisma/PostgreSQL, Redis, WebSocket gateway, and role-specific web/mobile apps. The product's delivery-time promise is conditional on actual serviceability and capacity; never present a target such as “10-minute delivery” as a universal guarantee.

## Product scope — hard boundary

- Buyer journeys: grocery shopping and restaurant ordering/delivery.
- Operational journeys: restaurant partners/kitchen, picker/dark-store, rider/delivery, supplier, support, manager and admin where the repository implements them.
- Do not add dine-in, table booking, events, travel, rides, or unrelated services.
- Keep Food and Grocery as distinct fulfilment modes where their menu, stock, preparation, picking and availability rules differ.
- Optimize trust, correct fulfilment, reliability, security, low-end Android usability and contribution margin. Reject complexity that has no measured user or operational benefit.

## Truth hierarchy

When claims or documents disagree, use this order:

1. **Current source and runtime wiring:** package code, schemas/migrations, route mounts, composition-root injections, configuration and actual callers.
2. **Tests executed against the exact revision:** they prove only the scenarios actually run; the existence of a test file is not a passing result.
3. [`docs/IMPLEMENTATION_STATUS.md`](docs/IMPLEMENTATION_STATUS.md) for implemented / partial / prototype / absent status, reconciled against source.
4. [`docs/API.md`](docs/API.md), [`docs/openapi.yml`](docs/openapi.yml) and [`docs/API_CONTRACT_MATRIX.md`](docs/API_CONTRACT_MATRIX.md) for the published HTTP contract.
5. [`docs/BACKEND_CANONICAL.md`](docs/BACKEND_CANONICAL.md), ADRs and module documentation.
6. Roadmaps, research snapshots, app specs, mockups and target architecture documents; these can be aspirational or historical.

Before any change, inspect the current branch and diff, root and nested instructions that apply, package scripts/dependencies, mounted routes, composition root, schemas, callers and relevant tests. If using GitHub-only inspection without a local checkout, state that local commands, builds and device tests were not run. Never infer a shipped feature from a package, route, screen, flag, document or PR description alone.

Glossary: [`docs/CONTEXT.md`](docs/CONTEXT.md). Documentation index: [`docs/README.md`](docs/README.md).

## On-demand Faltu engineering skills

OpenCode project skills are under [`.opencode/skills/`](.opencode/skills/) and are loaded by task, not injected into every agent prompt. Load `faltu-engineering-delivery` for coordinated implementation or PR audits; add `faltu-commerce-integrity` for checkout, order, stock, dispatch and financial seams; `faltu-ux-acceptance` for role-app screens; `faltu-verification-evidence` for QA/CI/security/release claims; and `faltu-rea-observation` only for explicitly authorized competitor research. Select the minimum relevant set. The skill instructions do **not** override this guide or an agent's executable permissions and do not prove any MCP/device or test runtime is available.

## Architecture invariants

- Preserve the Express/TypeScript **modular monolith**. Domain packages under `packages/modules/*` must not import sibling domain packages.
- Cross-domain behavior is composed through `apps/backend/monolith/src/server.ts` and explicit injected interfaces. A feature's owner does not gain authority over another domain's persistence or state machine.
- Prisma/PostgreSQL is durable business truth. Redis is used according to existing cache, TTL, keyspace, rate-limit, overlay and ephemeral coordination contracts; do not treat cache/pub-sub as durable truth.
- Use the current database schema and migrations as evidence. Never invent columns, relations, API endpoints, environment variables, package scripts or exported functions.
- Do not add microservices, databases, brokers, queues, map vendors, SDKs or ML infrastructure merely because a competitor uses them. Require a Faltu-specific correctness/latency/cost case and owner approval.
- Public Swiggy engineering articles are dated, selected disclosures. Separate public facts, Faltu implementation facts, inferences and unknowns. Adapt useful patterns; do not claim knowledge of Swiggy private internals or copy proprietary code, assets, branding or topology.

## Commands and safe verification

```bash
make setup            # install, start local dependencies, prepare schema/seed/build
make dev              # monolith :3000 + WebSocket gateway :3001
pnpm test             # unit tests
pnpm test:integration # PostgreSQL/Redis integration against guarded disposable DB
pnpm check:monorepo   # workspace, API, env, docs, migration and agent-policy checks
pnpm check:repo-hygiene # reject tracked build outputs, root screenshots and private env files
pnpm check:agents      # agent inventory, frontmatter, permission and documentation consistency
pnpm check:agent-instructions # agent profile inventory and least-privilege policy checks
pnpm verify           # full repository gate: typecheck, tests/coverage, lint, build and checks
pnpm demo:e2e         # lifecycle smoke; confirm the current required local config first
```

Check `package.json`, package scripts and repository-supported Node/pnpm versions before running commands; do not assume a script still exists. Record command, working directory, exit code, revision and resulting evidence.

`pnpm test:integration` requires `TEST_DATABASE_URL` for a **dedicated disposable test database**. Follow `scripts/test-db-guard.ts` and `.env.example`; the test URL must contain `test`, differ from `DATABASE_URL`, and must never resolve to a production or working development database. Do not bypass the guard.

`pnpm typecheck` at the root excludes `apps/*`; app code needs the app-aware build/typecheck path (`pnpm build` per the current root scripts) as well. When changing an app, inspect its own scripts and run its actual build/typecheck plus relevant browser, Maestro, emulator or physical-device checks when configured.

After a verification failure and its fix, record a reusable lesson in [`docs/audit/lessons-ledger.md`](docs/audit/lessons-ledger.md). Promote durable prevention rules into this file and an executable check where practical.

## Hard engineering rules

- **Money:** integer paisa only (`₹1 = 100 paisa`). Never use floating-point currency or `cents`. Convert for display at the UI boundary. ADR-005.
- **Order states:** the only canonical order graph is `packages/modules/order/src/state-machine.ts`. Do not add client, worker or event-handler status enums. Keep public/UI dialects synchronized with the approved shared codec. ADR-002/010.
- **Order history:** preserve `OrderEvent` audit semantics. Do not mutate order status outside the canonical transition/repository path.
- **Module boundaries:** no sibling domain imports; cross-domain effects go through composition-root injection. ADR-013. Both package manifests and TypeScript source imports must pass `pnpm check:module-boundaries` (also invoked by `pnpm check:workspace`). Use only typed injected interfaces for cross-domain orchestration; do not bypass the check with relative paths, type-only imports, re-exports or literal dynamic imports.
- **Packages:** follow current `@faltu/*`, ESM, `private: true`, export/build and `workspace:*` conventions in neighboring packages.
- **HTTP change:** update OpenAPI, `docs/API.md` and `docs/API_CONTRACT_MATRIX.md`; run the API contract check.
- **Environment change:** update `.env.example` and `docs/ENV.md`; never put secrets in source, docs, logs or examples.
- **Destructive demo seeds:** any seed that overwrites fixed fixture rows or deletes durable tables/cache keys must fail closed by default, require an explicit invocation opt-in, reject production and remote targets, and have tests for both refusal and allowed local targets. Never treat `pnpm db:seed` as a safe production migration.
- **Documentation:** every top-level `docs/*.md`, `docs/apps/*.md` and `docs/standards/*.md` requires `**Status:**` in the first 40 lines (`Implemented | Partial | Planned | Historical`) and must pass `pnpm check:docs`.
- **New domain module:** follow [`docs/modules/README.md`](docs/modules/README.md) and add its module document and indexes.
- **Errors/logging:** use the established `AppError` envelope and Pino structured logger. Do not add `console.log` in application paths.
- **Staff session isolation:** any browser role/store/account change must invalidate pending `/me` and tenant-data reads; reconnect live subscriptions only after server-verified sign-in, and close old credentials on logout. Test response reordering, expired sessions and cross-store refusal.

## Current domain ownership and integration seams

These are ownership rules, not claims that every target capability is implemented. Re-check current code and `docs/IMPLEMENTATION_STATUS.md` on every task.

- **Pre-order discovery and serviceability — `serviceability-marketplace-engineer`:** buyer-facing restaurant menu representation/availability and grocery catalogue/product representation, store eligibility, locality coverage and checkout promise. It owns discovery and pre-order sellability, not operational grocery stock counts or reservations. Restaurant menu availability (86/unlist) and grocery stock/reservation are distinct truth sources. Current discovery lives in `packages/modules/catalog`; the mounted `GET /config/serviceability` and optional Redis GeoHash coverage index live in `packages/modules/config`, which is owned by this role; quote/checkout enforcement is in `cart` and monolith composition. Because cart combines generic basket behavior and serviceability policy, its package-level edits remain approval-gated and require Serviceability plus Backend & Data coordination. The GeoHash store-coverage index is not Dispatch's H3 rider-location index. Current geo/hours checks do not prove live capacity-aware, traffic-aware or stage-ETA optimization.
- **Post-order rider supply and route execution — `dispatch-routing-engineer`:** rider eligibility signals, GPS freshness, H3 candidate lookup, offers/assignment, map matching, route execution and delivery-stage ETA/recovery. Do not transfer pre-order store eligibility or canonical order transitions to Dispatch.
- **Commercial order lifecycle — `order-lifecycle-engineer`:** order creation, canonical transitions, OrderEvent/timeline, acceptance/timeout behavior, idempotency, delivery-proof gates, commercial return eligibility/resolution, proposed partial-refund amount and lifecycle recovery. The returns package is owned at the commercial-orchestration layer by this role; `packages/modules/returns/src/service.ts` stays approval-gated because it currently coordinates the proposed refund amount with physical restock side effects. Restaurant/menu orders have a human acceptance/preparation path; dark-store grocery orders use the implemented auto-accept/picklist path. Confirm exact current rules in source. Financial validation/execution, inventory algorithms and rider assignment remain separate owners.
- **Inventory and physical fulfilment — `commerce-fulfillment-engineer`:** grocery stock counts/adjustments, reservation/release/consume, picker work, substitutions, packing, dark-store execution, supplier receiving and physical return inspection/disposition/restock. Restaurant kitchen readiness coordinates through Order Lifecycle; do not apply grocery stock semantics to menu availability. Supplier receiving is not supplier onboarding or commercial approval. This role does not own commercial return transitions, refund policy or financial execution. Never infer stock from catalog listing or search-index fields.
- **Payment and financial truth — `payments-ledger-engineer`:** payment tender/PSP state, inbound PSP callback verification/deduplication, COD collection records, financial validation/execution of approved refunds, payout ledger, settlement and reconciliation. Order Lifecycle owns return eligibility and the proposed refund amount; Payments validates it against authoritative financial truth and executes/reconciles the refund. A request accepted by a provider is not a completed payment/refund/payout. Outbound partner webhook delivery in `packages/modules/webhooks` is a separate Backend & Data integration. Never access live-money systems.
- **Shared backend/platform work — `backend-data-engineer`:** `apps/backend` (with auth/tenant/WebSocket authorization gates), `packages/db/src`, `packages/api-client`, `packages/types`, non-sensitive `packages/utils`, `packages/ai-gateway`, outbound partner delivery in `packages/modules/webhooks`, and only modules/endpoints not owned by a specialist. It must not bypass specialist ownership. Authentication/session primitives remain approval-gated. Support module ownership belongs to `support-resolution-engineer`; Backend & Data edits there are approval-gated. Backend & Data is accountable for generic event-bus transport/infrastructure, while Order owns order-event semantics and Analytics owns analytics taxonomy/metrics. The shared event-bus package remains approval-gated until those concerns have separate file boundaries. The mixed cart package also remains approval-gated; the owner must coordinate with Serviceability and Backend & Data. Schema/migration, payment, order-state and server-composition changes require explicit approval and owner coordination.
- **Unowned partner onboarding/compliance:** route the domain decision through `product-architect`; use `backend-data-engineer` only for bounded implementation after policy, authorization, identity/document handling and data ownership are agreed, with `security-reviewer` and `data-migration-reviewer` as triggered. Do not infer live onboarding from roadmap entries or an unmounted package.
- **Product UI/UX and role apps — `mobile-ux-engineer`:** research and implementation for one named Expo/React Native app surface at a time. It owns mobile interaction and screen behavior, not native build configuration or backend truth. Tests/Maestro flows are owned by Test Automation; shared design tokens/components are approval-gated.
- **Web frontend — `frontend-web-engineer`:** implementation for one named Vite web app and route set at a time. It owns browser rendering, responsive behavior, web accessibility and app-level performance; shared API/tokens/contracts remain approval-gated.
- **Mobile platform — `mobile-platform-engineer`:** Expo SDK/config plugins, Android/iOS native configuration, build profiles, app links, permission manifests, push entitlements and release-readiness. It does not own screen UX or feature logic; package/lockfile/CI changes require approval.
- **Test automation — `test-automation-engineer`:** Vitest test code, deterministic fixtures, existing Maestro journeys and current E2E scripts. It does not change product feature code, CI policy or test thresholds without approval. `qa-reliability` remains the independent reviewer.
- **Analytics and experimentation — `analytics-experimentation-engineer`:** derived event contracts, product/operations metrics, data-quality review and marketplace experiment design. Analytics is not the source of payment, inventory or order truth. Shared rider/picker/kitchen capacity can contaminate user-level A/B tests; evaluate shadow, switchback or locality/time-slot designs where appropriate.

Cross-domain seams are coordinated by `faltu-lead` and wired at the monolith composition root. Keep one writer per overlapping file set.

## OpenCode V2 agent team

The root `opencode.json` denies `external_directory` access for every profile. Keep this boundary in place; do not grant agents access to paths outside the project workspace without explicit security review.

Profiles are in [`.opencode/agents/`](.opencode/agents/); the directory index is [`.opencode/agent-directory.md`](.opencode/agent-directory.md). The team contains one primary coordinator and 19 scoped subagents. One remote coordinator, `chatgpt-remote`, is registered separately and operates through GitHub rather than as an OpenCode session. Do not hard-code package or app counts from historical audit snapshots into agent profiles; use the current source tree and [`docs/IMPLEMENTATION_STATUS.md`](docs/IMPLEMENTATION_STATUS.md) for dated inventory evidence.

### Instruction precedence and maintenance

- This root file is the repository-wide invariant and safety layer. Every agent must read it before work.
- Each `.opencode/agents/<id>.md` profile is the executable source of truth for that agent's OpenCode V2 `mode`, `steps` and ordered `permissions` frontmatter, plus its role-specific task contract. Do not copy permissions into other documents as a second executable policy.
- [`.opencode/agent-directory.md`](.opencode/agent-directory.md) is the human-readable role directory and invocation index; it must list every profile exactly once.
- [`docs/standards/OPENCODE_AGENT_TEAM.md`](docs/standards/OPENCODE_AGENT_TEAM.md) explains domain ownership and orchestration. [`docs/standards/AI_AGENT_OPERATIONS.md`](docs/standards/AI_AGENT_OPERATIONS.md) explains practical routing and validation. These documents summarize profile policy; when they disagree with profile frontmatter, the profile governs OpenCode permissions and the stricter safety interpretation applies until reconciled.
- Never widen a profile permission as a documentation fix. Change the profile only after reviewing the exact role, path scope, approval boundary and runtime semantics.
- Add, rename or remove a profile only together with updates to this file, the directory index and the agent-team standards. Run `pnpm check:agents` and `pnpm check:agent-instructions` before commit.
- Static checks validate file inventory and policy shape only. They do not prove that a particular OpenCode CLI version discovers the profile or enforces its permission ordering. Verify that separately with `opencode --version`, `opencode debug agents` and disposable allow/ask/deny probes.

Use the profiles as the permission and task contracts; this file is the repository-wide invariant layer.

### Primary coordinator

- **`faltu-lead`** — sole OpenCode coordinator and accountable integrator. Frames measurable outcomes, chooses the minimum necessary roles, writes bounded delegation contracts, prevents overlapping writers, resolves domain seams, reviews diffs, requires independent QA and reports exact evidence. It must not broadcast every task to every agent or treat a child summary as proof.

### Core roles

- **`product-architect`** (read-only): reconstructs as-is architecture from code, route wiring, contracts, schemas and tests; maps end-to-end buyer/partner/rider/picker/staff flows; evaluates alternatives against correctness, reliability, latency, privacy/security, unit economics, complexity and reversibility; produces decision-ready designs and rollout/rollback plans.
- **`backend-data-engineer`**: implements scoped shared APIs, persistence and integrations; enforces database constraints, transaction boundaries, idempotency/concurrency, Redis semantics, bounded event/retry behavior, auth/tenant validation, API compatibility, migration discipline and observability.
- **`mobile-ux-engineer`**: product UI/UX designer and Expo/React Native implementation specialist for one assigned mobile surface; audits the current journey, covers loading/empty/error/stale/offline/permission/payment/recovery states, localization, accessibility and low-end Android performance.
- **`frontend-web-engineer`**: implements one assigned Vite web app route/surface with responsive behavior, session/tenant-safe API use, accessible browser interaction and measured performance.
- **`mobile-platform-engineer`**: owns Expo/native configuration, Android/iOS integration, permission manifests, EAS build configuration and local build/release-readiness evidence; remote release actions remain approval-gated.
- **`test-automation-engineer`**: implements Vitest tests, deterministic test fixtures and existing Maestro/E2E flows; test config/CI/lockfile changes are approval-gated and QA remains independent.
- **`qa-reliability`** (review-only): independently verifies acceptance criteria, regression, state-machine edges, races, failure recovery, load/resilience and release evidence. It does not self-certify or claim success from static inspection.
- **`security-reviewer`** (read-only): authentication/authorization, store/tenant isolation, privacy/PII, uploads, webhook trust, dependency/supply-chain and financial security.
- **`devops-observability`** (read-only by default): CI/CD, deployability, dependency health, SLO/latency budgets, telemetry, alerting, backup/restore, rollback and infrastructure cost.

### On-demand specialists

- **`serviceability-marketplace-engineer`**: pre-order catalog/search, store/menu/product eligibility, location coverage and honest checkout promise; catalog edits are scoped, config/cart/dispatch/ETA/inventory/server/schema integration requires approval.
- **`dispatch-routing-engineer`**: post-order rider supply/location, H3 candidates, offer/assignment, routing/map-match, stage ETA and offline/stuck-delivery recovery.
- **`order-lifecycle-engineer`**: canonical order graph, OrderEvent, idempotency, restaurant acceptance versus dark-store auto-accept, proof policy, cancellation/return and lifecycle recovery; state-machine edits require approval.
- **`commerce-fulfillment-engineer`**: inventory reservation, picking, substitution, packing, dark-store, supplier receiving and physical returns/restock.
- **`payments-ledger-engineer`**: PSP/tender, COD, webhook, refund, payout, ledger and reconciliation; financial edits require approval.
- **`support-resolution-engineer`**: buyer support-case lifecycle, message/timeline integrity, deterministic triage and case-scoped refund authorization; order/payment/returns truth and buyer/partner/rider UI remain with their owners.
- **`localization-accessibility-reviewer`** (read-only): verifies actual per-app language coverage and language quality; reviews Hindi and approved Bihar-language targets (Bhojpuri, Maithili and Urdu only where enabled), RTL where applicable, assistive technology and low-end Android usability. It does not certify legal/WCAG compliance.
- **`analytics-experimentation-engineer`**: privacy-minimized event schemas, metric definitions, pipeline quality and interference-aware experiments; direct edits are limited to `packages/analytics`, with event-bus, server/app emitters, schema and docs approval-gated.
- **`data-migration-reviewer`** (read-only): Prisma/PostgreSQL schema and migration risk, backfill, locking, compatibility, data integrity and rollback review.
- **`rea-researcher`** (read-only): authorized observation of public or owner-accessible product flows and dated public technical evidence; labels facts, inferences and unknowns separately.

### Delegation and permission rules

1. Use one bounded implementation owner plus independent QA as the normal path. For test-only work, test-automation-engineer authors the tests and qa-reliability independently reviews them. Add architecture, security, migration, DevOps, localization or REA only when a concrete decision/risk warrants it.
2. Every child task states goal/business outcome, exact allowed paths, exclusions, source/callers to inspect, acceptance criteria, edge cases, constraints, tests and expected handoff.
3. Default to at most two concurrent child sessions. A third is allowed only for an independent read-only review with material risk reduction.
4. Subagents cannot recursively delegate. `faltu-lead` is the only OpenCode coordinator; a registered remote coordinator works through GitHub under the handoff contract and cannot launch local profiles.
5. Child sessions do not imply separate Git worktrees. Assume a shared working directory unless separate worktrees are created and verified; serialize overlapping writes.
6. Never parallelize writers on schema/migrations, lockfiles/manifests, HTTP contracts, canonical order state, payment/ledger, event-bus contracts, composition-root wiring or shared UI primitives.
7. Read-only profiles stay read-only. QA stays review-only unless its profile explicitly permits an approved test edit. Follow each profile's exact allow/ask/deny rules; do not broaden permissions to make a task easier.
8. Financial, authentication/authorization, schema/migration, canonical order-state, server-composition, event-bus, infrastructure, shared-token and production-facing changes require explicit human approval and the owning specialist.
9. No production secrets, production database, real customer data, live PSP calls, payout transfers or live dispatch actions. Use synthetic fixtures and guarded disposable infrastructure.
10. No default-branch push, force-push, merge, release or deployment without explicit owner authorization for that exact action. Subagents do not push.
11. MCP/tools are session-specific. Verify availability before use. Memory and graph tools aid navigation only; re-check source. REA is authorized observable research, not a license to access private internals.

## Cross-cutting acceptance requirements

- **Buyer:** serviceability/address truth, clear catalog/menu, accurate price/stock/fees, explicit cart and quote changes, secure payment, useful tracking, support and recovery.
- **Restaurant partner/kitchen:** correct store scope, order acceptance/rejection, prep states, intake pause, menu availability, safe cancellation and operational feedback.
- **Picker/dark-store:** correct picklist, stock reservation, substitution approval, packing/handoff, offline retry and store isolation.
- **Rider:** authorized assignment, fresh/stale GPS handling, bounded background work, route/navigation fallback, delivery proof, COD receipt and safe retry.
- **Support/admin/manager/supplier:** least-privilege access, tenant/store boundaries, auditable financial/support actions, clear empty/error states and no hidden global access.
- All relevant clients: loading, empty, stale, error, offline, permission denied, session expiry, retry, duplicate action, process death, accessibility, localization and low-end device behavior.
- Never fabricate stock, price, discount, rating, serviceability, delivery ETA, payment/refund state, rider location or operational completion.

## Remote and multi-agent development

Registered remote coordinator: `chatgpt-remote` works through the owner's authorized GitHub connection and routes executable work to Codex Cloud, Codex CLI, OpenCode or CI. It is not an OpenCode profile; `faltu-lead` remains the only local coordinator. Its authority boundary, concurrency rule and handoff contract are in [`docs/standards/AI_AGENT_OPERATIONS.md`](docs/standards/AI_AGENT_OPERATIONS.md#remote-engineering-agents). Merge, force-push, default-branch push, release/deploy, branch-protection and production-data actions remain owner-approval-gated.

Follow [remote and multi-agent development](docs/CONTRIBUTING.md#remote-and-multi-agent-development) for synchronization, independent worktrees and revision evidence. The delegation, approval and verification requirements above remain mandatory.

## Final verification and reporting

Before calling work complete:

- Inspect the full diff and confirm only scoped paths changed; check for secret/config leakage and accidental contract or dependency changes.
- Run focused tests for the owning domain, including negative paths, replay, concurrency and dependency failure. Run app builds/device checks when app code changes and the environment supports them.
- Run `pnpm check:agents`, `pnpm check:monorepo` and `pnpm verify` when a real local checkout permits it. Do not weaken checks or alter tests just to make a gate pass.
- Synchronize API, env, module and implementation-status docs in the same change where required.
- Record rollout/rollback, observability, known failure modes, residual risks and exact unverified items.
- Report branch and revision, profiles actually invoked, changed files, exact commands/working directory/exit codes, CI links, acceptance results and what was not tested.

If CI exposes no job steps or logs, report the cause as unknown. If no local environment/device was available, say so. Never claim that a role ran, test passed, profile was discovered by OpenCode, or feature works at runtime without direct evidence.

## Canonical agent-team references

- [`docs/research/REA_HARNESS.md`](docs/research/REA_HARNESS.md) — version-pinned, default-off REA launcher, explicit per-client authorization, Swiggy evidence workflow and verification limits.
- [`.opencode/agent-directory.md`](.opencode/agent-directory.md) — role directory and ownership map.
- [`docs/standards/OPENCODE_AGENT_TEAM.md`](docs/standards/OPENCODE_AGENT_TEAM.md) — detailed role contracts, permission boundaries, delegation and ownership seams.
- [`docs/standards/AI_AGENT_OPERATIONS.md`](docs/standards/AI_AGENT_OPERATIONS.md) — practical specialist routing and execution process.
- [`docs/standards/SWIGGY_ARCHITECTURE_PATTERNS.md`](docs/standards/SWIGGY_ARCHITECTURE_PATTERNS.md), [`docs/standards/SWIGGY_BACKEND_PATTERNS.md`](docs/standards/SWIGGY_BACKEND_PATTERNS.md), [`docs/standards/SWIGGY_UI_UX_PATTERNS.md`](docs/standards/SWIGGY_UI_UX_PATTERNS.md) — dated public evidence and Faltu-specific adaptations.
