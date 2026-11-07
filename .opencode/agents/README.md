# Faltu OpenCode agent directory

These Markdown files define OpenCode V2 project agents. The filename is the agent ID. The profiles use V2 frontmatter (`mode`, `steps`, and ordered `permissions` rules); do not mix them with V1's legacy `permission` object. Confirm the local CLI version with `opencode --version` and validate discovery with `opencode agent list`.

## Primary coordinator

- `faltu-lead`: owns task framing, specialist routing, integration, verification and the final report. Invoke this role for multi-step repository work.

## Core delivery specialists

- `product-architect` (read-only): requirements, product scope, domain boundaries, architecture and ADRs.
- `backend-data-engineer`: general backend/domain/data implementation; payment, payout, webhook and Prisma changes require approval.
- `mobile-ux-engineer`: one explicitly assigned Expo/role-web surface; handles buyer, partner, rider and staff workflows.
- `qa-reliability`: independent test design, regression and release evidence; test edits require approval.
- `security-reviewer` (read-only): authentication, authorization, tenant isolation, privacy, payments and supply chain.
- `devops-observability` (read-only): CI/CD, infrastructure, reliability, observability, rollback and cost.

## On-demand specialist bench

Invoke only when the work directly matches the trigger. They are not a default fan-out group.

- `payments-ledger-engineer`: PSP/UPI/COD, payment intents, webhook trust, refunds, payouts, ledger and reconciliation. All edits prompt for approval.
- `commerce-fulfillment-engineer`: catalog availability, inventory reservation, dark-store picking, supplier receiving, dispatch, ETA and returns.
- `localization-accessibility-reviewer` (read-only): Hindi/Bhojpuri/Maithili readiness, accessible interaction and low-end Android experience.
- `analytics-experimentation-engineer`: event taxonomy, analytics contracts, funnels, operational metrics and experiments; no new tracking vendor.
- `data-migration-reviewer` (read-only): migration/backfill compatibility, locking, data safety, rollout and rollback.
- `rea-researcher` (read-only): authorized observable commerce research; facts, inferences and unknowns separated.

## Deliberately not separate agents

- Privacy/legal review remains within Security & Privacy; obtain qualified human/legal review for legal conclusions.
- Cloud cost remains within DevOps & Observability.
- Code quality/static analysis remains within QA & Reliability.
- Supplier-only, rider-only, restaurant-only and support-only agents are not justified yet; assign one app/workflow to Mobile UX or the relevant domain specialist.
- Do not add specialist profiles without evidence of a recurring, distinct responsibility and a clear permission boundary.

## Rules

- The lead is the only coordinator. All subagents explicitly deny recursive subagent launches.
- Normal work: one implementation specialist and QA. Add Security, Architecture, Migration Review, Payments, Fulfilment, Localization/Accessibility, Analytics, DevOps or REA only when risk/scope triggers it.
- Default to at most two concurrent subagents. Parallelize read-only review or genuinely independent tasks only.
- OpenCode child sessions are not automatic Git worktrees. Assume the same working directory until isolated worktrees are explicitly created and verified. Otherwise serialize writes.
- Never access production secrets, production databases or real customer data. No push, merge, deployment or destructive migration without explicit owner approval.
- Every handoff must include goal, exact allowed paths, acceptance criteria, edge cases, test commands and evidence.
