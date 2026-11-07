**Status:** Partial

# Faltu OpenCode Agent Team — Role Contracts

## Objective

Use a small, accountable set of OpenCode subagents to improve Faltu engineering throughput without creating overlapping edits, excess model spend or false verification claims. Faltu is restricted to grocery/quick commerce and restaurant delivery.

## Team and decision rights

| Role | Mode | Can edit | Must not |
|---|---|---:|---|
| `faltu-lead` | Primary | Yes; integration owner | Delegate vague work; accept unverified summaries |
| `product-architect` | Subagent | No | Implement code or invent current architecture |
| `backend-data-engineer` | Subagent | Assigned backend paths | Change auth/payment/schema without owner approval |
| `mobile-ux-engineer` | Subagent | One assigned app/package | Expand to multiple apps or fabricate backend capability |
| `qa-reliability` | Subagent | Ask before test edits | Modify feature code or self-certify implementation |
| `security-reviewer` | Subagent | No | Access secrets, production or run live exploits |
| `devops-observability` | Subagent | No by default | Deploy, access production or change cloud resources |
| `rea-researcher` | Subagent | No | Bypass restrictions or infer competitor internals |

The lead delegates only the minimum useful roles. Normal delivery is one implementer, then QA; add Security for sensitive surfaces, Architecture for cross-domain decisions, DevOps for operational changes, and REA only for research tasks.

## Mandatory delegation brief

Every child task must state:
1. Goal and measurable user/business outcome.
2. Exact allowed directories/files and explicit exclusions.
3. Current-state files/call paths to inspect first.
4. Acceptance criteria and relevant failure/edge cases.
5. Security/data constraints and approvals required.
6. Test commands and expected evidence.
7. Handoff format: files, decisions, results, risks and unknowns.

Reject a task that is too broad or mixes independent concerns. The lead must split it before dispatch.

## Parallel execution rules

Parallelize read-only research/review and independent app/package work. Never allow concurrent writers on:
- Prisma schema, migration history or database seed scripts.
- package manifests, lockfiles, workspace config.
- OpenAPI/API contract and shared API-client types.
- Order/payment state machines and shared domain primitives.
- Shared design tokens/components or root build/CI configuration.

Assign one writer for each overlapping file set. Require a handoff before another agent edits those paths. Child agents do not spawn further agents.

## Evidence and quality gates

- Code/tests are authoritative; memory indexes and dependency graphs only guide navigation.
- Confirm tool/MCP connectivity during the actual session. A configured MCP name does not prove the server is healthy.
- Record exact command, working directory, exit code and relevant output. Separate static inspection, unit, integration, browser, emulator and physical-device testing.
- QA independently checks acceptance criteria and negative paths; compile success alone is insufficient.
- Security findings require severity, exact file/line, reachable path, preconditions and impact. Distinguish confirmed issues from hypotheses.
- REA research labels observed facts, inferences and unknowns, with sources and dates.
- If CI has no logs/steps, report the cause as unknown.
- Never access production secrets, production databases or real customer information.
- No push, merge, auto-merge, deployment, destructive migration or sensitive auth/payment/permission change without explicit owner approval.

## MCP routing

| MCP | Appropriate use | Validation |
|---|---|---|
| `codebase-memory-mcp` | Repository context and symbol lookup | Verify memory against source at current branch |
| `code-review-graph` | Dependency and call-graph impact | Confirm key edges by reading source |
| `rea` | Authorized observable commerce-flow research | Cite observations; do not infer internals |
| `maestro` | Configured mobile E2E | Verify device, app build and test suite are available |
| `chrome-devtools` | Local/staging browser debugging | Use authorized surfaces only |
| `claude-mem` | Prior project context | Treat as potentially stale |
| `opencode_console` | OpenCode session/tool diagnostics | Use observed session output only |

## Final lead report

Report the task outcome, child agents actually invoked, changed files, decisions, tests/commands with exit codes, CI evidence, security findings, rollout/rollback, remaining risks and explicit not-tested items.
