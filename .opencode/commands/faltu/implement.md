---
description: Implement a scoped Faltu change with specialists, safe diffs and verifiable tests
agent: faltu-lead
---

Implement this bounded request using the existing Faltu specialist team:

$ARGUMENTS

Before editing, confirm repository/branch/head, working tree changes, AGENTS.md, dependency manifests, mounted API routes, composition-root contracts, Prisma schema, relevant callers and tests. Do not overwrite unrelated work. Resolve source-vs-document discrepancies against current code.

Define the task contract: expected user/business outcome, exact allowed paths, one writer per overlapping file set, non-goals, security/invariant constraints, measurable acceptance criteria and tests. Delegate to the narrowest owner, normally one implementer plus independent qa-reliability; involve security-reviewer, payments-ledger-engineer, order-lifecycle-engineer, commerce-fulfillment-engineer, data-migration-reviewer or mobile-platform-engineer only when their boundary is affected. Keep parallel writers disjoint.

Implement the minimum safe diff. Preserve the modular monolith, integer-paisa pricing, canonical order transitions and OrderEvent audit, payment idempotency, refund/reconciliation integrity, transactional inventory reservation and tenant/RBAC isolation. Do not infer provider success from accepted requests. Treat Swiggy observations as external benchmarks, not internal code.

Run targeted tests, then the relevant workspace/contract/static gates and pnpm verify when feasible. Integration tests require a verified disposable test DB and must honor the DB guard. Run actual app/device checks only if a configured device/emulator is available. Review the diff independently before declaring completion.

Never access production secrets or real PSP accounts. Do not reset/clean, install new tooling, change infrastructure, push, merge or deploy without explicit approval. End with changed files, acceptance PASS/FAIL/NOT TESTED, exact command/exit-code/revision evidence, residual risks and blockers. Never claim unexecuted tests passed.
