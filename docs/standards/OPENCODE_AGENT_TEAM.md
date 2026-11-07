**Status:** Partial

# Faltu OpenCode Agent Team — Architecture and Role Contracts

## Objective

Operate a small, auditable OpenCode V2 agent team for Faltu without duplicate responsibilities, unrestricted permissions, overlapping edits or unnecessary model spend. Faltu is limited to Bihar-first grocery/quick commerce and restaurant delivery.

## Team model

The team has one primary coordinator, seven core specialists and five on-demand specialists. Only the minimum roles needed for a task should run.

### Core delivery roles

| Agent | Mode | Authority | Invoke when |
|---|---|---|---|
| `faltu-lead` | Primary | Integrates and edits; sensitive paths ask; owns final evidence | Every multi-step repository task |
| `product-architect` | Subagent | Read-only | Ambiguous product/domain design, cross-module decisions |
| `backend-data-engineer` | Subagent | Backend/domain scope; sensitive paths ask | API, domain logic, persistence and backend defects |
| `mobile-ux-engineer` | Subagent | One assigned app/package | Mobile or role-web workflow |
| `qa-reliability` | Subagent | Review-only; test-file edits ask | Independent verification after implementation |
| `security-reviewer` | Subagent | Strictly read-only | Auth, permissions, tenant isolation, payments, PII, uploads, webhooks |
| `devops-observability` | Subagent | Read-only; dangerous operational commands denied | CI/CD, build, runtime, metrics, incidents, cost and rollback |
| `rea-researcher` | Subagent | Research only; web tools | Authorized observable product/competitor research |

### On-demand specialist bench

| Agent | Scope | Permission boundary | Trigger |
|---|---|---|---|
| `payments-ledger-engineer` | PSP/UPI/COD, payment intents, webhook trust, refunds, payout settlement, ledger and reconciliation | Payment-related code edits prompt for approval; no live money or PSP accounts | Financial flow, payment integrity or reconciliation task |
| `commerce-fulfillment-engineer` | Catalog, inventory reservations, dark-store, picking/substitution, supplier receiving, dispatch, ETA and returns | Edits limited to fulfilment packages; order/server/schema changes ask | Cross-role fulfilment or stock/dispatch workflow |
| `localization-accessibility-reviewer` | Hindi/Bhojpuri/Maithili readiness, screen-reader/keyboard/accessibility, low-end Android UX | Read-only | Localization or accessibility review; Mobile UX implements fixes |
| `analytics-experimentation-engineer` | Event taxonomy, analytics validation, funnel/retention/ops metrics and experiment design | Direct edits limited to analytics/event-bus; instrumentation call sites ask; no new vendor | Measurement design, event quality or experiment |
| `data-migration-reviewer` | Prisma/PostgreSQL schema and migration/backfill safety, locks, compatibility and rollback | Read-only; no shell/database access | Any schema, migration, backfill or index change |

### Responsibilities deliberately merged

- Privacy, personal data and legal-risk spotting stay in Security & Privacy. Legal interpretation and DPDP compliance sign-off require a qualified human, not an AI agent.
- Infrastructure/cloud cost review stays in DevOps & Observability.
- Formatting, static quality and test-quality review stay in QA & Reliability.
- Supplier is not a separate agent: supplier receiving belongs to fulfilment. Supplier UI work is assigned to Mobile UX only if the surface is in scope.
- Rider, restaurant partner, support, picker, dark-store and admin are workflow assignments to Mobile UX/Backend/Fulfilment, not separate agents. Separate role agents would duplicate shared implementation patterns.

## Delegation contract

Every child task must contain:
1. Goal and measurable user/business outcome.
2. Exact allowed paths/packages and explicit exclusions.
3. Current-state source files, callers and tests to inspect first.
4. Acceptance criteria, edge cases and failure states.
5. Security/data constraints and approvals required.
6. Required tests and exact verification commands.
7. Handoff: decisions, changed paths, evidence, risks, migration/rollback and unverified items.

The lead should reject vague tasks or split mixed concerns into bounded tasks. Child agents may not recursively invoke subagents.

## Orchestration and concurrency

- Normal delivery: one implementation agent, then QA. Add Security for sensitive surfaces and specialist bench roles only when their trigger applies.
- Default concurrency limit: two model-invoking child agents. A third read-only reviewer is permitted only for a material security/release risk and independent scope.
- One writer per overlapping file set. Never parallelize writers for Prisma schema/migrations, lockfiles/package manifests, OpenAPI/API contract, canonical order/payment state machines, shared components or app navigation primitives. Child agents share the project workspace unless isolated worktrees are explicitly created and verified.
- OpenCode subagents create child sessions with fresh context. This does **not** itself guarantee a separate Git branch or worktree. Assume the same working directory until a separate worktree is explicitly created and verified; otherwise serialize all edits.
- The lead verifies output against source, diffs, tests and CI. A child summary is not proof. QA does not self-certify, Security does not edit, and Migration Review does not execute DB commands.

## Faltu invariants

- Product scope: grocery/quick commerce and restaurant delivery only.
- Source code and executable tests are authoritative; stale memory or graph results are navigation aids only.
- Express modular-monolith boundaries remain intact: domain modules must not import sibling modules.
- Prisma/PostgreSQL is durable truth; Redis follows established keyspace/overlay conventions.
- Money is integer paisa; preserve canonical order state transitions.
- HTTP changes update OpenAPI, API.md and API contract matrix. Environment changes update .env.example and docs/ENV.md.
- Mobile work covers loading, empty, error, offline, retry, permission-denied and session-expired states, plus accessibility, localization readiness and low-end Android behavior.
- Never access production secrets, production databases or real customer data. Use guarded disposable test services only.
- Human approval is mandatory for auth/permission changes, payment/beneficiary changes, schema migrations/backfills, secrets, infra, feature-branch pushes, merge, release and deployment. Subagents cannot push. The lead may push only an approved feature branch after the owner explicitly approves the push; default-branch and force pushes are denied.

## MCP routing and guardrails

| MCP shown in the user's setup | Best-fit roles | Rules |
|---|---|---|
| `codebase-memory-mcp` | Lead, Architect, Backend, Fulfilment | Verify memory against current branch source |
| `code-review-graph` | Lead, Architect, Backend, QA | Dependency graph guides navigation; inspect actual call paths |
| `rea` | REA Research | Authorized observable flows only; no private data, bypass or proprietary copying |
| `maestro` | Mobile UX, QA, Localization/Accessibility | Use only with configured app/device and executable flows |
| `chrome-devtools` | Mobile UX, QA, Localization/Accessibility | Authorized local/staging browser surfaces only |
| `claude-mem` | Lead | Context can be stale; verify with repository source |
| `opencode_console` | Lead | Use actual console output; connection presence is not execution evidence |

MCP names are not hardwired into agent frontmatter because availability and exact tool registration vary by local OpenCode config. Check current-session tool discovery before invocation. Do not claim an MCP call occurred without its returned evidence.

## Workflow

```mermaid
flowchart TD
  Request["Task / Issue"] --> Lead["faltu-lead: inspect and scope"]
  Lead --> Decide{"Which specialist is needed?"}
  Decide --> Architect["Product Architect (if cross-domain)"]
  Decide --> Implementer["One scoped implementer"]
  Decide --> Specialist["On-demand specialist (if trigger matches)"]
  Architect --> Plan["Acceptance criteria + ownership map"]
  Plan --> Implementer
  Implementer --> QA["QA / Reliability independent verification"]
  Specialist --> Review["Specialist findings / constrained changes"]
  QA --> LeadReview["Lead inspects diff, tests and CI"]
  Review --> LeadReview
  LeadReview --> Human["Human approval for sensitive changes and merge"]
```

## Verification and evidence

Use repository-supported Node/pnpm versions. Current root scripts provide:
- `pnpm check:monorepo` for workspace/API/env/docs checks.
- `pnpm verify` for full typecheck, tests, coverage, lint, builds and repository gates.
- Focused package tests plus app-specific build/typecheck/Expo checks as relevant.

Record exact command, working directory, exit code and evidence. Separate static inspection, unit, integration, browser, emulator and physical-device checks. If CI has no steps/logs, report its cause as unknown. Do not weaken tests or claims.

## OpenCode configuration compatibility

These files use OpenCode V2 Markdown agent frontmatter with `mode`, `steps`, and ordered `permissions` rules (`action/resource/effect`). V2 documents child sessions, parent subagent allowlists and child-specific permission policies. Do not mix this with V1's legacy singular `permission` object. Verify local CLI compatibility before relying on the configuration.

Primary references:
- [OpenCode V2 Agents](https://opencode.ai/v2/docs/agents)
- [OpenCode V2 Permissions](https://opencode.ai/v2/docs/permissions)

## Rollout checklist

- [ ] Run `opencode --version` and confirm the CLI supports this V2 profile format.
- [ ] Run `opencode agent list`; verify 13 expected project roles are discovered.
- [ ] Test lead delegation to one read-only role and one bounded implementer on a disposable task.
- [ ] Confirm subagents cannot recursively launch children.
- [ ] Confirm sensitive edit prompts and denied commands behave as configured.
- [ ] Confirm separate Git worktrees are not assumed; test isolation only if manually configured.
- [ ] Run `pnpm check:monorepo`, focused package tests and `pnpm verify` locally.
- [ ] Confirm no production secrets/data are readable and no push/merge/deploy was performed.
