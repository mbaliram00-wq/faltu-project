# Executive Summary

**Audit date:** 2026-11-21  
**Repository:** `/home/bali/bali/faltu-project` (branch `tmp/275`, commit `176a4eb9`)  
**Scope:** Evidence-based health assessment only. No source code, dependencies, or documentation were modified.  
**Report directory:** `docs/audit/monorepo-health-assessment-2026-11-21/`

## Bottom line

Faltu is a large, actively developed TypeScript/pnpm monorepo with a real Express/Prisma/PostgreSQL backend, 24 module packages, 20 app workspaces, extensive unit tests, and unusually detailed documentation. The local build and unit-test gates pass on the inspected revision. The main engineering risks are operational and verification gaps rather than a non-building codebase: the test runner is polluted by in-repo Git worktrees, lint defaults OOM because ESLint scans those worktrees, dependency audit reports 74 advisories (39 high), and CI runner allocation failures mean exact-head CI evidence is unavailable.

## Overall score

| Dimension | Score | Provisional |
|---|---:|---|
| Architecture | 78 | No |
| Applications | 68 | Yes |
| Backend | 75 | No |
| Database | 80 | No |
| Security | 62 | Yes |
| UI/UX | 70 | Yes |
| Performance | 65 | Yes |
| Testing | 72 | No |
| DevOps | 60 | Yes |
| Documentation | 82 | No |
| **Overall engineering health** | **71** | **Yes** |

See `MONOREPO_HEALTH_REPORT.md` and the supporting reports for methodology and evidence.

## Verified commands

| Command | Result |
|---|---|
| `pnpm typecheck` | Passed (`tsc --noEmit`) |
| `npx vitest run --exclude '**/.worktrees/**'` | 350 test files passed, 1 skipped; 3,686 tests passed, 1 skipped |
| `pnpm build` | Passed for all workspaces |
| `NODE_OPTIONS=--max-old-space-size=8192 npx eslint . --ignore-pattern '**/.worktrees/**'` | 0 errors, 274 warnings |
| `pnpm check:monorepo` | Passed (`FAIL=0`, `WARN=24` trailing whitespace; 2 OpenAPI warnings) |
| `pnpm audit --prod --audit-level=high` | Failed: 74 vulnerabilities, 39 high |
| Integration tests | Not run: no disposable PostgreSQL/Redis runtime in this environment |
| Native mobile builds | Not run |

## Critical and High findings

| ID | Severity | Summary |
|---|---|---|
| F-001 | High | Vitest `include` glob executes tests inside `.worktrees`, causing polluted/failed test runs and misleading coverage. |
| F-002 | High | Default `pnpm lint` scans `.worktrees` and exhausts Node heap (OOM). |
| F-003 | High | Production dependency audit reports 74 advisories, including 39 high. |
| F-004 | High | CI workflow attempts terminate with zero runner steps; exact-head CI evidence unavailable. |
| F-005 | High | `.worktrees` is not ignored by Git/tooling, so generated duplicate repository trees are part of the working workspace. |
| F-006 | Medium/High | Operational mobile apps are extremely thin (e.g. `manager-mobile` 2 files, `supplier-mobile` 2 files), so their production readiness is unproven. |
| F-007 | Medium | Coverage thresholds are low (40 lines / 38 statements / 31 functions / 29 branches) relative to commerce-critical code. |
| F-008 | Medium | `AUTH_DEV_LOGIN=1` is enabled in the local `.env`. |
| F-009 | Medium | Two store support-case routes are not represented in OpenAPI. |
| F-010 | Medium | Node runtime in use is v26.7.0 while repository targets Node 24.x. |

See `FINDINGS_REGISTER.md` for full detail.

## Highest-risk architectural problems

1. `apps/backend/monolith/src/server.ts` is a 3,579-line composition root and mixes routing, auth, orchestration, and domain wiring.
2. Several apps are thin shells or mock-backed surfaces, while others are substantial; consistency and release readiness vary sharply.
3. Prototype/experimental surfaces remain mounted alongside durable Prisma paths, increasing operational ambiguity.
4. CI and integration verification are not producing executable evidence on the current head.
5. The local test/lint configuration is not robust because repository tooling scans `.worktrees`.

## Recommended remediation order

1. Stabilize verification tooling: exclude `.worktrees` from Vitest and ESLint; run the full gate on Node 24.
2. Restore CI runner execution and branch protection evidence.
3. Triage and remediate high-severity dependency advisories.
4. Raise test coverage thresholds and add integration execution in a disposable database.
5. Decompose `server.ts` by domain router factories while preserving composition-root ownership.
6. Complete or explicitly gate thin operational mobile/web surfaces.
7. Synchronize OpenAPI and contract matrix for support-case routes.

## External blockers

- No PostgreSQL/Redis runtime is running locally; integration tests cannot be executed.
- Docker daemon reports no running containers.
- GitHub Actions runner allocation failures prevent exact-head CI evidence.
- Native mobile build/device acceptance was not available in this environment.

## Areas requiring independent engineering review

- Authentication/session and DPoP implementation.
- Payment, refund, payout, and ledger invariants.
- Inventory reservation/concurrency and order state transitions.
- Dispatch assignment and rider eligibility.
- Thin operational mobile apps and their API integration.
- Dependency vulnerability reachability and upgrade impact.