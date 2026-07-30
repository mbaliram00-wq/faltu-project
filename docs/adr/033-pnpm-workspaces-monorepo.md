# ADR-033: pnpm Workspaces Monorepo

**Status:** Accepted (canonical monorepo tool decision)
**Date:** 2026-07-18
**Last Updated:** 2026-07-25
**Supersedes:** [ADR-003](003-pnpm-turborepo-monorepo.md)
**Cross-reference:** [SETUP.md](../SETUP.md), [CONTRIBUTING.md](../CONTRIBUTING.md), [MONOREPO.md](../MONOREPO.md)

## Context

We need a monorepo tool for organizing the growing codebase: shared packages under `packages/` (`@faltu/ui`,
`@faltu/eslint-config`, `@faltu/tsconfig`, `@faltu/validators`, `@faltu/saga-patterns`), backend services under
`apps/backend/*`, and 9 React Native mobile apps. Requirements include fast install times, disk efficiency, and strict
dependency isolation to prevent accidental cross-package imports.

## Decision

Adopt pnpm workspaces as the monorepo tool. pnpm uses a content-addressable store for disk-efficient dependency
management, strict module resolution that prevents packages from importing undeclared dependencies, and fast parallel
installation.

- **Workspace root:** `pnpm-workspace.yaml` declaring `packages/*`, `apps/backend/*`, `apps/mobile/*`
- **Package sharing:** All `@faltu/*` packages referenced via workspace protocol
- **CI caching:** pnpm store cached across CI runs for sub-minute installs
- **Scripts:** `pnpm run --filter` for scoped execution across packages

## Consequences

- **Gain:** `@faltu/*` packages are shared across backend and mobile apps with workspace protocol — no separate publish
  workflow needed during development.
- **Gain:** Faster CI than npm (content-addressable store, parallel installs) and yarn (resolution algorithm, disk
  usage).
- **Lose:** Learning curve for team members unfamiliar with pnpm's strict resolution and `.pnpm` store model.

## Alternatives Considered

- **npm workspaces:** Slower install times, no content-addressable store (duplicate disk usage), loose dependency
  resolution allows phantom dependencies.
- **yarn workspaces:** Faster than npm but slower than pnpm; compatibility issues with some plugins and older package
  versions.
- **Bazel:** Overkill for current scale — adds significant build configuration complexity without proportional benefit
  for a JS/TS monorepo of this size.
