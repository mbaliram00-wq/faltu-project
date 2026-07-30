# ADR-003: pnpm Monorepo with Turborepo

**Status:** Superseded by [ADR-033](033-pnpm-workspaces-monorepo.md)
**Date:** 2026-03-15
**Last Updated:** 2026-07-25
**Superseded:** 2026-07-25

> **Canonical write-up:** [ADR-033: pnpm Workspaces Monorepo](033-pnpm-workspaces-monorepo.md).
> Ops guide: [MONOREPO.md](../MONOREPO.md).

## Context

Multiple apps and shared packages require a monorepo. Options evaluated: polyrepo, Nx, Turborepo + pnpm.

## Decision (historical)

Turborepo for task orchestration + pnpm workspaces for dependency management. Single lockfile. `pnpm@10.33.0` pinned.

## Evolution

Turborepo was used early and **removed** in favour of pnpm's built-in `--filter` and `-r` for task orchestration. The monorepo now uses **pnpm workspaces only**. ADR-033 is the current decision.

## Consequences (historical)

- **Gain:** Single install; workspace linking; CI caching.
- **Lose:** Large repo; shared-package blast radius.
- **Enforcement:** `npm` and `yarn` are not used.
