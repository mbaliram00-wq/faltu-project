**Status:** Partial

# Faltu OpenCode Agent Team

## Purpose

This document defines the project-native OpenCode agent team for the Faltu monorepo. The actual agent configurations are Markdown files under `.opencode/agents/`, loaded by OpenCode as primary/subagents. GitHub remains the durable record for issues, branches, pull requests and CI.

Faltu is a Bihar-first grocery/quick-commerce and restaurant-delivery platform only. Do not add dine-in, table booking, travel or unrelated services.

## Team and authority boundaries

| Agent | Mode | Authority | Primary responsibility |
|---|---|---|---|
| `faltu-lead` | Primary | Delegates, integrates, edits and reports | Task framing, orchestration, final diff review |
| `product-architect` | Subagent | Read-only | Product scope, architecture, domain boundaries, ADRs |
| `backend-data-engineer` | Subagent | Scoped implementation | Express modular monolith, Prisma/PostgreSQL, Redis, API contracts |
| `mobile-ux-engineer` | Subagent | Scoped implementation | One assigned Expo/role-web app and UX reliability |
| `qa-reliability` | Subagent | Verification; test edits by approval | Regression, failure paths, CI and release evidence |
| `security-reviewer` | Subagent | Read-only | Authentication, authorization, tenant isolation, privacy, payments |
| `devops-observability` | Subagent | Read-only by default | CI/CD, infra, telemetry, rollback, cost |
| `rea-researcher` | Subagent | Read-only | Authorized observable product/competitor research |

Only the lead coordinates. Specialist agents must not launch further agents. The lead delegates bounded tasks and integrates their results; it does not treat agent output as automatically correct.

## Standard task contract

Every delegation must contain:
1. Goal and user/business outcome.
2. Allowed scope and files/packages.
3. Explicit non-goals and safety constraints.
4. Acceptance criteria.
5. Relevant edge cases and failure states.
6. Required tests and verification commands.
7. Expected handoff: changed files, findings, evidence, risks and unverified items.

## Tool and MCP routing

Use MCP tools only if the active OpenCode runtime confirms they are connected and the action is authorized.

| Tool shown in the user's OpenCode setup | Appropriate role/use | Guardrail |
|---|---|---|
| `codebase-memory-mcp` | Lead, Architect, Backend: repository context and symbol navigation | Verify memory results against current source |
| `code-review-graph` | Lead, Architect, QA: dependency/call-graph impact | Treat graph as a navigation aid, not proof of behavior |
| `rea` | REA Research: observable product flow research | Authorized public/owned access only; no bypass or proprietary copying |
| `maestro` | Mobile and QA: configured mobile E2E | Requires actual device/emulator and test configuration |
| `chrome-devtools` | Mobile/Web and QA: browser runtime inspection | Only for authorized local/staging surfaces |
| `claude-mem` | Lead: retrieve prior project context when available | Memory may be stale; verify against repo |
| `opencode_console` | Lead: inspect OpenCode session/tool state | Never infer successful execution from console presence |

A screenshot showing a connected MCP does not prove it remains connected in a later session. Never claim a tool call happened unless its result is visible.

## Parallelism and change ownership

- Parallelize read-only research/reviews and independent app/package work.
- Serialize edits to shared files, Prisma schema/migrations, package manifests, API contracts, shared UI primitives, and order/payment state machines.
- One implementation owner per overlapping file set.
- QA verifies independently; Security and Product Architecture remain read-only.
- The lead inspects every diff and resolves conflicting recommendations before completion.

## Faltu engineering constraints

- Scope is grocery/quick commerce and restaurant delivery only.
- Code and tests are the source of truth. Inspect actual scripts, dependencies, callers and conventions before editing.
- Preserve Express modular-monolith boundaries; domain modules must not import sibling modules.
- Prisma/PostgreSQL is durable truth; Redis is used according to existing keyspace and overlay conventions.
- Money is integer paisa. Preserve the canonical order state machine.
- HTTP changes update OpenAPI, API.md and API contract matrix. Environment changes update .env.example and docs/ENV.md.
- New domain modules follow docs/modules/README.md.
- Mobile changes cover loading, empty, error, offline, retry, permission-denied and expired-session states where relevant. Account for accessibility, Hindi/Bhojpuri/Maithili readiness and low-end Android performance.
- Use only disposable test databases/services. Never access production secrets or production databases.
- No destructive migration, auth/permission/payment change, secret/infrastructure operation, push, merge, release or deployment without explicit owner approval.

## Verification and evidence

Use repository-supported Node and pnpm versions. The root scripts document `pnpm check:monorepo` for fast checks and `pnpm verify` for the full gate. Run focused tests plus app-specific typecheck/build/Expo checks as relevant.

Report:
- Exact command and exit code.
- Test count and failures from actual output.
- CI run URL/status and logs when available.
- Whether verification was static, unit, integration, browser, emulator or real-device.
- Explicit **not verified** labels for unavailable checks.

Do not guess why CI failed when logs/steps are unavailable. Do not weaken gates to get a pass.

## Security and review standards

Security findings require severity, exact file/line evidence, reachable attack path, preconditions, impact and minimal remediation. Distinguish confirmed vulnerabilities from plausible risks and unknowns. Security agent does not edit code or run live exploit tests.

## Operational limitation

OpenCode subagents are real child sessions created by the local OpenCode runtime; their availability, model, MCP access and concurrency depend on the user's local configuration. The repository stores their configuration but does not guarantee any provider, MCP server, device or model is connected. ChatGPT in a separate conversation cannot inspect local OpenCode session state unless the user shares it or connects an execution tool.
