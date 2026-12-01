**Status:** Partial

# Faltu OpenCode Agent Team — Architecture and Role Contracts

## Reusable skill routing

Five task-loaded project skills live under `.opencode/skills/`. They complement but do not expand agent V2 frontmatter authority. The coordinator loads only relevant skills and hands a bounded contract to the named specialist; a shared skill does not turn its user into another domain owner.

| Skill ID | Owner or reviewers | Use and explicit boundary |
| --- | --- | --- |
| `faltu-engineering-delivery` | `faltu-lead` + one implementer and independent QA | Branch, source, scope, integration, exact-head evidence; not a merge or production approval |
| `faltu-commerce-integrity` | Order, Fulfilment, Serviceability, Dispatch and Payments as triggered | Checkout, state, inventory and financial proof; never bypass composition-root injection |
| `faltu-ux-acceptance` | Mobile UX/Web and Test Automation, QA | Named role app, loading/empty/error/offline, accessibility, device acceptance; does not create missing backend endpoints |
| `faltu-verification-evidence` | QA, Security, DevOps and Test Automation | Exact-head command/job/physical-device evidence; static checks do not prove runtime readiness |
| `faltu-rea-observation` | REA Researcher + Product Architect | Dated, authorized competitor observations; never auto-enable MCP or extract private internals |

The skill path and discovery format follow the current OpenCode skills documentation. `pnpm check:agents` validates static existence/frontmatter/index references; only local OpenCode runtime skill loading, least-privilege probes and actual tests can establish execution. No automatic REA enrollment, all-agent fan-out or skill-triggered escalation.

## Objective

Operate an auditable OpenCode V2 team for Faltu with domain ownership based on its actual modular-monolith structure and publicly documented marketplace/fulfilment patterns. Faltu is limited to Bihar-first grocery/quick commerce and restaurant delivery. Swiggy is a source of observable product/engineering patterns, not a target microservice topology.

## Architecture interpretation

Public Swiggy engineering material describes pre-order serviceability, locality and hyperlocal demand/supply stress, staged ETA, rider allocation, picker batching, validated search understanding and dependency resilience. The specific facts, publication dates, limitations and Faltu adaptations are recorded in [`SWIGGY_ARCHITECTURE_PATTERNS.md`](SWIGGY_ARCHITECTURE_PATTERNS.md).

Faltu's current boundary remains an Express modular monolith with domain packages and a monolith composition root. The agent team maps those responsibilities; it does not create independent services or duplicate shared logic. Cross-domain effects remain injected through the composition root.

## Team model

One primary coordinator, nine core platform/product/verification roles and ten on-demand domain specialists. Use the core roles to implement and validate surfaces; invoke domain specialists only for their explicitly owned business boundaries. Use only the roles required by the task.

## Instruction authority and permission enforcement

The policy layers are intentionally separate:

1. Root `AGENTS.md` defines repository-wide engineering invariants and safety constraints.
2. Each `.opencode/agents/<id>.md` profile owns its executable OpenCode V2 `mode`, `steps` and ordered `permissions` frontmatter, together with its role-specific task contract.
3. `.opencode/agent-directory.md` is the human-readable routing index and must remain outside `.opencode/agents/` so OpenCode does not load it as a profile.
4. This document explains ownership and orchestration. Permission boundaries in the tables below are human-readable summaries; they do not replace or override profile frontmatter.

If a summary and profile disagree, the profile controls OpenCode enforcement and the stricter safety interpretation applies until the docs are reconciled. Do not relax a permission to make delegation easier. Use `pnpm check:agent-instructions` to catch missing profiles, stale index references and unsafe policy-shape regressions. The validator is static; CLI loading and permission ordering require disposable runtime probes.



The Product Architect is the independent architecture decision analyst: it reconstructs current behavior from source and runtime wiring; models buyer, partner, rider, picker and staff journeys; prepares context/container/sequence/data-flow views; challenges proposed complexity; compares alternatives against correctness, reliability, latency, security, cost, operability and reversibility; and returns a decision-ready design with migration, rollout and rollback. It remains read-only; the lead and domain owners implement the decision.

### Primary coordinator

| Agent | Authority | Responsibility |
|---|---|---|
| `faltu-lead` | Sole coordinator; sensitive paths remain approval-gated | Frames one measurable outcome, assigns minimum roles and non-overlapping writers, resolves seams, reviews every diff, requires independent QA and reports evidence. No blanket fan-out or recursive delegation. |

### Core engineering roles

| Agent | Authority | Invoke when |
|---|---|---|
| `product-architect` | Read-only principal architect; public web research allowed | Reconstructing as-is architecture, end-to-end user/role flows, domain/data/API contracts, quality attributes, alternatives, ADRs and transition strategy |
| `backend-data-engineer` | Shared backend/platform APIs, `api-client`, `types`, non-sensitive `utils`, `ai-gateway`, DB access and outbound partner webhook delivery; auth primitives and mixed seams are approval-gated | Secure API/data implementation, Postgres/Prisma transaction discipline, Redis semantics, idempotency/concurrency, event and worker reliability, dependency resilience, measured performance, observability and contract tests |
| `mobile-ux-engineer` | Product UI/UX design + implementation; one assigned app/package | User/task research, as-is screen audit, journey and interaction design, visual hierarchy, token/component reuse, localization/accessibility, low-end performance and verification for a buyer, partner, rider or staff workflow; shared design-system edits ask for approval |
| `frontend-web-engineer` | Write-limited to one Vite web app; tests and shared packages excluded | React/TypeScript web routes, session-safe API integration, responsive operations consoles, browser accessibility and performance |
| `mobile-platform-engineer` | Write-limited to native app config and Android/iOS trees; dependency/CI changes ask | Expo config/plugins, permissions, native integration, EAS build profiles and build/release-readiness diagnostics; no production release actions |
| `test-automation-engineer` | Write-limited to tests, deterministic fixtures and existing E2E flows; CI/config changes ask | Vitest tests, Maestro journeys, test fixtures and E2E orchestration; no feature code and no self-approval |
| `qa-reliability` | Review-only; test edits ask | Independent regression, integration, failure, load and release evidence |
| `security-reviewer` | Strictly read-only | AuthN/Z, tenant scope, payments, PII, uploads, webhooks and supply-chain review |
| `devops-observability` | Read-only; destructive operational commands denied | CI/CD, latency/failure budgets, dependency resilience, telemetry, rollback and cost |

### On-demand domain specialists

| Agent | Domain ownership | Permission boundary | Trigger |
|---|---|---|---|
| `serviceability-marketplace-engineer` | Pre-order discovery/sellability: restaurant menu representation and availability, grocery catalogue/product representation, store eligibility, customer-location coverage and honest delivery promise; not stock quantity/reservation | Catalog and config serviceability edits allowed; mixed cart/checkout package, dispatch, ETA, inventory, server and schema integration ask | Address coverage, listing/search/menu eligibility, stale promise, false serviceability or checkout-revalidation defect |
| `dispatch-routing-engineer` | Rider availability/location, H3 candidate pool, offers/assignment, route/map-match, stage ETA and stuck/offline delivery recovery | Dispatch/ETA/map-match package edits allowed; order/server/inventory/schema integration asks | Rider matching, route/ETA, GPS, assignment and dispatch reliability |
| `order-lifecycle-engineer` | Canonical commercial order graph, OrderEvent history, idempotency, acceptance rules, proof gates, commercial returns orchestration and lifecycle recovery | Order package and returns package edits allowed except the mixed `returns/src/service.ts`, which asks for approval; state-machine, server-composition, event-bus and schema edits ask | Order creation/status/timeline, restaurant acceptance versus dark-store auto-accept, proof, cancellation/return race or recovery |
| `commerce-fulfillment-engineer` | Grocery stock count/adjustment/reserve/release/consume, picker/substitution, packing, dark-store execution, supplier receiving and physical return inspection/restock; restaurant readiness coordinates through Order Lifecycle | Inventory/darkstore/supplier edits allowed; returns package, catalog/dispatch/order/server/schema changes ask or require domain coordination | Stock, picking, substitution, fulfilment handoff and warehouse/store operation |
| `payments-ledger-engineer` | UPI/COD/PSP intents, inbound PSP callback verification/dedup, refunds, payouts, ledger and reconciliation | Financial and returns edits ask; outbound partner webhook delivery is Backend & Data-owned; no live-money or PSP-account access | Payment, refund, payout, settlement or money-integrity task |
| `support-resolution-engineer` | Buyer support-case lifecycle, message/timeline integrity, triage and case-scoped refund authorization | Support package only; order/payment/returns, app UI, schema and composition edits require approval | Buyer complaint, order-linked issue, case timeline, support authorization or escalation workflow |
| `localization-accessibility-reviewer` | Actual per-app English/Hindi and approved Bihar-language coverage (Bhojpuri, Maithili, Urdu), accessible workflows and low-end-device usability | Read-only | Locale rollout, voice/input comprehension, RTL where Urdu is enabled, TalkBack/VoiceOver/keyboard or critical-task accessibility audit |
| `analytics-experimentation-engineer` | Privacy-minimized event contracts, metric definitions, data-quality validation and marketplace-safe experiments | `packages/analytics` scoped; event-bus, monolith/app emitters, schema and docs ask | Funnel/ops instrumentation, serviceability/ETA/dispatch scorecards, experiment design or data-quality defect |
| `data-migration-reviewer` | Prisma/PostgreSQL migration, backfill, lock, compatibility and rollback review | Read-only; no shell or DB commands | Schema, index, backfill, migration and data deletion changes |
| `rea-researcher` | Authorized public/owned product and architecture research | Read-only web research | Swiggy flow research, public architecture comparison and customer journey research |

### Ownership seams

- **Serviceability vs dispatch:** Serviceability owns pre-order outlet/product eligibility; dispatch owns post-order rider assignment, rider location and route execution. The current Faltu serviceability HTTP surface is mounted from `config` (`GET /config/serviceability`) and the GeoHash coverage index is not the dispatch H3 rider index. `catalog` owns product/store discovery; `cart` and the composition root enforce quote/checkout revalidation. Shared ETA changes require lead coordination.
- **Order vs payment:** Order owns the commercial lifecycle and canonical state machine. Payments owns PSP truth, payment/refund state and financial ledger. Neither may infer completion from the other's request acceptance.
- **Order vs fulfilment:** Order owns status/timeline and commercial return orchestration. Commerce Fulfilment owns stock/picking/packing and the physical inspection/disposition/restock outcome. Stock and picking effects remain injected into the order flow through the composition root.
- **Returns vs payments:** the current `packages/modules/returns/src/service.ts` derives a proposed partial-refund amount from returned purchase-price lines and coordinates physical restock completion through injected callbacks. Order Lifecycle owns return eligibility/resolution and that proposed commercial amount; Payments validates the amount against authoritative financial facts and owns refund execution/reconciliation; Fulfilment owns inspection/disposition/restock. Edits to this mixed file stay approval-gated and require all three owners. Do not infer that the returns module directly calls a PSP.
- **Shared platform vs security:** Backend & Data owns `packages/api-client`, `packages/types`, non-sensitive `packages/utils`, `packages/ai-gateway`, and outbound partner webhook delivery. The auth/session, DPoP and OTP primitives in `packages/utils`, plus WebSocket authorization, remain explicit approval gates.
- **Cart/config boundary:** Serviceability owns the config serviceability implementation. The cart package combines general basket behavior with quote/checkout eligibility and therefore remains approval-gated until those concerns have clean file boundaries.
- **Event bus:** Backend & Data is accountable for generic transport/infrastructure, while Order Lifecycle owns order event meaning and Analytics owns analytics taxonomy/metrics. The shared package remains approval-gated until transport and domain event contracts are separated.
- **Event bus:** Backend & Data is accountable for generic transport/infrastructure, while Order Lifecycle owns order event meaning and Analytics owns analytics taxonomy/metrics. The shared package remains approval-gated until transport and domain contracts are separated.
- **Support vs business truth:** Support Resolution owns support cases/messages and reads the injected order timeline. It can authorize a support-role refund only through the existing exact case/order/buyer gate; Payments owns refund execution/ledger, Order owns status, and Returns/Fulfilment owns physical return/restock.
- **Catalogue vs stock:** Serviceability & Marketplace owns catalogue representation, deterministic retrieval, restaurant menu availability policy and pre-order sellability. Commerce Fulfilment owns grocery stock counts, adjustments, reservations, picking and substitutions. A listing or menu flag is never a grocery stock quantity; do not create competing writers for one availability field.
- **Search vs analytics:** Catalog/search owns deterministic retrieval and catalog constraints. Analytics owns event definitions, evaluation and experiment methodology. LLM output is never catalog truth.
- **Partner/rider/staff apps:** Mobile UX owns native screen design/implementation; Web Frontend owns Vite browser surfaces; Mobile Platform owns native build/config; Test Automation owns tests/fixtures; QA independently reviews. Domain specialists own backend contracts. Do not create one agent per app role.

### Current serviceability truth and target boundary

The mounted Faltu check is not a fully proven dynamic marketplace optimizer. Inspect `packages/modules/config` and the actual composition root: current evidence describes coordinate/radius checks, city/store hours and an optional Redis GeoHash prefilter with exact-distance verification/fallback. `packages/modules/catalog` owns store/product/menu listing and PostgreSQL search with optional Typesense. `packages/modules/cart` and server composition are the quote/checkout enforcement seam. Current code does not by itself prove live rider/picker capacity, traffic-aware road routing or stage-aware ETA. Treat those as proposals until source and tests establish the connections. Dispatch H3 is a separate rider-location index.

### Order lifecycle truth and two fulfilment paths

The order agent must read `packages/modules/order/src/state-machine.ts` as the only status graph and preserve `OrderEvent` audit history. Restaurant/menu stores have human acceptance and a Faltu-owned acceptance timeout; dark stores use the current auto-accept path and create a picklist. MAC is a pending decision/metadata path, not a new order status. Delivery completion is subject to server-side proof policy. Refund, stock release/restock, payment settlement and rider assignment are separate facts owned by their specialists. Cross-domain effects remain injected at the composition root; do not invent sibling imports, exactly-once events, a Temporal worker or cross-domain atomicity.

### Analytics and experiment integrity

The analytics SDK/ingest/optional bus path is derived observation, not financial or order source of truth. Verify actual emitters, consumers, retention and app adoption. Preserve server-side PII scrubbing and bounded, non-blocking transport; measure de-duplication at its real boundary. Shared rider, picker and kitchen capacity can contaminate buyer-level control groups, so ETA, dispatch, batching and serviceability experiments need shadow, switchback or locality/time-slot cluster designs where justified. Do not experiment on payment, price, privacy, fraud or safety controls without explicit approval.

### Localization and accessibility evidence

The current localization strategy records English as the engineering MVP baseline and regional rollout as product work; Hindi, Bhojpuri, Maithili and Urdu coverage must be verified per app rather than assumed. Urdu, when enabled, needs RTL and bidirectional-input checks. Web review uses the repository WCAG 2.2 AA target; native review checks platform accessibility APIs such as TalkBack and VoiceOver. These are testing targets, not legal-conformance certification. The reviewer stays read-only and hands accepted fixes to the UI owner.

## Roles deliberately not created

- No standalone merchant/restaurant onboarding or compliance agent yet. Repository evidence describes the merchant-onboarding portal as missing and `rider-onboarding` is not imported into the current monolith composition. Roadmap entries/package presence do not prove a live workflow. Route design through Product Architect; bounded implementation goes through Backend & Data only after business policy, authorization and data ownership are agreed, with Security/Migration Review as required. Revisit a dedicated role after a durable module and recurring workload exist.

- No separate ML-platform agent until Faltu has a verified recurring training/serving lifecycle. Serviceability and Analytics may design/test simple baselines; do not add an ML platform for hypothetical future models.
- No separate privacy/legal agent; Security covers technical privacy, while legal/DPDP sign-off requires qualified human counsel.
- No standalone cloud-cost, code-quality, supplier-only, rider-only, restaurant-only or admin-only agent. Cloud cost stays with DevOps; independent code quality stays with QA; app implementation is assigned to Web Frontend or Mobile UX/Platform, with business logic owned by domain specialists. Support is separate because Faltu already has a mounted support module with durable case lifecycle, timeline and refund-authorization behavior.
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

- Normal flow: one scoped implementation owner, then independent QA. Support-case work routes to Support Resolution; payment execution and order changes remain separate owners. For test-only changes, Test Automation authors the tests and QA reviews them independently. Add Security, Architecture, Migration Review, DevOps, REA or another specialist only when a concrete trigger applies.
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
| `maestro` | Test Automation, Mobile Platform, Mobile UX, QA, Localization/Accessibility | Requires configured device/app/test flow |
| `chrome-devtools` | Web Frontend, Mobile UX, Test Automation, QA, Localization/Accessibility | Authorized local/staging surfaces only |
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
  Scope --> Backend["Backend & Data"]
  Scope --> Web["Web Frontend"]
  Scope --> MobileUX["Mobile UX"]
  Scope --> MobilePlatform["Mobile Platform"]
  Scope --> TestAutomation["Test Automation"]
  Serviceability --> Integrate["Lead coordinates composition-root seams"]
  Order --> Integrate
  Dispatch --> Integrate
  Fulfilment --> Integrate
  Payments --> Integrate
  Backend --> Integrate
  Web --> Integrate
  MobileUX --> Integrate
  MobilePlatform --> Integrate
  TestAutomation --> QA["Independent QA + risk-specific read-only review"]
  Integrate --> QA
  QA --> Human["Owner approval for sensitive actions and merge"]
```

## Backend & Data engineering contract

`backend-data-engineer` is the implementation owner for scoped shared platform and general backend work, not a catch-all domain owner. It must reconstruct the live monolith composition and package boundaries before editing, preserve the no-sibling-domain-import rule, and distinguish the Postgres/Prisma durable business truth from Redis cache/TTL/pub-sub and optional broker seams.

Its design review must cover server-side auth and tenant scope, Zod boundary validation, integer-paisa rules, transaction boundaries, database constraints, idempotency under retries and races, worker/event delivery limits, dependency timeouts/fallbacks, safe observability, API contract compatibility and additive migration/rollback. It must never claim exactly-once messaging, global outbox coverage, cross-domain atomicity or full operational readiness without source/runtime evidence.

Order, payment/ledger, pre-order catalog/serviceability, dispatch/routing and inventory/fulfilment remain owned by their domain specialists. Server composition, auth/authorization, payments, order state, Prisma schema/migration and event-bus contract changes are approval-gated. Public Swiggy backend findings and Faltu-specific translation are recorded in [SWIGGY_BACKEND_PATTERNS.md](SWIGGY_BACKEND_PATTERNS.md).

## Product UI/UX and client engineering contracts

`mobile-ux-engineer` owns design reasoning and implementation for one native app surface at a time; it is not a generic visual-polish agent. It reconstructs actual behavior before proposing a redesign and distinguishes shipped UI from design targets. `frontend-web-engineer` owns implementation of one named Vite web app and consumes an agreed UX brief. `mobile-platform-engineer` owns Expo/native configuration and build integrity, not screens. `test-automation-engineer` owns test code and existing automation harnesses, not product features; QA remains independent. It must check the live token package at `packages/modules/web-tokens` (including the React Native export where relevant), while treating `docs/UI_UX_SYSTEM.md` as a design reference whose runtime status must be verified.

Its deliverable covers the user/task, current journey, information hierarchy, interaction rules, important loading/empty/error/offline/permission/payment states, token/component reuse, localization, accessibility, low-end-device behavior, tests and a measurable success criterion. Shared tokens/components are approval-gated. It must not clone competitor branding or introduce unsupported backend behavior.

For Swiggy UX evidence and Faltu-specific adaptations, see [SWIGGY_UI_UX_PATTERNS.md](SWIGGY_UI_UX_PATTERNS.md). Public design-system articles and the 2026 native-migration interview are dated snapshots, not evidence of private/current production internals.

## Verification and evidence

Use repository-supported Node/pnpm versions. Run `pnpm check:agents` to validate the exact 20-profile inventory, frontmatter, permission invariants, global external-directory denial and role-index synchronization. Its focused test is `pnpm test -- docs/scripts/check-agents.test.mjs`. Current root scripts include:
- `pnpm check:agents` for agent-policy validation.
- `pnpm check:monorepo` for workspace/API/env/docs checks.
- `pnpm verify` for full build, typecheck, tests, coverage, lint and repository gates.
- Focused package tests, DB/Redis integration suites, app-specific build/typecheck, Maestro and browser tests only when configured.

Record command, working directory, exit code and evidence. Separate static review, unit, integration, browser, emulator and physical-device testing. If CI exposes no job steps/logs, root cause is unknown. Never weaken a gate to claim success.

## OpenCode V2 configuration

Profiles use V2 Markdown frontmatter with `mode`, `steps` and ordered `permissions` rules (`action/resource/effect`). The last matching rule wins. Parent `subagent` permissions determine which children it can invoke; each child uses its own permission policy. The root `opencode.json` denies `external_directory` access globally, so agents cannot read or change files outside the repository workspace. Keep that boundary unless a security review explicitly approves a narrower exception. Check local CLI compatibility with `opencode --version` and discovery with `opencode debug agents`. The command may list built-in agents as well as repository agents; compare the 20 Faltu profile IDs separately.

Official references:
- [OpenCode V2 Agents](https://opencode.ai/docs/agents)
- [OpenCode V2 Permissions](https://opencode.ai/docs/permissions)

## Rollout checklist

- [ ] Run `pnpm check:agents` and `pnpm test -- docs/scripts/check-agents.test.mjs`.
- [ ] Run `opencode --version`; confirm V2 support.
- [ ] Run `opencode debug agents`; verify all 20 Faltu profile IDs are discoverable, `faltu-lead` is the only Faltu primary, no `README` pseudo-agent appears, and classify built-in agents separately.
- [ ] Test lead delegation to Serviceability, Order, Dispatch, Web Frontend, Mobile Platform and Test Automation using disposable tasks.
- [ ] Confirm Web Frontend cannot write mobile apps/tests; Mobile UX cannot write web apps/tests/Maestro; Mobile Platform cannot write app feature source; Test Automation cannot write feature code.
- [ ] Confirm a child cannot launch another subagent.
- [ ] Confirm financial/schema/state-machine/server-composition edits prompt for approval.
- [ ] Confirm secret-file reads are denied.
- [ ] Confirm no child writes overlap in the shared working directory.
- [ ] Run `pnpm check:monorepo`, focused module tests and `pnpm verify` locally.
- [ ] Verify no production secrets/data, live payment calls, push to default branch, merge or deployment were used.
