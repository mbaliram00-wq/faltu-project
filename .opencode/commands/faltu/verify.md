---
description: Verify a Faltu change against exact-head tests and release blockers
agent: faltu-lead
---

Verify this target at the exact current revision; do not modify product code:

$ARGUMENTS

Read AGENTS.md, relevant test instructions and current package scripts. Inspect git status, head SHA, target diff, affected packages/apps, CI configuration and acceptance criteria. Separate assertions from reproducible evidence. Delegate an independent review to qa-reliability if appropriate; specialist findings are not substitutes for command output.

Use risk-based checks:
- Static agent policy when agent files/config change: pnpm check:agents and pnpm check:agent-instructions.
- Scope-specific unit/contract/typecheck/lint/build tests using real current scripts.
- pnpm check:monorepo and pnpm verify when feasible. Root typecheck alone does not cover every app.
- pnpm test:integration only with TEST_DATABASE_URL pointed to a verified disposable test database and the repository guard intact.
- Browser, Maestro, emulator or physical Android checks only if the actual harness, app and target are available.
- For money/order/inventory/dispatch changes, test duplicate requests, retries, concurrent actions, rollback, cancellations and recovery.

If a command fails, capture exit code, relevant output and whether evidence points to a code defect, test gap or runner/infrastructure issue. Never substitute a generated test file, a green badge from a different SHA or an unstarted job for an executed passing test.

Return a gate matrix of PASS/FAIL/BLOCKED/NOT RUN with revision, command, environment, exit code and source of evidence. Identify residual P0/P1 risks and the minimum next action. Do not push, merge, deploy, weaken tests or change GitHub settings.
