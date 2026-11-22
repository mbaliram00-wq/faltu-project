# Faltu Monorepo Health Report

**Date:** 2026-11-21  
**Branch:** `tmp/275`  
**Commit:** `176a4eb9`  
**Report directory:** `docs/audit/monorepo-health-assessment-2026-11-21/`  
**Audit mode:** Assessment and reporting only; no fixes were implemented.

## Supporting reports

1. [EXECUTIVE_SUMMARY.md](EXECUTIVE_SUMMARY.md)
2. [REPOSITORY_OVERVIEW.md](REPOSITORY_OVERVIEW.md)
3. [APPLICATION_HEALTH.md](APPLICATION_HEALTH.md)
4. [ARCHITECTURE_HEALTH.md](ARCHITECTURE_HEALTH.md)
5. [BACKEND_DATABASE_HEALTH.md](BACKEND_DATABASE_HEALTH.md)
6. [SECURITY_HEALTH.md](SECURITY_HEALTH.md)
7. [UI_UX_HEALTH.md](UI_UX_HEALTH.md)
8. [PERFORMANCE_HEALTH.md](PERFORMANCE_HEALTH.md)
9. [TESTING_BUILD_HEALTH.md](TESTING_BUILD_HEALTH.md)
10. [DEVOPS_HEALTH.md](DEVOPS_HEALTH.md)
11. [DOCUMENTATION_HEALTH.md](DOCUMENTATION_HEALTH.md)
12. [FINDINGS_REGISTER.md](FINDINGS_REGISTER.md)
13. [REMEDIATION_ROADMAP.md](REMEDIATION_ROADMAP.md)

## Scoring methodology

Scores are 0-100 and are based on direct inspection of source, configuration, tests, builds, and documentation. A score is marked provisional when key evidence (runtime, device, CI, database, or performance measurement) was unavailable. Scores are not production certifications.

| Dimension | Score | Provisional | Evidence summary |
|---|---:|---|---|
| Architecture | 78 | No | Module boundaries good; 3,579-line composition root. |
| Applications | 68 | Yes | All apps build; depth uneven; no device QA. |
| Backend | 75 | No | Strong modules and concurrency; composition root risk. |
| Database | 80 | No | 49 models, 89 indexes, 31 migrations; integration unrun. |
| Security | 62 | Yes | 74 dependency advisories; dev login enabled; no role execution. |
| UI/UX | 70 | Yes | Shared tokens; uneven apps; no accessibility measurement. |
| Performance | 65 | Yes | Build sizes only; no runtime profiling. |
| Testing | 72 | No | 3,686 tests pass; low thresholds; worktree pollution. |
| DevOps | 60 | Yes | Workflows strong; CI evidence missing. |
| Documentation | 82 | No | Extensive docs; checks pass with warnings. |
| Overall engineering health | 71 | Yes | Weighted assessment of all dimensions. |

## Build and test results

- `pnpm typecheck`: passed.
- `pnpm build`: passed.
- `npx vitest run --exclude '**/.worktrees/**'`: 350 files passed, 1 skipped; 3,686 tests passed, 1 skipped.
- `NODE_OPTIONS=--max-old-space-size=8192 npx eslint . --ignore-pattern '**/.worktrees/**'`: 0 errors, 274 warnings.
- `pnpm check:monorepo`: passed (`FAIL=0`, `WARN=24` plus 2 OpenAPI warnings).
- `pnpm audit --prod --audit-level=high`: failed (74 vulnerabilities, 39 high).
- Integration tests: not run (no disposable PostgreSQL/Redis).
- Native mobile builds: not run.

## Application-wise health summary

See `APPLICATION_HEALTH.md`. All 20 app workspaces build. Buyer mobile and web are substantial. Several operational apps are thin or helper-only. No native/device acceptance was performed.

## Highest-risk architectural problems

1. `apps/backend/monolith/src/server.ts` is a 3,579-line composition root and is exempt from ESLint.
2. `.worktrees` is not ignored, polluting tests and lint.
3. CI runner allocation failures prevent exact-head verification.
4. Dependency advisories include 39 high-severity issues.
5. Operational app maturity is highly uneven.
6. Coverage thresholds are low relative to commerce-critical code.

## Critical and High findings

See `FINDINGS_REGISTER.md`. High findings: F-001, F-002, F-003, F-004, F-005. No Critical findings were confirmed in this audit.

## Recommended remediation order

See `REMEDIATION_ROADMAP.md`. Start with verification tooling, then CI evidence, dependency triage, test quality, architecture decomposition, application completion, and contract cleanup.

## External blockers

- No PostgreSQL/Redis runtime available locally.
- No `psql` or `redis-cli` installed.
- No running Docker containers.
- GitHub Actions runner allocation failures.
- Native mobile build/device environment unavailable.

## Areas requiring independent engineering review

- Authentication, session, DPoP, and cookie security.
- Payment, refund, payout, and ledger invariants.
- Inventory concurrency and order state transitions.
- Dispatch assignment and rider eligibility.
- Thin operational mobile apps.
- Dependency vulnerability reachability and upgrades.