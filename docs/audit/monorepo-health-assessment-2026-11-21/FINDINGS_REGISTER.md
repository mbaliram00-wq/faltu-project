# Findings Register

## Classification

- Critical: immediate security, data-integrity, or operational danger.
- High: major functional or reliability defect.
- Medium: meaningful quality or maintainability issue.
- Low: minor improvement.
- Informational: observation without a confirmed defect.

---

### F-001 — Vitest scans repository worktrees

- Category: Testing
- Severity: High
- File: `vitest.config.ts`
- Code location: `test.include: ['**/*.test.ts', 'docs/scripts/**/*.test.mjs']`; `test.exclude` omits `.worktrees`.
- Evidence: Initial `pnpm test` executed tests under `.worktrees/pr-278/...` and reported 14 failures there.
- Root cause: The include glob is global and worktrees are not excluded.
- Technical impact: Main test command can fail due to duplicate/outdated worktree tests; coverage is distorted.
- Business impact: False quality signals and slower developer feedback.
- Recommended solution: Add `**/.worktrees/**` to `exclude`, or remove worktrees from the working tree.
- Verification method: Run `pnpm test`; confirm no `.worktrees` paths appear.
- Confidence: Confirmed.

### F-002 — Default lint command exhausts memory

- Category: Engineering quality
- Severity: High
- File: `eslint.config.js`, root `package.json` (`lint` script)
- Code location: `pnpm lint` runs `eslint .`; ignores do not include `.worktrees`.
- Evidence: `pnpm lint` failed with V8 heap OOM after ~85s.
- Root cause: ESLint traverses all 17+ worktree copies.
- Technical impact: The documented lint gate cannot run in the default environment.
- Business impact: Lint enforcement is effectively unavailable.
- Recommended solution: Add `.worktrees` to ESLint ignores or remove worktrees; run lint on Node 24.
- Verification method: `pnpm lint` exits without OOM.
- Confidence: Confirmed.

### F-003 — Production dependency advisories

- Category: Security
- Severity: High
- File: `pnpm-lock.yaml`
- Code location: Dependency tree; examples `apps/admin-mobile > expo > @expo/cli > node-forge`, `packages/db > prisma > @prisma/config > effect`.
- Evidence: `pnpm audit --prod --audit-level=high` found 74 vulnerabilities: 9 low, 26 moderate, 39 high.
- Root cause: Transitive dependencies contain known advisories.
- Technical impact: Potential signature forgery, ReDoS, and other vulnerabilities.
- Business impact: Security gate fails; production deployment risk.
- Recommended solution: Triage reachability, upgrade or override affected packages, and re-run audit.
- Verification method: `pnpm audit --prod --audit-level=high` exits 0.
- Confidence: Confirmed (advisory presence; exploitability not assessed).

### F-004 — CI runner allocation failure

- Category: DevOps
- Severity: High
- File: `.github/workflows/ci.yml`
- Code location: `gate`, `integration`, `docker`, and `required` jobs.
- Evidence: Documentation reports zero runner IDs and empty step arrays for current-head runs; issue #54 remains open.
- Root cause: GitHub Actions runner allocation/environment problem.
- Technical impact: No exact-head CI evidence.
- Business impact: Release readiness cannot be certified.
- Recommended solution: Restore runner allocation, verify exact-head runs, then enable branch protection.
- Verification method: GitHub Actions run with non-empty steps and successful conclusion.
- Confidence: Confirmed as reported; not reproduced in this local audit.

### F-005 — Worktree copies are part of the working tree

- Category: Repository hygiene
- Severity: High
- File: `.gitignore`, `.worktrees/`
- Code location: 17+ directories under `.worktrees`.
- Evidence: `find .worktrees -maxdepth 1 -type d` shows many copies; tools include them.
- Root cause: Worktrees are not ignored or isolated.
- Technical impact: Test/lint pollution, duplicate code, and storage bloat.
- Business impact: Developer confusion and false failures.
- Recommended solution: Move worktrees outside the repo or ignore them; clean stale copies.
- Verification method: `git status --ignored` and tooling no longer sees worktree tests.
- Confidence: Confirmed.

### F-006 — Operational mobile apps are extremely thin

- Category: Application health
- Severity: Medium
- Files: `apps/manager-mobile/src/*`, `apps/supplier-mobile/src/*`
- Code location: 2 source files each.
- Evidence: Source file counts in `APPLICATION_HEALTH.md`.
- Root cause: These apps may be helper-only or incomplete.
- Technical impact: Operational capabilities are not demonstrably implemented.
- Business impact: Manager/supplier mobile workflows may be unavailable.
- Recommended solution: Either complete the apps or document them as helper packages.
- Verification method: Source inventory plus functional tests/device QA.
- Confidence: Potential risk (intent not confirmed).

### F-007 — Low coverage thresholds

- Category: Testing
- Severity: Medium
- File: `vitest.config.ts`
- Code location: `coverage.thresholds` (lines 40, statements 38, functions 31, branches 29).
- Evidence: Actual coverage is lines 49.38%, statements 46.41%, functions 38.93%, branches 43.20%.
- Root cause: Thresholds are set close to current coverage rather than risk-based targets.
- Technical impact: Commerce-critical code can regress without failing the gate.
- Business impact: Lower confidence in order/payment/inventory correctness.
- Recommended solution: Raise thresholds incrementally for critical packages and add integration coverage.
- Verification method: `pnpm test --coverage` with new thresholds.
- Confidence: Confirmed.

### F-008 — Dev login enabled locally

- Category: Security
- Severity: Medium
- File: `.env`
- Code location: `AUTH_DEV_LOGIN=1`.
- Evidence: Local environment has dev login enabled.
- Root cause: Convenience setting in local environment.
- Technical impact: OTP bypass if used outside isolated dev.
- Business impact: Authentication bypass risk if misdeployed.
- Recommended solution: Keep disabled by default; document strict local-only use.
- Verification method: Inspect effective environment and auth tests.
- Confidence: Confirmed configuration; exploitability depends on deployment.

### F-009 — OpenAPI missing support-case routes

- Category: API contract
- Severity: Medium
- Files: `docs/openapi.yml`, `docs/API_CONTRACT_MATRIX.md`
- Code location: `GET /stores/:storeId/support-cases/:id`, `DELETE /stores/:storeId/support-cases/:id`.
- Evidence: `pnpm check:monorepo` reported 2 warnings.
- Root cause: Routes were added without contract updates.
- Technical impact: Published API contract is incomplete.
- Business impact: Client generation and review gaps.
- Recommended solution: Add route definitions and matrix rows.
- Verification method: `pnpm check:api-contract`.
- Confidence: Confirmed.

### F-010 — Node runtime mismatch

- Category: Engineering quality
- Severity: Medium
- Files: `.node-version`, `package.json`
- Code location: `.node-version` contains `24`; local runtime is v26.7.0; engines require `>=24.3.0`.
- Evidence: `node --version` returned v26.7.0.
- Root cause: Local environment uses a newer Node than CI/target.
- Technical impact: Tooling behavior differs from CI; potential compatibility issues.
- Business impact: False local failures or hidden incompatibilities.
- Recommended solution: Use Node 24 via version manager or update target deliberately.
- Verification method: `node --version` matches CI.
- Confidence: Confirmed.

### F-011 — Composition root is 3,579 lines

- Category: Architecture
- Severity: Medium
- File: `apps/backend/monolith/src/server.ts`
- Code location: Entire file.
- Evidence: `wc -l` returned 3,579.
- Root cause: All domain wiring is centralized.
- Technical impact: Hard to review, test, and modify safely.
- Business impact: Slower delivery and higher regression risk.
- Recommended solution: Extract router factories and domain wiring by module while preserving composition-root ownership.
- Verification method: Build/typecheck/tests after incremental extraction.
- Confidence: Confirmed.

### F-012 — ESLint ignores the composition root

- Category: Engineering quality
- Severity: Low
- File: `eslint.config.js`
- Code location: ignores include `apps/backend/monolith/src/server.ts`.
- Evidence: Config explicitly ignores server.ts.
- Root cause: Lint exemption for a hot file.
- Technical impact: Reduced static analysis for the most coupled file.
- Business impact: Higher risk of unnoticed issues.
- Recommended solution: Remove exemption after decomposition or targeted cleanup.
- Verification method: `pnpm lint` with server.ts included.
- Confidence: Confirmed.

### F-013 — Trailing whitespace warnings

- Category: Documentation/formatting
- Severity: Low
- Files: 24 files (not enumerated here)
- Evidence: `pnpm check:monorepo` reported 24 trailing-whitespace warnings.
- Root cause: Minor formatting drift.
- Technical impact: Documentation check noise.
- Business impact: Low.
- Recommended solution: Run formatter cleanup in a dedicated PR.
- Verification method: `pnpm check:docs`.
- Confidence: Confirmed.

### F-014 — Local environment lacks runtime dependencies

- Category: DevOps
- Severity: Informational
- Files: local environment
- Evidence: No PostgreSQL/Redis containers running; `psql` and `redis-cli` unavailable.
- Root cause: Local infra not started.
- Technical impact: Integration tests cannot run.
- Business impact: Database behavior unverified locally.
- Recommended solution: Start local dependencies or use CI.
- Verification method: Integration suite execution.
- Confidence: Confirmed.