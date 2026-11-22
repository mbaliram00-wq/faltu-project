# Architecture boundary hardening — 2026-11-22

**Status:** Partial — source guard and fixture tests authored; current-branch full workspace check not executed.

**Repository:** `mbaliram00-wq/faltu-project`  
**Base:** `master` at `daa5b9ac271e6fdf654f9df985ea00a987c93db2`  
**Change scope:** Architecture quality gate, documentation and regression fixtures only. No order, payment, stock, city, PSP, database schema, migration or runtime route behavior changed.

## Observed from current source

- Faltu runs an Express modular monolith, Prisma/PostgreSQL and a separate WebSocket gateway. `apps/backend/monolith/src/server.ts` owns domain composition and injected cross-domain effects.
- `docs/scripts/check-workspace.mjs` already rejects `package.json` declarations of sibling `@faltu/modules/*` dependencies. It does **not** inspect actual TypeScript imports/re-exports.
- `tsconfig.json` allows `@faltu/modules/*` path aliases. TypeScript imports and relative path traversal can therefore create a cross-domain compile-time dependency without appearing in `package.json`.
- The root `pnpm verify` executes `pnpm check:workspace`. The new check is wired into that existing gate rather than introducing a service, dependency graph database, or new CI job.
- Open draft branches PR #284 (order/payment/inventory), #300 (city money), #302 (city drafts) contain behavior changes and remain **unverified separately**. They were not merged into this minimal architecture guard.

## Implemented

1. `docs/scripts/check-module-boundaries.mjs` scans TypeScript source under each `packages/modules/<name>/src` using the existing TypeScript parser. It flags static import/export references, type imports, TypeScript `import X = require(...)`, literal dynamic imports, literal `require` / `require.resolve`, and relative paths that cross into another sibling domain module. Scoped package aliases with `..` segments are normalized before comparison.
2. Each diagnostic names the owning domain, source path and line, and forbidden import. The check is read-only and exits nonzero on an identified violation.
3. `docs/scripts/check-module-boundaries.test.mjs` uses disposable temporary directories and `node:test` to cover seven forbidden syntactic forms, relative traversal, allowed same-domain/shared imports, and comments/template strings.
4. `pnpm check:module-boundaries` runs fixture tests followed by the real source scan. `pnpm check:workspace` now includes it; `pnpm check:monorepo` and `pnpm verify` inherit this gate.
5. Updated `AGENTS.md` and `docs/BACKEND_CANONICAL.md` to document the enforceable dependency direction.

## Verification record

- **Synthetic, local-only:** executed a version of the guard and the five fixture cases with Node v22.16.0 and an available system TypeScript install. All five fixture cases passed. This does **not** establish that the checked-in script runs with repository dependencies, the supported Node >=24.3.0, or against the entire Faltu source tree.
- **GitHub:** changes authored on a branch based on `master`, not merged. Only source readback is available from the connector.
- **Not executed:** `pnpm check:module-boundaries`, `pnpm check:workspace`, `pnpm check:monorepo`, `pnpm verify`, monolith build, exact-head CI, PostgreSQL, browser or physical Android device checks.
- **CI dependency:** GitHub Actions runner allocation incident #54 prevents evidence-backed full validation.

## Limitations and remaining risks

- This is a compile-time **dependency** check, not an ownership checker for Prisma queries across domains, an authorization proof, or a runtime transaction verification.
- Computed dynamic imports that do not contain a static module path are outside this check's detection scope. Reviewer inspection and operational tests remain necessary.
- The AST scanner intentionally ignores generated files and emitted JavaScript; package source is TypeScript and `check:workspace` continues to validate manifests separately.
- No module was extracted, duplicated or renamed. The monolith's money/order/inventory invariants remain unchanged.
- Broader review of cross-domain database writes, event/dispatch idempotency and oversized `server.ts` composition can proceed as **separate, small PRs** after required gates are available. Do not combine this guard with the 225+ commit reliability branch.

## Acceptance and owners

| Owner (role; not invoked as an autonomous agent) | Acceptance |
| --- | --- |
| Product / architecture lead | Modular monolith retained; no unnecessary service or API introduced |
| Backend / order / inventory / payment reviewers | Source modules cannot directly import another domain; composition root remains the boundary |
| QA / reliability | Five fixture cases pass with pinned dependencies and current-head scanner reports no violations |
| Security | No new secret handling, runtime execution of scanned source or credential exposure |
| DevOps | Exact-head `pnpm check:workspace` + `pnpm verify` on restored Actions runner; release gate not bypassed |

**Merge gate:** Keep the PR draft until source scan, workspace, full tests/build and CI are verified against the same head. If existing violations appear, fix their ownership by injecting typed interfaces rather than suppressing the rule or adding a broad exception.
