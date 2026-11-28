---
name: faltu-verification-evidence
description: Use for Faltu PR reviews, quality gates, CI failures, security findings, incident post-checks and release readiness; distinguish executed tests, infrastructure blockers and unknowns at exact revision.
---

# Faltu verification evidence

QA and Security are independent reviewers. An authored test, a green status on another SHA or a GitHub PR description is not a verified result. Do not elevate this skill over root AGENTS.md or agent permissions.

## Evidence levels

1. Source read at exact branch head proves code shape and wiring, not runtime behavior.
2. Local tests: record command, directory, Node/pnpm versions, test database guard, exact SHA, exit code and summary.
3. CI: record run/job URL, head SHA, executed steps/logs, artifact and result. A failed run with zero recorded steps cannot be attributed to application tests without more evidence.
4. Browser/emulator/physical-device checks: record target, build, OS, steps, failures and reproducibility. A screenshot is not a completed journey.
5. If a command or target is absent, classify NOT RUN or BLOCKED. Never infer passing tests from source.

## Repository verification entry points

First read the **current** root `package.json`, target package scripts, `vitest.config.ts`, `vitest.integration.ts`, `docs/TEST_CATALOG.md`, `.github/workflows/` and relevant test files. Existing root commands include `pnpm check:agents`, `pnpm check:agent-instructions`, `pnpm check:monorepo`, `pnpm test`, `pnpm test:integration`, `pnpm verify` and app-specific `pnpm --filter <package> build/test`. Do not claim that one command validates all Expo apps, native builds and browser journeys.

For order/cart/payment/inventory changes, inspect the actual integration cases under `apps/backend/monolith/src/*.integration.test.ts` and affected `packages/modules/*/src/*.integration.test.ts`. For skill-policy changes, inspect `docs/scripts/check-agents.test.mjs` and `docs/scripts/check-engineering-skills.test.mjs`; passing a static checker never proves OpenCode runtime discovery or permission enforcement.

CI reports require actual step/log evidence. If jobs all fail with zero executed steps or absent logs, classify as **RUNNER/INFRA suspected; cause unknown** until GitHub runner evidence identifies the cause. Do not label application tests as failed or passed in that case. The mobile device matrix requires current installed builds; old reports with locked devices cannot certify current flows.

## Risk-based matrix

Select relevant acceptance criteria and test happy, boundary, malformed and failure paths; authentication, tenant/store isolation and session switch; duplicate requests, races, replay, out-of-order events, payment/refund/stock reconciliation; offline, loading, empty, timeout, retries and accessibility; API compatibility, migrations and rollback. Include restaurant and grocery differences, partner/picker/rider handoff and low-end Android where affected.

Use only synthetic data and a dedicated disposable integration DB validated by the repository's TEST_DATABASE_URL guard. Never weaken security/coverage gates to obtain a green result or run production money/dispatch tests.

## Failure classification before retry

- CODE/TEST: execution reached the implementation and logs show a test/build failure.
- RUNNER/INFRA: job not provisioned, service unavailable, missing steps, runtime setup failure.
- ACCESS/DEPENDENCY: authorized test PSP, DB, device, secrets or tool connection unavailable.
- UNKNOWN: logs insufficient to attribute.

Only rerun after a concrete blocker is addressed. Review the exact diff and seek independent security review for reachable authorization, money, inventory or PII risks. Findings need path, line, preconditions, exploit path, impact and mitigation rather than generic suspicion.

## Report contract

| Criterion or risk | Exact-head evidence | PASS / FAIL / BLOCKED / NOT RUN | Owner / action |
| --- | --- | --- | --- |
| Example: replayed payment webhook | Test name, SHA, command and result | Actual status | Payments + QA |

Summarize changes, tests actually executed, verification gaps, code defects vs infrastructure failures, residual severity, rollback and recommendation. Reviewed, verified, merged and released are different states. Do not approve live deployment from a partial test matrix.
