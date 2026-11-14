# Faltu OpenCode agent directory

These Markdown files define OpenCode V2 project agents. The filename is the agent ID. Profiles use V2 frontmatter (`mode`, `steps`, and ordered `permissions` rules); do not mix them with V1's legacy `permission` object. Confirm the local CLI version with `opencode --version` and validate discovery with `opencode agent list`.

## Primary coordinator

- `faltu-lead`: sole coordinator; scopes one measurable outcome, selects the minimum necessary specialists, assigns non-overlapping writers, resolves ownership seams, reviews diffs, requires independent QA and reports only verified evidence. No blanket fan-out.

## Core engineering roles

- `product-architect` (read-only principal architect): reconstructs as-is architecture from source, owns architecture decision quality, models end-to-end flows and quality attributes, compares alternatives, defines migration/rollout/rollback and converts public Swiggy patterns into Faltu-sized modular-monolith designs. No code edits or shell commands.
- `backend-data-engineer` (Backend & Data): implements scoped shared backend/platform APIs, persistence, integrations and approved general modules. Enforces modular-monolith boundaries, Postgres/Prisma truth, Redis semantics, transactions/idempotency, event/retry safety, API/migration discipline, observability and measured performance; order, payments, serviceability, dispatch and fulfilment paths stay with their domain specialists.
- `mobile-ux-engineer` (Mobile Product UI/UX + implementation): owns user/task research, current-state mobile UX audit, interaction/visual design, localization/accessibility, low-end Android performance and implementation for one assigned Expo/React Native surface. Native build/config is a separate role; shared tokens/components require approval.
- `frontend-web-engineer` (Web Frontend): implements one assigned Vite web app/surface, including React/TypeScript UI, routing, session-safe API integration, responsive behavior, browser accessibility and app-level performance. Test files and shared contracts are separately owned.
- `mobile-platform-engineer` (Expo / Native Platform): owns app config, Expo config plugins, Android/iOS integration, permissions/entitlements, EAS build profiles, deep links, push and native build diagnostics. No screen UX, production signing or store submission.
- `test-automation-engineer` (Test Implementation): owns Vitest test code, deterministic synthetic fixtures, existing Maestro flows and E2E scripts. It does not edit feature code or self-certify; QA independently reviews.
- `qa-reliability`: independent verification of lifecycle, failure, marketplace and regression behavior.
- `security-reviewer` (read-only): authentication, authorization, tenant isolation, privacy, payments and supply chain.
- `devops-observability` (read-only): CI/CD, dependency resilience, latency budgets, monitoring, rollback and cost.

## Domain specialists — invoke on demand

- `serviceability-marketplace-engineer`: pre-order buyer discovery/sellability: restaurant menu representation and item availability, grocery catalogue/product representation, store eligibility, locality coverage and checkout promise. It owns catalog/search, not grocery stock counts/reservations. Restaurant menu availability and grocery inventory are distinct truth sources. The mounted serviceability check is in config, checkout enforcement is in cart/composition wiring, and dispatch/ETA/inventory integration requires approval. It must separate current geo/hour checks from target dynamic-capacity designs.
- `dispatch-routing-engineer`: rider pool, H3 candidate lookup, GPS freshness, assignment/offers, map matching, route and stage ETA, offline/stuck-delivery recovery.
- `order-lifecycle-engineer`: canonical commercial order graph, append-only OrderEvent history, idempotency, acceptance/timeout rules, proof gates and cancel/return recovery. Restaurant human acceptance and dark-store auto-accept/picking remain distinct; money, stock algorithms and rider matching stay with their owners.
- `commerce-fulfillment-engineer`: grocery stock counts/adjustments, reservation/release/consume, picking/substitution, packing, dark-store, supplier receiving and physical returns/restock; coordinates restaurant kitchen readiness through Order Lifecycle. Supplier receiving is not vendor onboarding/commercial approval.
- `payments-ledger-engineer`: UPI/COD/PSP, webhook trust, refunds, payout settlement, ledger and reconciliation. Financial code edits prompt for approval.
- `support-resolution-engineer`: buyer support cases, case transitions/messages, authoritative order timeline and support-role refund authorization gate. It cannot write order/payment/returns truth or buyer/partner/rider app UI.
- `localization-accessibility-reviewer` (read-only): audits actual per-app language coverage (English/Hindi plus approved Bihar-language targets such as Bhojpuri, Maithili and Urdu), screen-reader/keyboard access, localization quality and low-end Android behavior. It does not certify compliance or implement fixes.
- `analytics-experimentation-engineer`: decision-led, privacy-minimized event contracts, product/operations metric definitions, data-quality checks and marketplace experiments that account for shared rider/picker capacity and cohort interference.
- `data-migration-reviewer` (read-only): Prisma/PostgreSQL migrations, backfills, locking, compatibility and rollback.
- `rea-researcher` (read-only): authorized observable research and dated public architecture evidence; facts, inferences and unknowns separated.

## Domain ownership map

| Faltu boundary | Owning role | Existing code/docs to inspect |
|---|---|---|
| Shared backend/platform modules not owned below | Backend & Data | `apps/backend`, selected `packages/modules/*` |
| Pre-order catalog/search/serviceability | Serviceability & Marketplace | `catalog` for discovery; `config` for the mounted GeoHash/haversine + hours check; `cart`/composition root for quote/checkout revalidation; ETA/dispatch/inventory only through approved interfaces |
| Post-order rider matching/routing | Dispatch & Routing | `dispatch`, `eta`, `map-match` |
| Commercial order lifecycle | Order Lifecycle | `order`, state machine, OrderEvent, timeline |
| Stock/picking/packing/receiving/physical return | Commerce Fulfilment | `inventory`, `darkstore`, `supplier`, `returns` |
| Money and financial truth | Payments & Ledger | `payment`, `webhooks`, `payout-settlement` |
| Product/operational event quality | Analytics & Experimentation | `packages/analytics`, `event-bus` |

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

- The lead is the only coordinator. All subagents deny recursive subagent launches.
- Normal implementation uses one scoped implementation/domain owner followed by QA. Support-case implementation uses Support Resolution; refund execution still requires Payments & Ledger. Add Security, Migration Review, Architecture, DevOps or REA only when a concrete trigger exists.
- Default to at most two concurrent child sessions. Three is allowed only when the third is an independent read-only review with material risk reduction.
- Child sessions do not automatically receive separate Git worktrees. Assume a shared working directory; serialize code writes unless independent worktrees are explicitly created and verified.
- Use least-privilege role permissions. Financial, schema, auth, server-composition, order-state and infrastructure edits require approval as documented in each profile.
- Never access production secrets, production databases or real customer data. No default-branch push, force-push, merge, deployment or destructive migration without explicit human authorization.
- Every handoff includes goal, exact allowed paths, acceptance criteria, edge cases, test commands, evidence, risks and not-verified items.

## Research basis

The public-pattern adaptation is documented in [`docs/standards/SWIGGY_ARCHITECTURE_PATTERNS.md`](../../docs/standards/SWIGGY_ARCHITECTURE_PATTERNS.md). Public architecture sources are dated snapshots, not evidence of Swiggy's private current system. Faltu should adopt relevant patterns, not its microservice count or proprietary implementation.


## Static policy validation

The root `opencode.json` denies `external_directory` access for every agent. This prevents a profile from reading or changing files outside the repository workspace; web research still uses the explicitly granted web tools.

Before changing the roster or any profile permission, run:

```bash
pnpm check:agents
pnpm test -- docs/scripts/check-agents.test.mjs
opencode --version
opencode agent list
```

The static check enforces the expected 20-profile inventory, primary/subagent modes, positive step limits, secret-file protections, external-directory policy, the lead's explicit child allowlist, non-recursive subagents, push restrictions and synchronized role indexes. It does **not** prove local CLI discovery or runtime permission prompts; verify those with the OpenCode commands above and disposable delegation tests.
