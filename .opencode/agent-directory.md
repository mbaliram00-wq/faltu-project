# Faltu OpenCode agent directory and routing index

Executable agent profiles live only in the sibling `agents/` directory. This file is a human-readable roster and routing index; it is deliberately outside that directory so OpenCode cannot load it as an agent. The filename of each profile is its agent ID. Profiles use V2 frontmatter (`mode`, `steps`, and ordered `permissions` rules); do not mix them with V1's legacy `permission` object.

## Source of truth

- Root [`AGENTS.md`](../AGENTS.md) defines repository-wide engineering invariants, safety rules and instruction precedence.
- Each profile's frontmatter is the executable source of truth for that agent's OpenCode mode, step limit and ordered permissions. Its body defines the scoped role contract and required evidence.
- This file is the human-readable routing index, not an executable profile or a second permission policy. Keep it outside `.opencode/agents/`; OpenCode discovers Markdown files placed in that profile directory. Permission summaries in other documents are explanatory only and must not override profile frontmatter.
- Keep the root guide, this index and [`docs/standards/OPENCODE_AGENT_TEAM.md`](../docs/standards/OPENCODE_AGENT_TEAM.md) synchronized when adding, renaming or removing an agent.

Run `pnpm check:agent-instructions` to validate profile inventory and static least-privilege conventions. This check does not load OpenCode or prove runtime permission behavior. For each supported local CLI version, also run `opencode --version`, `opencode debug agents` and allow/ask/deny probes in a disposable repository or worktree.

## Reusable Faltu engineering skills

The task-specific OpenCode skills live in [`.opencode/skills/`](skills/), separate from executable agent profiles. OpenCode discovers them by filename/ID and loads a skill on demand. These are workflows, **not** permission overrides or additional agents. The agent's V2 profile and root AGENTS.md remain authoritative.

| Skill ID | When to load | Accountable roles |
| --- | --- | --- |
| `faltu-engineering-delivery` | Bounded feature/bug/PR work, integration and scoped engineering audits | `faltu-lead`, owner specialist, `product-architect` |
| `faltu-commerce-integrity` | Checkout, serviceability/stock, order state, dispatch, payments, refund or settlement seams | Commerce domain owners with Backend, QA and Payments review as applicable |
| `faltu-ux-acceptance` | Mobile/web buyer, partner, picker, rider and staff journeys and release states | `mobile-ux-engineer`, `frontend-web-engineer`, `mobile-platform-engineer`, QA |
| `faltu-verification-evidence` | PR verification, CI runner triage, security review, incident checks and release gates | `qa-reliability`, `security-reviewer`, `devops-observability`, Test Automation |
| `faltu-rea-observation` | Explicitly approved competitor-product study with dated, versioned evidence | `rea-researcher` and `product-architect` |

Discoverability is not proof the local OpenCode client loaded these skills. Validate with an installed client's skill listing and load action, and the repo check `pnpm check:agents`. Do not activate REA or claim device/test access merely because a skill exists.

## Remote engineering agent (not an OpenCode profile)

`chatgpt-remote` is registered in [`docs/standards/AI_AGENT_OPERATIONS.md`](../docs/standards/AI_AGENT_OPERATIONS.md) as an authorized remote coordinator that works through the owner's GitHub connection. It has no profile in `agents/`, cannot be launched as a child session and does not replace `faltu-lead`'s coordination authority. Do not create a profile for it.

## Primary coordinator

- `faltu-lead`: sole OpenCode coordinator; scopes one measurable outcome, selects the minimum necessary specialists, assigns non-overlapping writers, resolves ownership seams, reviews diffs, requires independent QA and reports only verified evidence. Its catch-all edit rule is approval-gated; it is not a bypass around domain owners. No blanket fan-out.

## Core engineering roles

- `product-architect` (read-only principal architect and architecture auditor): reconstructs as-is architecture from source, audits mounted dependency injection, cross-domain ownership, money/order/stock invariants and release evidence; models flows and quality attributes, compares alternatives, defines migration/rollout/rollback and translates public Swiggy patterns into Faltu-sized modular-monolith designs. Produce dated, SHA-pinned P0–P3 audit findings with owner/test handoffs. No code edits or shell commands.
- `backend-data-engineer` (Backend & Data): owns shared backend/platform APIs, persistence, `packages/api-client`, `packages/types`, non-sensitive `packages/utils`, `packages/ai-gateway`, and outbound partner webhook delivery in `packages/modules/webhooks`. Auth primitives, config serviceability, mixed cart/checkout policy, returns, event-bus contracts, order/payment paths and schema integration remain approval-gated or with their domain owners.
- `mobile-ux-engineer` (Product UI/UX Designer + implementation): owns user/task research, current-state UX audit, interaction and visual design, accessibility/localization, low-end performance and implementation for one assigned mobile/web role-app surface. Shared tokens/components require approval.
- `frontend-web-engineer` (Web Frontend): implements one assigned Vite web app/surface, including React/TypeScript UI, routing, session-safe API integration, responsive behavior, browser accessibility and app-level performance. Test files and shared contracts are separately owned.
- `mobile-platform-engineer` (Expo / Native Platform): owns app config, Expo config plugins, Android/iOS integration, permissions/entitlements, EAS build profiles, deep links, push and native build diagnostics. No screen UX, production signing or store submission.
- `test-automation-engineer` (Test Implementation): owns Vitest test code, deterministic synthetic fixtures, existing Maestro flows and E2E scripts. It does not edit feature code or self-certify; QA independently reviews.
- `qa-reliability`: independent verification of lifecycle, failure, marketplace and regression behavior.
- `security-reviewer` (read-only): authentication, authorization, tenant isolation, privacy, payments and supply chain.
- `devops-observability` (read-only): CI/CD, dependency resilience, latency budgets, monitoring, rollback and cost.

## Domain specialists — invoke on demand

- `serviceability-marketplace-engineer`: pre-order buyer discovery/sellability: restaurant menu representation and item availability, grocery catalogue/product representation, store eligibility, locality coverage and delivery promise. It owns catalog/search and the `config` serviceability package, not grocery stock counts/reservations. Restaurant menu availability and grocery inventory are distinct truth sources. Checkout enforcement is in cart/composition wiring; the mixed `cart` quote/checkout package remains approval-gated with Backend & Data coordination. Dispatch/ETA/inventory integration requires approval. It must separate current geo/hour checks from target dynamic-capacity designs.
- `dispatch-routing-engineer`: rider pool, H3 candidate lookup, GPS freshness, assignment/offers, map matching, route and stage ETA, offline/stuck-delivery recovery.
- `order-lifecycle-engineer`: canonical commercial order graph, append-only OrderEvent history, idempotency, acceptance/timeout rules, proof gates, return eligibility/resolution and proposed partial-refund amounts. It is the accountable commercial returns owner; `returns/src/service.ts` remains approval-gated and needs Payments review of financial validation/execution plus Fulfilment review of physical restock effects. Restaurant human acceptance and dark-store auto-accept/picking remain distinct; PSP money movement, stock algorithms and rider matching stay with their owners.
- `commerce-fulfillment-engineer`: grocery stock counts/adjustments, reservation/release/consume, picking/substitution, packing, dark-store, supplier receiving and physical return inspection/disposition/restock; coordinates restaurant kitchen readiness through Order Lifecycle. Supplier receiving is not vendor onboarding/commercial approval. It does not own commercial return transitions, refund policy or financial execution; returns package edits ask for coordinated approval.
- `payments-ledger-engineer`: UPI/COD/PSP, inbound PSP callback trust, refunds, payout settlement, ledger and reconciliation. It does not own outbound partner webhook delivery in `packages/modules/webhooks`; financial and mixed returns edits prompt for approval.
- `support-resolution-engineer`: buyer support cases, case transitions/messages, authoritative order timeline and support-role refund authorization gate. It cannot write order/payment/returns truth or buyer/partner/rider app UI.
- `localization-accessibility-reviewer` (read-only): audits actual per-app language coverage (English/Hindi plus approved Bihar-language targets such as Bhojpuri, Maithili and Urdu), screen-reader/keyboard access, localization quality and low-end Android behavior. It does not certify compliance or implement fixes.
- `analytics-experimentation-engineer`: decision-led, privacy-minimized event contracts, product/operations metric definitions, data-quality checks and marketplace experiments that account for shared rider/picker capacity and cohort interference.
- `data-migration-reviewer` (read-only): Prisma/PostgreSQL migrations, backfills, locking, compatibility and rollback.
- `rea-researcher` (read-only): authorized observable research and dated public architecture evidence; facts, inferences and unknowns separated.

## Domain ownership map

| Faltu boundary | Owning role | Existing code/docs to inspect |
|---|---|---|
| Shared backend/platform APIs and adapters | Backend & Data | `apps/backend`, `packages/db/src`, `api-client`, `types`, non-sensitive `utils`, `ai-gateway` |
| Outbound partner webhook delivery | Backend & Data | `packages/modules/webhooks`; inbound PSP callbacks remain in the payment flow |
| Pre-order catalog/search/serviceability | Serviceability & Marketplace | `catalog` and `config`; `cart`/checkout is a mixed approval-gated seam; ETA/dispatch/inventory only through approved interfaces |
| Post-order rider matching/routing | Dispatch & Routing | `dispatch`, `eta`, `map-match` |
| Commercial order lifecycle and return orchestration | Order Lifecycle | `order`, state machine, OrderEvent, timeline, returns (mixed service file gated) |
| Stock/picking/packing/receiving/physical return | Commerce Fulfilment | `inventory`, `darkstore`, `supplier`, physical returns interface; shared returns service requires approval |
| Money and financial truth | Payments & Ledger | `payment`, `payout-settlement`, PSP callbacks/refunds; not outbound partner webhook delivery |
| Shared event transport | Backend & Data (accountable platform owner) | `event-bus` remains approval-gated; Order and Analytics own their event semantics |
| Product/operational event quality | Analytics & Experimentation | `packages/analytics`, event taxonomy/metrics and derived event meaning |

No specialist owns cross-domain integration alone: the monolith composition root wires dependencies. Preserve the modular-monolith rule that domain packages do not import sibling domain packages.

## Deliberately not separate agents

- No standalone merchant/restaurant onboarding or compliance agent yet: the merchant-onboarding portal is documented as missing, and `rider-onboarding` is not imported by the current backend composition. Do not infer live onboarding/KYC from roadmap entries or package presence. Route domain design through Product Architect, then bounded Backend & Data implementation with Security/Migration Review as required. Revisit a dedicated role only after a durable module, stable contracts and recurring ownership workload exist.
- No separate catalogue-operations agent: Serviceability & Marketplace owns catalogue representation/search and pre-order sellability; Commerce Fulfilment owns grocery stock and supplier receiving. Prevent competing writers for one availability truth.

- Privacy/legal remains in Security; legal conclusions require qualified human review.
- Cloud cost remains in DevOps; release infrastructure stays with Mobile Platform/DevOps; independent code quality/static analysis remains in QA.
- Picker-only, rider-only, restaurant-only and admin-only agents are not justified yet. They are app/workflow assignments to Mobile UX (native), Web Frontend (browser) and the matching backend/domain specialist. Support is a distinct backend domain because the repository has a mounted support module with case lifecycle, timeline and refund-authorization behavior.
- Do not create a separate ML-platform agent while Faltu has no verified production training/serving platform. Analytics and serviceability roles can evaluate simple decision baselines; create ML ownership only when data volume, model lifecycle and operational needs justify it.
- Do not create microservice, database-specific or vendor-specific agents that merely duplicate existing domain owners.

## Invocation and safety rules

- The lead (`faltu-lead`) is the only OpenCode coordinator. A registered remote coordinator (`chatgpt-remote`) works through GitHub and cannot launch child sessions. All subagents deny recursive subagent launches.
- Normal implementation uses one scoped implementation/domain owner followed by QA. Support-case implementation uses Support Resolution; refund execution still requires Payments & Ledger. Add Security, Migration Review, Architecture, DevOps or REA only when a concrete trigger exists.
- Default to at most two concurrent child sessions. Three is allowed only when the third is an independent read-only review with material risk reduction.
- Child sessions do not automatically receive separate Git worktrees. Assume a shared working directory; serialize code writes unless independent worktrees are explicitly created and verified.
- Use least-privilege role permissions. Financial, schema, auth, server-composition, order-state and infrastructure edits require approval as documented in each profile.
- Never access production secrets, production databases or real customer data. No default-branch push, force-push, merge, deployment or destructive migration without explicit human authorization.
- Every handoff includes goal, exact allowed paths, acceptance criteria, edge cases, test commands, evidence, risks and not-verified items.

## Research basis

The public-pattern adaptation is documented in [`docs/standards/SWIGGY_ARCHITECTURE_PATTERNS.md`](../docs/standards/SWIGGY_ARCHITECTURE_PATTERNS.md). Public architecture sources are dated snapshots, not evidence of Swiggy's private current system. Faltu should adopt relevant patterns, not its microservice count or proprietary implementation.


## Static policy validation

The root `opencode.json` denies `external_directory` access for every agent. This prevents a profile from reading or changing files outside the repository workspace; web research still uses the explicitly granted web tools.

Before changing the roster or any profile permission, run:

```bash
pnpm check:agents
pnpm test -- docs/scripts/check-agents.test.mjs
opencode --version
opencode debug agents
```

The static check enforces the expected 20-profile inventory, primary/subagent modes, positive step limits, secret-file protections, external-directory policy, the lead's explicit child allowlist, non-recursive subagents, push restrictions and synchronized role indexes. It does **not** prove local CLI discovery or runtime permission prompts; verify those with the OpenCode commands above and disposable delegation tests.
