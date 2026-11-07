**Status:** Partial

# Faltu OpenCode Agent Team — Architecture and Role Contracts

## Objective

Operate an auditable OpenCode V2 team for Faltu with domain ownership based on its actual modular-monolith structure and publicly documented marketplace/fulfilment patterns. Faltu is limited to Bihar-first grocery/quick commerce and restaurant delivery. Swiggy is a source of observable product/engineering patterns, not a target microservice topology.

## Architecture interpretation

Public Swiggy engineering material describes pre-order serviceability, locality and hyperlocal demand/supply stress, staged ETA, rider allocation, picker batching, validated search understanding and dependency resilience. The specific facts, publication dates, limitations and Faltu adaptations are recorded in [`SWIGGY_ARCHITECTURE_PATTERNS.md`](SWIGGY_ARCHITECTURE_PATTERNS.md).

Faltu's current boundary remains an Express modular monolith with domain packages and a monolith composition root. The agent team maps those responsibilities; it does not create independent services or duplicate shared logic. Cross-domain effects remain injected through the composition root.

## Team model

One primary coordinator, six core delivery/review roles and nine on-demand specialist roles. Use only the roles required by the task.

The Product Architect is the independent architecture decision analyst: it reconstructs current behavior from source and runtime wiring; models buyer, partner, rider, picker and staff journeys; prepares context/container/sequence/data-flow views; challenges proposed complexity; compares alternatives against correctness, reliability, latency, security, cost, operability and reversibility; and returns a decision-ready design with migration, rollout and rollback. It remains read-only; the lead and domain owners implement the decision.

### Primary coordinator

| Agent | Authority | Responsibility |
|---|---|---|
| `faltu-lead` | Delegates, edits and integrates; sensitive paths ask | Scope, specialist selection, task contracts, conflict resolution, final verification and report |

### Core engineering roles

| Agent | Authority | Invoke when |
|---|---|---|
| `product-architect` | Read-only principal architect; public web research allowed | Reconstructing as-is architecture, end-to-end user/role flows, domain/data/API contracts, quality attributes, alternatives, ADRs and transition strategy |
| `backend-data-engineer` | Scoped shared backend/platform APIs, persistence, integrations and explicitly allowed general modules; specialist domain paths are approval-gated | Secure API/data implementation, Postgres/Prisma transaction and migration discipline, Redis semantics, idempotency/concurrency, event and worker reliability, dependency resilience, measured performance, observability and contract tests |
| `mobile-ux-engineer` | Product UI/UX design + implementation; one assigned app/package | User/task research, as-is screen audit, journey and interaction design, visual hierarchy, token/component reuse, localization/accessibility, low-end performance and verification for a buyer, partner, rider or staff workflow; shared design-system edits ask for approval |
| `qa-reliability` | Review-only; test edits ask | Independent regression, integration, failure, load and release evidence |
| `security-reviewer` | Strictly read-only | AuthN/Z, tenant scope, payments, PII, uploads, webhooks and supply-chain review |
| `devops-observability` | Read-only; destructive operational commands denied | CI/CD, latency/failure budgets, dependency resilience, telemetry, rollback and cost |

### On-demand domain specialists

| Agent | Domain ownership | Permission boundary | Trigger |
|---|---|---|---|
| `serviceability-marketplace-engineer` | Pre-order catalog/search, outlet/product eligibility, store hours/intake, geo/travel promise, demand/supply-aware serviceability and checkout revalidation | Catalog edits allowed; dispatch/ETA/inventory/server/schema integration asks | Listing/search/menu/cart/checkout promises, locality capacity or serviceability defect |
| `dispatch-routing-engineer` | Rider availability/location, H3 candidate pool, offers/assignment, route/map-match, stage ETA and stuck/offline delivery recovery | Dispatch/ETA/map-match package edits allowed; order/server/inventory/schema integration asks | Rider matching, route/ETA, GPS, assignment and dispatch reliability |
| `order-lifecycle-engineer` | Canonical order graph, OrderEvent/timeline, idempotency, acceptance SLA, cancellation/return coordination and lifecycle recovery | Order package edits allowed; state machine and cross-domain/server/schema edits ask | Order state, timeline, lifecycle race, recovery, idempotency or cross-domain orchestration |
| `commerce-fulfillment-engineer` | Inventory reserve/release/consume, picker/substitution, packing, dark-store execution, supplier receiving and physical return/restock | Inventory/darkstore/supplier/returns edits allowed; catalog/dispatch/order/server/schema changes routed or ask | Stock, picking, substitution, fulfilment handoff and warehouse/store operation |
| `payments-ledger-engineer` | UPI/COD/PSP intents, webhook verification/dedup, refunds, payouts, ledger and reconciliation | All financial edits ask; no live-money or PSP-account access | Payment, refund, payout, settlement or money-integrity task |
| `localization-accessibility-reviewer` | Hindi/Bhojpuri/Maithili readiness, accessible interaction and low-end Android UX | Read-only | Localization/accessibility audit; Mobile UX implements fixes |
| `analytics-experimentation-engineer` | Event contracts, funnel/ops metrics, regional ETA/serviceability measurement and marketplace-safe experiments | Analytics/event-bus edits scoped; app instrumentation asks | Instrumentation, measurement, search/ETA/dispatch metrics and experiment design |
| `data-migration-reviewer` | Prisma/PostgreSQL migration, backfill, lock, compatibility and rollback review | Read-only; no shell or DB commands | Schema, index, backfill, migration and data deletion changes |
| `rea-researcher` | Authorized public/owned product and architecture research | Read-only web research | Swiggy flow research, public architecture comparison and customer journey research |

### Ownership seams

- **Serviceability vs dispatch:** Serviceability owns pre-order outlet/product eligibility and customer promise. Dispatch owns post-order rider assignment, location and route execution. ETA data may be consumed by both; changes to shared ETA integration require lead coordination.
- **Order vs payment:** Order owns the commercial lifecycle and canonical state machine. Payments owns PSP truth, payment/refund state and financial ledger. Neither may infer completion from the other's request acceptance.
- **Order vs fulfilment:** Order owns status/timeline. Commerce Fulfilment owns stock/picking/packing operations. Stock and picking effects remain injected into the order flow through the composition root.
- **Search vs analytics:** Catalog/search owns deterministic retrieval and catalog constraints. Analytics owns event definitions, evaluation and experiment methodology. LLM output is never catalog truth.
- **Partner/rider/staff apps:** Mobile UX owns the assigned screen/workflow implementation; domain specialists own backend contracts. Do not create one agent per app role.

## Roles deliberately not created

- No separate ML-platform agent until Faltu has a verified recurring training/serving lifecycle. Serviceability and Analytics may design/test simple baselines; do not add an ML platform for hypothetical future models.
- No separate privacy/legal agent; Security covers technical privacy, while legal/DPDP sign-off requires qualified human counsel.
- No standalone cloud-cost, code-quality, supplier-only, rider-only, restaurant-only, support-only or admin-only agent. These remain within DevOps, QA, Commerce Fulfilment, Mobile UX or the applicable domain owner.
- Do not create microservice/vendor-specific agents that replicate existing boundaries.

## Delegation contract

Every child task contains:
1. Goal and measurable user/business outcome.
2. Exact allowed paths/packages and exclusions.
3. Current-source files, callers, mounted routes and tests to inspect.
4. Acceptance criteria and relevant failure/edge cases.
5. Data/security constraints and required human approvals.
6. Exact verification commands and expected evidence.
7. Handoff: decisions, changed paths, results, risks, migration/rollback and not-verified items.

The lead rejects vague or mixed-scope tasks and splits them before dispatch. Child agents may not recursively invoke subagents.

## Orchestration and concurrency

- Normal flow: one domain implementer, then independent QA. Add Security, Architecture, Migration Review, DevOps, REA or a specialist only when the trigger applies.
- Default max: two concurrent child sessions. A third read-only review is allowed only for independent, material risk reduction.
- One writer per overlapping file set. Never parallelize writers on Prisma schema/migrations, package manifests/lockfiles, API contracts, order/payment state machine, shared UI primitives or composition-root integration.
- Child sessions do not guarantee separate Git worktrees. Assume a shared workspace unless distinct worktrees are explicitly created and verified; otherwise serialize writes.
- Lead verifies every result against current source, diff, tests and CI. Child summaries are not evidence.
- QA does not self-certify. Security, Product Architecture, Localization/Accessibility and Migration Review remain read-only.
- No subagent pushes. The lead may push a feature branch only after explicit owner approval. Default-branch/force push, merge, release and deployment require explicit owner authorization.

## Faltu invariants

- Product scope: grocery/quick commerce and restaurant delivery only.
- Code/tests and mounted runtime wiring are truth; old research snapshots, README claims, memory and dependency graphs are navigation aids.
- Preserve Express modular-monolith boundaries; domain modules do not import siblings.
- Prisma/PostgreSQL is durable truth; Redis follows existing keyspace/overlay semantics.
- Money is integer paisa; canonical order transitions only.
- HTTP changes update OpenAPI, API.md and API contract matrix. Environment changes update .env.example and docs/ENV.md.
- Never assume a module is fully implemented because a package, route or screen exists. Inspect tests and composition-root wiring.
- Do not adopt Swiggy microservice topology, scale numbers, model weights, batching cap or latency targets as Faltu requirements.
- Use synthetic data and guarded disposable DB/services only. Never access production secrets, customer data or live-money systems.

## MCP routing

| MCP | Appropriate roles | Guardrail |
|---|---|---|
| `codebase-memory-mcp` | Lead, Architect, Backend, Serviceability, Order | Memory can be stale; verify current source/branch |
| `code-review-graph` | Lead, Architect, QA and all domain engineers | Navigation evidence only; inspect actual code paths |
| `rea` | REA Research | Authorized observable flows/public sources only |
| `maestro` | Mobile UX, QA, Localization/Accessibility | Requires configured device/app/test flow |
| `chrome-devtools` | Mobile/Web UX, QA, Localization/Accessibility | Authorized local/staging surfaces only |
| `claude-mem` | Lead | Context can be stale; verify repository truth |
| `opencode_console` | Lead | Session diagnostics only; connection presence is not execution evidence |

Tool availability is session-specific. Do not hardwire MCP names into role permissions; verify the tools available in the active local runtime.

## Workflow

```mermaid
flowchart TD
  Request["Task / Issue"] --> Lead["faltu-lead: inspect and scope"]
  Lead --> Scope{"Pre-order, lifecycle, dispatch, fulfilment, finance or app?"}
  Scope --> Serviceability["Serviceability & Marketplace"]
  Scope --> Order["Order Lifecycle"]
  Scope --> Dispatch["Dispatch & Routing"]
  Scope --> Fulfilment["Commerce Fulfilment"]
  Scope --> Payments["Payments & Ledger"]
  Scope --> Backend["Backend / Mobile core role"]
  Serviceability --> Integrate["Lead coordinates composition-root seams"]
  Order --> Integrate
  Dispatch --> Integrate
  Fulfilment --> Integrate
  Payments --> Integrate
  Backend --> Integrate
  Integrate --> QA["Independent QA + risk-specific read-only review"]
  QA --> Human["Owner approval for sensitive actions and merge"]
```

## Backend & Data engineering contract

`backend-data-engineer` is the implementation owner for scoped shared platform and general backend work, not a catch-all domain owner. It must reconstruct the live monolith composition and package boundaries before editing, preserve the no-sibling-domain-import rule, and distinguish the Postgres/Prisma durable business truth from Redis cache/TTL/pub-sub and optional broker seams.

Its design review must cover server-side auth and tenant scope, Zod boundary validation, integer-paisa rules, transaction boundaries, database constraints, idempotency under retries and races, worker/event delivery limits, dependency timeouts/fallbacks, safe observability, API contract compatibility and additive migration/rollback. It must never claim exactly-once messaging, global outbox coverage, cross-domain atomicity or full operational readiness without source/runtime evidence.

Order, payment/ledger, pre-order catalog/serviceability, dispatch/routing and inventory/fulfilment remain owned by their domain specialists. Server composition, auth/authorization, payments, order state, Prisma schema/migration and event-bus contract changes are approval-gated. Public Swiggy backend findings and Faltu-specific translation are recorded in [SWIGGY_BACKEND_PATTERNS.md](SWIGGY_BACKEND_PATTERNS.md).

## Product UI/UX design contract

`mobile-ux-engineer` owns both design reasoning and the assigned app implementation; it is not a generic visual-polish agent. It works one app/surface at a time, reconstructs actual behavior before proposing a redesign, and distinguishes shipped UI from design targets. It must check the live token package at `packages/modules/web-tokens` (including the React Native export where relevant), while treating `docs/UI_UX_SYSTEM.md` as a design reference whose runtime status must be verified.

Its deliverable covers the user/task, current journey, information hierarchy, interaction rules, important loading/empty/error/offline/permission/payment states, token/component reuse, localization, accessibility, low-end-device behavior, tests and a measurable success criterion. Shared tokens/components are approval-gated. It must not clone competitor branding or introduce unsupported backend behavior.

For Swiggy UX evidence and Faltu-specific adaptations, see [SWIGGY_UI_UX_PATTERNS.md](SWIGGY_UI_UX_PATTERNS.md). Public design-system articles and the 2026 native-migration interview are dated snapshots, not evidence of private/current production internals.

## Verification and evidence

Use repository-supported Node/pnpm versions. Current root scripts include:
- `pnpm check:monorepo` for workspace/API/env/docs checks.
- `pnpm verify` for full build, typecheck, tests, coverage, lint and repository gates.
- Focused package tests, DB/Redis integration suites, app-specific build/typecheck, Maestro and browser tests only when configured.

Record command, working directory, exit code and evidence. Separate static review, unit, integration, browser, emulator and physical-device testing. If CI exposes no job steps/logs, root cause is unknown. Never weaken a gate to claim success.

## OpenCode V2 configuration

Profiles use V2 Markdown frontmatter with `mode`, `steps` and ordered `permissions` rules (`action/resource/effect`). The last matching rule wins. Parent `subagent` permissions determine which children it can invoke; each child uses its own permission policy. Check local CLI compatibility with `opencode --version` and discovery with `opencode agent list`.

Official references:
- [OpenCode V2 Agents](https://opencode.ai/v2/docs/agents)
- [OpenCode V2 Permissions](https://opencode.ai/v2/docs/permissions)

## Rollout checklist

- [ ] Run `opencode --version`; confirm V2 support.
- [ ] Run `opencode agent list`; verify all 16 profiles are discoverable.
- [ ] Test one primary-to-specialist delegation for serviceability, order lifecycle and dispatch using disposable tasks.
- [ ] Confirm a child cannot launch another subagent.
- [ ] Confirm financial/schema/state-machine/server-composition edits prompt for approval.
- [ ] Confirm secret-file reads are denied.
- [ ] Confirm no child writes overlap in the shared working directory.
- [ ] Run `pnpm check:monorepo`, focused module tests and `pnpm verify` locally.
- [ ] Verify no production secrets/data, live payment calls, push to default branch, merge or deployment were used.
