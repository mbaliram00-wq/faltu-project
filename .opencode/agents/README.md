# Faltu OpenCode agent directory

These Markdown files define OpenCode V2 project agents. The filename is the agent ID. Profiles use V2 frontmatter (`mode`, `steps`, and ordered `permissions` rules); do not mix them with V1's legacy `permission` object. Confirm the local CLI version with `opencode --version` and validate discovery with `opencode agent list`.

## Primary coordinator

- `faltu-lead`: owns task framing, role routing, integration, verification and final evidence. Invoke for multi-step repository work.

## Core engineering roles

- `product-architect` (read-only principal architect): reconstructs as-is architecture from source, owns architecture decision quality, models end-to-end flows and quality attributes, compares alternatives, defines migration/rollout/rollback and converts public Swiggy patterns into Faltu-sized modular-monolith designs. No code edits or shell commands.
- `backend-data-engineer` (Backend & Data): implements scoped shared backend/platform APIs, persistence, integrations and approved general modules. Enforces modular-monolith boundaries, Postgres/Prisma truth, Redis semantics, transactions/idempotency, event/retry safety, API/migration discipline, observability and measured performance; order, payments, serviceability, dispatch and fulfilment paths stay with their domain specialists.
- `mobile-ux-engineer` (Product UI/UX Designer + implementation): owns user/task research, current-state UX audit, interaction and visual design, accessibility/localization, low-end performance and implementation for one assigned mobile/web role-app surface. Shared tokens/components require approval.
- `qa-reliability`: independent verification of lifecycle, failure, marketplace and regression behavior.
- `security-reviewer` (read-only): authentication, authorization, tenant isolation, privacy, payments and supply chain.
- `devops-observability` (read-only): CI/CD, dependency resilience, latency budgets, monitoring, rollback and cost.

## Domain specialists — invoke on demand

- `serviceability-marketplace-engineer`: pre-order discovery/search, outlet and product eligibility, serviceability, demand/supply-aware promises and checkout revalidation.
- `dispatch-routing-engineer`: rider pool, H3 candidate lookup, GPS freshness, assignment/offers, map matching, route and stage ETA, offline/stuck-delivery recovery.
- `order-lifecycle-engineer`: canonical order state machine, timeline/events, idempotency, acceptance SLA, cancellation/return orchestration and composition-root integration.
- `commerce-fulfillment-engineer`: stock reservation, picking/substitution, packing, dark-store, supplier receiving and physical returns/restock.
- `payments-ledger-engineer`: UPI/COD/PSP, webhook trust, refunds, payout settlement, ledger and reconciliation. Financial code edits prompt for approval.
- `localization-accessibility-reviewer` (read-only): Hindi/Bhojpuri/Maithili, accessible interaction and low-end Android experience.
- `analytics-experimentation-engineer`: event taxonomy, funnel/ops metrics, ETA/serviceability scorecards and marketplace-safe experiments.
- `data-migration-reviewer` (read-only): Prisma/PostgreSQL migrations, backfills, locking, compatibility and rollback.
- `rea-researcher` (read-only): authorized observable research and dated public architecture evidence; facts, inferences and unknowns separated.

## Domain ownership map

| Faltu boundary | Owning role | Existing code/docs to inspect |
|---|---|---|
| Shared backend/platform modules not owned below | Backend & Data | `apps/backend`, selected `packages/modules/*` |
| Pre-order catalog/search/serviceability | Serviceability & Marketplace | `catalog`, store/city/location models, `eta` and dispatch signals via approved interfaces |
| Post-order rider matching/routing | Dispatch & Routing | `dispatch`, `eta`, `map-match` |
| Commercial order lifecycle | Order Lifecycle | `order`, state machine, OrderEvent, timeline |
| Stock/picking/packing/receiving/physical return | Commerce Fulfilment | `inventory`, `darkstore`, `supplier`, `returns` |
| Money and financial truth | Payments & Ledger | `payment`, `webhooks`, `payout-settlement` |
| Product/operational event quality | Analytics & Experimentation | `packages/analytics`, `event-bus` |

No specialist owns cross-domain integration alone: the monolith composition root wires dependencies. Preserve the modular-monolith rule that domain packages do not import sibling domain packages.

## Deliberately not separate agents

- Privacy/legal remains in Security; legal conclusions require qualified human review.
- Cloud cost remains in DevOps; code quality/static analysis remains in QA.
- Picker-only, rider-only, restaurant-only, support-only and admin-only agents are not justified yet. They are workflow assignments to Mobile UX and the matching backend/domain specialist.
- Do not create a separate ML-platform agent while Faltu has no verified production training/serving platform. Analytics and serviceability roles can evaluate simple decision baselines; create ML ownership only when data volume, model lifecycle and operational needs justify it.
- Do not create microservice, database-specific or vendor-specific agents that merely duplicate existing domain owners.

## Invocation and safety rules

- The lead is the only coordinator. All subagents deny recursive subagent launches.
- Normal implementation uses one domain owner followed by QA. Add Security, Migration Review, Architecture, DevOps or REA only when a concrete trigger exists.
- Default to at most two concurrent child sessions. Three is allowed only when the third is an independent read-only review with material risk reduction.
- Child sessions do not automatically receive separate Git worktrees. Assume a shared working directory; serialize code writes unless independent worktrees are explicitly created and verified.
- Use least-privilege role permissions. Financial, schema, auth, server-composition, order-state and infrastructure edits require approval as documented in each profile.
- Never access production secrets, production databases or real customer data. No default-branch push, force-push, merge, deployment or destructive migration without explicit human authorization.
- Every handoff includes goal, exact allowed paths, acceptance criteria, edge cases, test commands, evidence, risks and not-verified items.

## Research basis

The public-pattern adaptation is documented in [`docs/standards/SWIGGY_ARCHITECTURE_PATTERNS.md`](../../docs/standards/SWIGGY_ARCHITECTURE_PATTERNS.md). Public architecture sources are dated snapshots, not evidence of Swiggy's private current system. Faltu should adopt relevant patterns, not its microservice count or proprietary implementation.
