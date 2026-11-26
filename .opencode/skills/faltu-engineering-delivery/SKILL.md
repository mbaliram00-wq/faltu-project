---
name: faltu-engineering-delivery
description: Use for Faltu feature changes, bug fixes, architecture audits and PR refinement that need a bounded owner contract, specialist delegation, change review and exact-revision verification.
---

# Faltu engineering delivery

This skill is a workflow, not a permission grant. Root AGENTS.md and the relevant .opencode/agents/*.md profile take precedence.

## Discover before editing

1. Verify GitHub/local access, branch/head SHA and existing diff; preserve unrelated user work. Do not edit master, force-push or rewrite history.
2. Inspect applicable root/nested instructions, package manifests and scripts, dependencies, route mounts, actual server composition, affected callers, Prisma schema/migrations and tests.
3. Read docs/IMPLEMENTATION_STATUS.md, module docs, ADRs and API contracts, but prefer actual code and executed evidence when they disagree.
4. Classify each capability as implemented, partial, prototype, planned or absent. An existing file, screen or PR is not evidence of production readiness.

## Source-backed implementation map

For domain work, prefer concrete entry points over broad target diagrams in `docs/ARCHITECTURE.md`:

- Backend HTTP composition and cross-domain injection: `apps/backend/monolith/src/server.ts`; WebSocket authorization: `apps/backend/ws-gateway/src/authorization.ts`.
- Inventory operations: `packages/modules/inventory/src/service.ts`; canonical order states/history: `packages/modules/order/src/state-machine.ts` and `repository.ts`.
- Pre-order quote and checkout: `packages/modules/cart/src/routes.ts`; payment and inbound callbacks: `packages/modules/payment/src/routes.ts`; rider assignment: `packages/modules/dispatch/src/service.ts`.
- Durable schema: `packages/db/prisma/schema.prisma` and migrations; app scripts and implementations: `apps/*/package.json`.
- Use `docs/IMPLEMENTATION_STATUS.md` as an index and inspect code at the exact head. Old reports may describe past commits, locked devices, planned infrastructure or historical PSP behavior.

## Bounded task contract

| Field | Required content |
| --- | --- |
| Outcome | User or operator problem and measurable KPI |
| Owner | One accountable specialist; required independent reviewers |
| Paths | Allowed files, approval-gated seams and exclusions |
| Constraints | Monolith, money/order/stock/privacy and product scope |
| Acceptance | Observable success, negative and recovery cases |
| Test | Exact scripts and guarded dependencies available |
| Done | Reviewed diff, exact SHA evidence, rollback and blockers |

The faltu-lead coordinates only necessary specialists. Assign non-overlapping writers; parallelize independent modules, not a shared server.ts, schema, mixed cart/returns or auth boundary. Secure approval for cross-domain changes.

## Implement and integrate

- Preserve the Express/TypeScript modular monolith and injected domain boundaries. Do not import sibling domain modules or add infrastructure without an evidence-based cost/benefit decision.
- Preserve integer-paisa money, the canonical order graph, inventory consistency, store isolation and durable audit events. Load faltu-commerce-integrity when those seams change.
- Ship the smallest reversible change. Include tests, loading/failure recovery and current API/data contract updates where needed.
- Review the whole diff and request independent QA/security review proportional to impact.

## Evidence and handoff

Run focused commands and relevant existing gates only after verifying they exist in package.json. Use disposable guarded databases, never live PSP/payment/dispatch systems. Report command, environment, exact head SHA, exit code and result as PASS, FAIL, BLOCKED or NOT RUN. A GitHub-only review is not a local build, CI pass or physical-device test.

Handoff: outcome, owner/paths, changes, behavior before/after, negative tests, migration and rollback, measured cost/UX impact, unresolved risks and verification blockers. Do not merge, release or change protection settings without authorization.
