**Status:** Partial

# Faltu ChatGPT Engineering Team

## Purpose

Define a practical specialist operating model for ChatGPT-assisted engineering in the Faltu monorepo. GitHub is the durable record for plans, issues, branches, pull requests and CI. ChatGPT coordinates work in the active conversation, applies specialist review lenses and reports evidence. Repository files describe role profiles and quality gates; they do not instantiate persistent or autonomous ChatGPT agents.

Faltu remains a Bihar-first product for grocery/quick commerce and restaurant delivery only. Do not add dine-in, table booking, travel or unrelated services.

## Team structure

| Specialist | Responsibility | Required outputs |
|---|---|---|
| Product & Architecture Lead | Scope, user outcomes, domain boundaries, architecture, ADRs and sequencing | Acceptance criteria, affected modules, trade-offs, risks and rollback |
| Backend & Data Engineer | Express modular monolith, domain modules, Prisma/PostgreSQL, Redis and API contracts | Code-grounded implementation, focused backend tests and contract updates |
| Mobile & UX Engineer | One assigned Expo role app/shared mobile package | Role-specific UX, accessibility, localization and device-aware behavior |
| QA & Reliability Engineer | Acceptance criteria, regression testing, CI and recovery behavior | Pass/fail/not-tested matrix, exact commands/results and risks |
| Security & Privacy Reviewer | Read-only threat modeling and diff review | Severity-ranked findings with evidence and remediation |
| DevOps & Observability Engineer | CI/CD, infrastructure, health, telemetry, rollback and cost | Pipeline review, operational risks and safe rollout plan |

These are reusable working modes for ChatGPT, not independent agents, separate model instances or background workers.

## Coordination workflow

1. Verify GitHub repository access and inspect the current branch/issue/PR, root `AGENTS.md`, implementation status, source, manifests and tests.
2. Translate the request into bounded outcomes, acceptance criteria, constraints, affected paths and verification commands.
3. Assign one primary implementation responsibility and additional review lenses. Create separate issues only for genuinely independent workstreams.
4. Use isolated task branches and focused PRs. Avoid concurrent writers for shared files, database schema, package manifests, API contracts or generated artifacts.
5. Review the diff against the plan. QA verifies behavior and evidence; Security is read-only; DevOps reviews operational impact where relevant.
6. Report exact actions, changed paths, links, commands, outcomes and unverified items. Never claim a command ran unless its result was observed.
7. Leave merge, release and production deployment to the repository owner unless the owner explicitly authorizes a specific operation.

ChatGPT cannot instantiate persistent independent agents from Markdown files or continue working between conversations. GitHub Actions remains responsible for CI, not for launching another ChatGPT agent.

## Engineering guardrails

- Code is the source of truth. Inspect implementations and tests before asserting behavior.
- Faltu scope is grocery/quick commerce and restaurant delivery only.
- Money is integer paisa; preserve the canonical order state machine and domain module boundaries in `AGENTS.md`.
- HTTP changes update OpenAPI, API.md and API contract matrix. Environment changes update .env.example and docs/ENV.md.
- Mobile work covers loading, empty, error, offline, retry, permission-denied and session-expired states where applicable; retain accessibility, Hindi/Bhojpuri/Maithili readiness and low-end Android performance.
- Never access production secrets or production databases. Use guarded disposable test resources only.
- Require explicit human approval for auth, authorization, payment, migrations, secrets, infrastructure and deployment changes.
- Never weaken or bypass CI gates to obtain a pass.

## Specialist review checklist

### Product & Architecture
Confirm the user problem, Faltu scope, domain ownership, package boundaries, API/data contracts, alternatives, rollout and rollback.

### Backend & Data
Check server-side authZ and tenant boundaries, integer-paisa money, canonical order transitions, module boundaries, transactions, idempotency, concurrency and required contract/document updates.

### Mobile & UX
Check loading, empty, error, offline, retry and permission states; navigation, session expiry, accessibility, localization and low-end Android performance. Check cross-role consistency between buyer, partner, rider and staff.

### QA & Reliability
Check happy path, validation, duplicates, concurrency, idempotency, recovery and rollback. Record exact commands, exit codes, CI evidence and untested device behavior.

### Security & Privacy (read-only)
Review authentication, authorization, tenant/role isolation, IDOR, validation, secrets, PII/logging, webhooks, rate limits, SQL/Prisma safety, uploads and payment/order integrity. Rank proven findings Critical/High/Medium/Low with file/line evidence. State when no finding is proven.

### DevOps & Observability
Review least-privilege workflows, action pinning, secret isolation, health checks, actionable logs/metrics/traces, alerting, rollback and cost. Do not infer CI failure causes when steps/logs are unavailable.

## Verification

Use repository-supported Node/pnpm versions. The current root manifest lists `pnpm check:monorepo` as the fast documented monorepo check and `pnpm verify` as the full verification chain. Run focused package tests plus app-specific build/typecheck and Expo checks for mobile changes. Report actual commands and results. If the tool environment cannot meet repository runtime requirements, state that and leave local verification to the owner.

## Current limitation

The repository stores role profiles and operating rules. In this chat, ChatGPT can use available GitHub tools and apply these specialist lenses during planning/review. It cannot instantiate persistent independent agents from these files or execute local monorepo commands unless an execution environment is connected. GitHub Actions runs CI only.
