---
name: faltu-engineering-workflow
description: "Use for Faltu engineering tasks: repository audits, implementation, PR integration, specialist-agent delegation, UI/UX polish, REA-based Swiggy research, reliability/security reviews and release readiness. Follow code-backed ownership, risk gates and verifiable tests."
---

# Faltu Engineering Workflow

Use this skill only for [Faltu](https://github.com/mbaliram00-wq/faltu-project). It is an **execution workflow**, not a new agent, MCP connection, permission grant or replacement for repository instructions. Prefer the smallest necessary group of existing specialists; do not spawn the entire team for one issue.

## Source of authority and preflight

1. Verify GitHub or local checkout access. Record repository, current branch, exact HEAD SHA, uncommitted changes, PR overlap and whether execution is GitHub-only or local.
2. Read root `AGENTS.md`, relevant nested instructions, `.opencode/agent-directory.md`, `docs/standards/AI_AGENT_OPERATIONS.md`, `docs/IMPLEMENTATION_STATUS.md`, and the target module's dependencies, mounted routes, Prisma schemas/migrations, callers and tests.
3. Treat runtime wiring and current source as truth. Docs, existing test files and PR descriptions are **not** evidence of shipped behavior or passing tests.
4. Scope **only** grocery/quick commerce and restaurant delivery in Bihar. Never add dine-in, reservations, travel or other services. Reject feature bloat and unmeasured delivery promises.

## Ownership and specialist delegation

Use `faltu-lead` as the accountable coordinator only when its profile is available. Read each specialist's actual `.opencode/agents/<id>.md` permission rules before delegation; the following are routing hints, never permission overrides:

| Work | Accountable specialist |
| --- | --- |
| Architecture and cross-domain design | `product-architect` (read-only) |
| Buyer/mobile UI and low-end Android UX | `mobile-ux-engineer` |
| Native build, Android/Expo configuration | `mobile-platform-engineer` |
| Web surfaces | `frontend-web-engineer` |
| Shared backend, data, auth seams | `backend-data-engineer` |
| Serviceability, discovery and catalog | `serviceability-marketplace-engineer` |
| Order states, retries and commercial returns | `order-lifecycle-engineer` |
| Grocery stock/reservation and picking | `commerce-fulfillment-engineer` |
| Rider assignment, routing and stage ETA | `dispatch-routing-engineer` |
| Payment, COD, refunds and ledger | `payments-ledger-engineer` |
| Test design / independent reliability assessment | `test-automation-engineer`, `qa-reliability` |
| Security and release operations | `security-reviewer`, `devops-observability` |
| Swiggy evidence and comparative research | `rea-researcher` (read-only) |

For each bounded work package specify objective, responsible owner, allowed files, dependencies, invariants, acceptance criteria and tests. Delegate parallel work only when files and domain ownership do not conflict. Shared or approval-gated paths require the approvals specified in `AGENTS.md`; agents cannot grant themselves access. If a named agent/tool is absent, say so and do not simulate its execution.

## Preserve business invariants

- Keep the Express/TypeScript **modular monolith**, domain boundaries and composition-root injection. Do not invent services, tables, routes, APIs or dependencies.
- Money stays integer **paisa**; guard authenticated tenant ownership, idempotency, financial reconciliation and webhook replay.
- Keep order transitions and `OrderEvent` semantics on the canonical state-machine path. Protect inventory reservation/release/consume and concurrent last-unit purchases.
- Keep restaurant preparation/menu availability separate from grocery stock/picking. Dispatch acceptance must be race-safe. Check compensation, timeouts, retry and crash recovery.
- Optimize contribution margin, reliability, security, operating cost and UX before adding complexity.

## REA and market trends — conditional, evidence-based

1. Read `docs/research/REA_HARNESS.md` **before** touching REA. It is default-off. Verify permission, supported Node version, MCP handshake/tool discovery and an owned-target smoke test. No setup or REA analysis is presumed to have run.
2. Study only authorized, observable Swiggy buyer, restaurant, dark-store and rider flows: search, serviceability, checkout, tracking, dispatch, refunds, offline and failure recovery. Do not bypass protections or extract credentials, private APIs, proprietary code or branding.
3. Record source, observation date, app/build version, reproducible steps, evidence ID/hash when available and limitations. Label each claim **Observed**, **Publicly documented**, **Inferred** or **Unknown**. Prior research is a dated snapshot, not a live result.
4. Research relevant Indian commerce, UX, AI and mobile changes with dated citations. Propose **Adopt / Test / Ignore** with Faltu-specific expected KPI, cost, risk and reversible experiment. Do not copy competitors blindly.

## Implement and verify

1. Produce a minimal implementation plan. Trace all affected roles, data ownership, prices, order transitions, stock, dispatch and failure states. For UX cover loading, empty, error, offline, permission, retry, accessibility, localization and low-end Android.
2. Implement in an isolated feature branch. Review the full diff for scope creep, data leakage, API/schema changes, test gaps and conflicts with open PRs.
3. Run focused tests, negative cases, replay/concurrency tests, app-specific checks and database integration **only against a guarded disposable test database**. Check scripts before running them. When supported, run `pnpm check:agents`, `pnpm check:agent-instructions`, `pnpm check:monorepo` and `pnpm verify`.
4. Check actual CI job steps/logs and required device acceptance when applicable. Never infer passing CI from job names, authored tests or a GitHub-only review. Do not merge unverified PRs or claim physical Android, REA or runtime tests passed without receipts.

## Completion contract

Report exact branch/HEAD, agent profiles **actually invoked**, files changed, verified evidence with commands and exit codes, CI/device results, open risks, blockers, rollback steps and next prioritized action. Explicitly mark **not executed** or **unknown** items. Escalate production-money changes and unverified release gates instead of bypassing them.
