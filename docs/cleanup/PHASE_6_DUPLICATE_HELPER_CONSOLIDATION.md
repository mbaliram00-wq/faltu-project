# Phase 6 — consolidate duplicated operator ID formatting

**Date:** 2026-11-05  
**Status:** Implemented on a focused branch; tests/builds/CI pending  
**Scope:** Share only identical presentation formatting while preserving role-specific confirmation semantics.

## Finding

The exact `shortTarget(id)` function (first eight characters plus an ellipsis for longer strings) was duplicated in five app files:

- `apps/admin-mobile/src/lib/action-safety.ts`
- `apps/admin-web/src/lib/action-safety.ts`
- `apps/picker-mobile/src/lib/action-safety.ts`
- `apps/support-mobile/src/action-safety.ts`
- `apps/support-web/src/lib/action-safety.ts`

Four of these apps already depend on `@faltu/utils`. `support-mobile` does not; adding the shared package solely for this helper would introduce a new workspace dependency and its transitive runtime dependency surface into a thin app. Its local copy is intentionally retained for now.

## Implemented

- Added the presentation-only helper at `packages/utils/src/ids.ts`.
- Exported it through the existing `@faltu/utils/ids` package subpath.
- Replaced duplicated implementations in admin-mobile, admin-web, picker-mobile and support-web with an import and compatibility re-export.
- Kept the existing `actionImpact` functions, action unions, tones, confirmation wording, money-moving warnings and role-specific action sets local and unchanged.
- Added three unit tests for short IDs, long IDs and the exact 8-character boundary.
- Updated the generated test catalog and the utils module documentation.

## Safety boundaries

The shortened ID is for display only. It must not be used for API requests, database keys, lookup, persistence, authorization or audit records. The original `actionImpact` call signatures remain unchanged.

No support-mobile app dependency was added. No application, role, route, permission, backend module or infrastructure service was removed.

## Verification required

```bash
pnpm vitest run packages/utils/src/ids.test.ts
pnpm vitest run apps/admin-mobile/src/lib/action-safety.test.ts
pnpm vitest run apps/admin-web/src/lib/action-safety.test.ts
pnpm vitest run apps/picker-mobile/src/lib/action-safety.test.ts
pnpm vitest run apps/support-web/src/lib/action-safety.test.ts
pnpm --filter @faltu/utils build
pnpm check:docs
pnpm verify
```

These commands have not been executed in this remote GitHub session. Keep the PR draft until unit tests, package build and repository checks execute successfully on an allocated runner.

## Deferred

- `support-mobile` consolidation is deferred to avoid introducing `@faltu/utils` solely for one small function. Revisit only when the support-mobile app already needs the shared package or a larger set of identical utilities is ready to move.
- Other action-safety implementations are deliberately not unified: admin, picker and support action kinds, risk tiers and consequences are not interchangeable.
