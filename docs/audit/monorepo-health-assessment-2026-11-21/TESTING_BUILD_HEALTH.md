# Testing and Build Health

## TypeScript

- `pnpm typecheck` passed.
- All app and package builds passed.
- Root config is strict.
- Mobile apps use no-emit typecheck.

## ESLint

- Default `pnpm lint` OOMs because ESLint scans `.worktrees`.
- With `.worktrees` excluded, lint passed with 0 errors and 274 warnings.
- Warnings: 240 `no-explicit-any`, 34 unused variables.
- `server.ts` and several modules are explicitly ignored by ESLint.

## Formatting

- Prettier config exists.
- `check:docs` reported 24 trailing-whitespace warnings.
- No global formatting failure was observed.

## Broken imports

- Build succeeded, so declared imports resolve for the build graph.
- Runtime import behavior was not fully exercised.

## Unused code

- Lint found 34 unused-variable warnings.
- Documentation lists many removed modules; source tree still contains worktree copies.
- Unused-code analysis beyond lint was not run.

## Dependency conflicts

- `pnpm install --frozen-lockfile` is used in CI.
- Mobile overrides pin React 19.3.0.
- `pnpm audit` reports 74 advisories.
- Node runtime mismatch: local v26.7.0 vs target Node 24.x.

## Test coverage

- Excluding `.worktrees`: 350 test files passed, 1 skipped; 3,686 tests passed, 1 skipped.
- Coverage summary from the repository coverage artifact: lines 49.38%, statements 46.41%, functions 38.93%, branches 43.20%.
- Configured thresholds: lines 40, statements 38, functions 31, branches 29.
- Thresholds are low for a commerce platform.

## Build failures

- No build failures were observed in the inspected run.
- `pnpm build` completed successfully.
- Native mobile builds were not run.

## CI/CD reliability

- CI workflows are comprehensive.
- Latest CI attempts report zero runner steps, so exact-head execution evidence is unavailable.
- Branch protection is reported as disabled.
- Integration workflow requires disposable PostgreSQL/Redis.

## Documentation checks

- `pnpm check:monorepo` passed with warnings.
- `check:docs` passed.
- `check:agents` and `check:agent-instructions` passed.
- OpenAPI is missing two support-case routes.

## Developer onboarding

- README, Makefile, .env.example, and docs are extensive.
- `make setup` and documented commands exist.
- Local runtime dependencies are not currently running.
- `.worktrees` pollution complicates local test/lint execution.

## Release readiness

- Not production-ready.
- CI evidence is missing.
- Integration tests not run.
- Native/device acceptance not run.
- Dependency advisories unresolved.

## Testing/build score: 72/100

Rationale: unit tests and builds pass, but coverage thresholds are low, CI evidence is missing, and tooling is polluted by worktrees.