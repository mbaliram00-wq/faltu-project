# Faltu Monorepo Health Report — 2026-11-21

**Date:** 2026-11-21  
**Status: Partial — source-backed GitHub review; local commands, runner-backed CI, staging and device validation are not certified.**  
**Repository:** `mbaliram00-wq/faltu-project`  
**Reviewed default-branch HEAD:** `176a4eb9ed4a7ae9dc2c6829425e8d4dfe89b2c7`  
**Integration candidate:** PR [#289](https://github.com/mbaliram00-wq/faltu-project/pull/289), branch `integration/local-candidate-20261120`, HEAD `22f285f99b9e1477d028a3061bdd5ca57b294282`.

> This is a dated evidence snapshot, not a live dashboard or numeric health score. Current source and exact-head executed checks outrank older audit recommendations.

## 1. Executive assessment

The July 22 report [`monorepo-audit.md`](./monorepo-audit.md) is historical. Its critical findings about missing CI, hooks, persistence, authentication, rate limiting, structured logging, Express 4, OpenAPI and Docker exclusions are contradicted by the current repository source.

The monorepo has a substantially stronger engineering foundation: pnpm workspaces, an Express 5 modular monolith, Prisma/PostgreSQL, Redis, a WebSocket gateway, OTP/opaque-session authentication, endpoint rate limiting, Pino logging, OpenAPI contract checks, CI/security workflow definitions, Dependabot and Husky hooks.

**Release decision: NOT READY.** Repository definitions and locally reported test runs do not replace successful exact-head CI, production governance, approved Bihar operating configuration, staging deployment, and real device/browser acceptance.

## 2. Evidence boundary

### Default branch

- Current `master` HEAD inspected: `176a4eb9ed4a7ae9dc2c6829425e8d4dfe89b2c7`.
- Root scripts include `pnpm verify`, `pnpm check:monorepo`, unit/integration test commands and workspace checks.
- `.github/workflows/ci.yml`, `.github/workflows/security.yml`, `.husky/pre-commit`, `.husky/pre-push`, `.dockerignore`, and `.github/dependabot.yml` exist in source.
- The monolith uses Express 5; `packages/db/prisma/schema.prisma` and migrations exist; `packages/utils/src/logger.ts` configures Pino.
- Source inspection does not prove those workflows passed or that a production environment is running.

### Integration candidate PR #289

The PR body reports 48 changed files and 74 commits ahead of `master` (0 behind at the reviewed comparison). It reports:

- `pnpm verify`: exit 0; 3,694 unit tests passed, 1 skipped; buyer-mobile TSX 131/131.
- `pnpm lint`: 0 errors, 274 warnings.
- PostgreSQL/Redis integration: 158 tests passed on disposable infrastructure.

These are candidate-author-reported local results. They were not executed in this review session. The associated GitHub CI run `44848490875`, Security run `44848490879`, and Mobile CI run `44848490867` completed as failures; the inspected job-step APIs returned empty step lists. Therefore these workflows did not provide test/scanner/build step evidence for the candidate.

PR #289 includes security-sensitive auth/session and catalog changes. Its review list and inline review threads were empty when inspected. Do not merge solely on the PR's local verification table; require an independent reviewer and successful exact-head CI.

## 3. Historical findings reconciled against current source

| July finding | Current source evidence | Disposition |
|---|---|---|
| No CI/CD | `.github/workflows/ci.yml`, `.github/workflows/security.yml` | Historical; execution still blocked/unverified |
| No Git hooks | `.husky/pre-commit`, `.husky/pre-push`, root `prepare` script | Historical |
| No database / in-memory-only persistence | Prisma 7 schema, PostgreSQL adapter and migration chain | Historical |
| No auth middleware | Opaque Redis session resolution, OTP, role/store/ownership checks | Historical; preserve opaque-session model |
| No rate limiting | `express-rate-limit` plus Redis store and endpoint limiters | Historical |
| No global error handling | `AppError` envelope and Express error middleware | Historical |
| No structured logging | Pino logger and request logging/correlation | Historical |
| Express 4 | Monolith manifest uses Express 5 | Historical |
| No OpenAPI | YAML/JSON contract and `check:api-contract` | Historical |
| No Docker exclusions | Root `.dockerignore` | Historical |
| No dependency automation | Dependabot configuration and security workflow | Historical |

Do not implement the old report's JWT, Prisma, Redis, Pino, Express 5, OpenAPI or Kubernetes recommendations as though they are absent. Keep Faltu's modular monolith; require a measured operational need before adding infrastructure.

## 4. Findings still blocking release

### P0 — Exact-head verification and merge governance

**Evidence:** PR #289's candidate CI/Security/Mobile CI runs failed with no recorded job steps. The Security Release Gate documents `master.protected=false` and no required status checks. The candidate PR records no independent reviewer.

**Required action:** Restore runner allocation or diagnose GitHub Actions eligibility at repository/account level; run CI, integration, Docker, Security and affected mobile jobs on the exact final head; enable an enforceable branch/ruleset policy with independent review. Do not weaken checks or treat zero-step failures as passes.

**Owner:** Repository owner / GitHub administrator.  
**Acceptance:** Successful exact-head runs with non-empty executed step records, security artifacts, required checks enabled, independent approval.

### P1 — Bihar serviceability and launch operations

**Evidence:** The November 15 architecture review identifies the city registry and operating inputs as launch blockers; no approved Bihar operating area, radius, store availability, fees, operating schedule or capacity/SLA evidence was provided in this review.

**Required action:** Product/Operations must approve a real launch area and inputs. Then implement/publish only those verified values through the existing city/serviceability configuration and lifecycle. Do not invent coordinates, fees, operating hours, service radius or a universal 10-minute promise.

**Owner:** Product + Bihar Operations, with Serviceability Engineering.  
**Acceptance:** Approved service area and participating outlets; real address-to-store eligibility tests; quote/checkout consistency; operational capacity and SLA observation.

### P1 — Production deployment and payment controls

**Evidence:** Release documentation states there is no automated deploy/image-publish workflow, no verified production staging promotion, and live PSP activation remains credential/approval-gated. Local Compose is not a production topology.

**Required action:** Select hosting; configure managed PostgreSQL/Redis, edge TLS, secret management and deployment identities; deploy to staging; test migrations, authenticated order/checkout, webhook/refund reconciliation and rollback. Keep real PSP payout execution disabled until beneficiary destination mapping is verified and server-enforced.

**Owner:** Repository owner / DevOps + Finance + Security.  
**Acceptance:** Staging deployment record, live secrets only in a secret manager, TLS checks, tested rollback and approved finance controls.

### P1 — Backup/recovery operations

**Evidence:** Backup scripts and a synthetic local restore drill exist. The backup readiness record still identifies missing production destination, scheduling, ownership, encryption/access, retention and production restore evidence. Uploaded order evidence/images are not covered by the PostgreSQL dump.

**Required action:** Provision an authorized encrypted storage destination, schedule backups, name an owner, set retention/access, include uploaded business evidence, and perform a production-like restore drill.

**Owner:** Owner / Operations.  
**Acceptance:** Successful scheduled backup, verified artifact, documented retention and measured restore record.

### P1 — App and device acceptance

**Evidence:** The workspace matrix reports 9 web apps, 9 Expo apps and 2 TypeScript domain shells; workspace presence and low coverage thresholds do not certify role completion. PR #289 explicitly lacks full browser-cookie E2E and physical-device/Maestro validation.

**Required action:** Run buyer, partner/kitchen, dark-store/picker, rider, support and admin critical journeys on their actual web/mobile surfaces. Include low-end Android, network loss/retry, denied permissions, stale sessions, accessibility and payment/refund failure cases.

**Owner:** App owners + QA / Test Automation.  
**Acceptance:** Per-role test evidence, browser screenshots where applicable, Maestro/device run records, no unresolved P0/P1 journey defects.

### P2 — Lint warning debt

**Evidence:** PR #289 reports 274 lint warnings and zero lint errors. This report does not independently reproduce that count.

**Required action:** Capture a current warning baseline on a runnable exact head, classify warnings, block new warnings and reduce existing warnings without disabling rules.

**Owner:** Engineering.  
**Acceptance:** Warning budget enforced; baseline count reduced over time; no new suppressions without justification.

## 5. Code correction executed in this remediation

A source defect was found in `scripts/eco.js`: `pnpm eco health` caught failed `curl` commands and printed `FAIL`, but did not set a non-zero process exit code. Automation could therefore treat an unhealthy monolith or WebSocket gateway as successful.

The remediation branch:
- replaces shell-based `curl` checks with Node's built-in `fetch` and a bounded timeout;
- checks every required endpoint, including after an earlier failure;
- treats non-2xx responses and connection/timeout errors as failure;
- sets `process.exitCode = 1` if any required health endpoint is unhealthy;
- adds Vitest coverage for healthy, non-2xx and connection-failure cases;
- corrects the stale Runbook statement that `pnpm eco health` yields a 0–100 health score;
- marks the July report as historical and links this report.

**Verification limitation:** The GitHub integration can inspect and commit source but cannot run the local pnpm/Vitest commands. The fix must still pass exact-head CI before merge.

## 6. Execution phase tracker

| Phase | Result in this pass | Remaining acceptance |
|---|---|---|
| 1. CI runner recovery | Not owner-fixable from source-only access; affected runs inspected | GitHub runner/account diagnosis + successful reruns |
| 2. Merge governance | Current protection limitation recorded; no bypass attempted | Owner enables enforceable protection and independent reviewer |
| 3. Review/integrate PR #289 | Candidate compared to master; sensitive auth/catalog areas identified; no blind merge | Independent security/backend review + passing exact-head checks |
| 4. Bihar launch readiness | No guessed city configuration written | Product/Operations approval and real serviceability acceptance |
| 5. App QA/device checks | Role matrix and evidence gaps recorded | Browser, Maestro, low-end Android and accessibility runs |
| 6. Warning debt | 274 warnings recorded as PR-reported only | Reproduce exact count and reduce safely |
| 7. Production/DR | Existing gate and missing operational prerequisites recorded | Staging, PSP controls, scheduled backups and restore drill |
| 8. Health command reliability | Code/tests/docs changed on remediation branch | Exact-head unit/monorepo CI pass |

## 7. Commands required on the final branch head

```bash
pnpm install --frozen-lockfile
pnpm test -- scripts/eco.test.mjs
pnpm check:docs
pnpm check:api-contract
pnpm check:env-docs
pnpm check:workspace
pnpm check:monorepo
pnpm verify
pnpm test:integration
docker build -t faltu-monolith -f apps/backend/monolith/Dockerfile .
docker build -t faltu-ws-gateway -f apps/backend/ws-gateway/Dockerfile .
```

Integration tests must use the repo's guarded disposable PostgreSQL/Redis targets. Never point test commands at a production or working development database. Mobile/native validation must run on the affected app and supported device/emulator matrix.

## 8. Explicit non-actions

- No merge of PR #289 or other feature branches.
- No branch protection bypass or weakening of CI/security gates.
- No guessed Bihar coordinates, store coverage, delivery fee, schedule or SLA.
- No production credentials, live payments, payouts, inventory or customer data accessed or modified.
- No mobile/device or staging claim without corresponding execution evidence.
