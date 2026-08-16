# Documentation Gap Analysis — 2026-08-14

**Status: Historical** — point-in-time audit; fixes listed under "Applied" already landed in the same change set.

Scope: docs ↔ code consistency + usability of docs for AI coding agents. Supersedes
[documentation-gap-analysis-2026-07-25.md](./documentation-gap-analysis-2026-07-25.md).

## Method

1. Mechanical gates: `pnpm check:docs`, `check:api-contract`, `check:env-docs`, `check:workspace`.
2. Filesystem cross-check: every `docs/*.md` indexed in `docs/README.md`; every `packages/modules/*` accounted for in
   `IMPLEMENTATION_STATUS.md` / `modules/README.md`; ADR files ↔ `DECISIONS.md`; app dirs ↔ `CONTEXT.md`.
3. Spot-verification of doc claims against code (mounts in `apps/backend/monolith/src/server.ts`, workspace globs,
   app dirs).

## Gaps found → Applied fixes

| # | Gap | Fix |
| --- | --- | --- |
| 1 | **No `AGENTS.md`** — AI agents had no single entry point; rules scattered across 6+ docs | Created root `AGENTS.md`: truth hierarchy, commands, hard rules (paisa, state machine, module boundaries, contract/doc gates), live-vs-prototype, repo map |
| 2 | `DEV_INFRA.md` missing `**Status:**` (check:docs FAIL) and orphaned from index | Added status header; indexed in `docs/README.md` Setup & Development |
| 3 | Root `README.md` layout listed `apps/*-app, ad-platform/` — 10 shells + ad-platform deleted in 93cb085 | Layout line corrected; AGENTS.md row added to start table |
| 4 | `IMPLEMENTATION_STATUS.md` still listed deleted shells; missing `darkstore`, `trusted-otp`, `web-tokens`; silent on `private-label` vs `private-labels` duplicate | Rows removed/added; duplication flagged with "consolidate before further work" |
| 5 | `modules/README.md`: `config` missing from domain table (doc page existed); line 81 claimed catalog/dispatch/notification "Planned only" — contradicted own table; 32 prototype packages unacknowledged | Config row added; stale claim replaced with full prototype roster + "do not invent paths" list |
| 6 | `MONOREPO.md`: claimed "no Expo/Vite host" (9 Vite UIs + 9 Expo shells exist); package table missing 37 modules + 4 top-level packages; dependency graph showed 3 of 20+ monolith mounts; `pnpm-workspace.yaml` glob claim wrong (no `packages/*` glob, no `ad-platform`) | Header, package table, dep graph, and add-a-package steps corrected |
| 7 | `DECISIONS.md` ADR Numbering Map markdown broken (rows 001–020 mashed into single lines) | Table regenerated from disk (44 rows, titles from ADR files) |
| 8 | `CONTEXT.md` apps table predated web/mobile split — 21 on-disk app dirs undocumented | Added surface-suffix note (`-app` / `-web` / `-mobile`) + `supplier-onboarding-app` caveat |
| 9 | `standards/README.md` missing `documentation-audit-report.md` | Row added (marked historical) |

## Known code-side gaps (NOT docs — reported, not fixed here)

| Gap | Evidence | Suggested owner action |
| --- | --- | --- |
| `check:workspace` FAIL: `@faltu/modules/catalog` depends on sibling `@faltu/modules/search-rrf` | `packages/modules/catalog/package.json` | Either inline the RRF helper into catalog or grant an explicit exception in `docs/scripts/check-workspace.mjs` with an ADR note |
| 14 source routes not in OpenAPI (WARN only) — `/policy/decide`, `/orders/cx`, `/orders/:id/return/photo`, `/dispatch/reposition-suggestions`, `/dispatch/escalations*`, `/moderation/*` | `pnpm check:api-contract` | Policy says prototype mounts stay out of contract; decide per-route: document or mount behind `ENABLE_PROTOTYPES` |
| `packages/modules/private-label` (singular) duplicates `private-labels` | both exist in workspace | Consolidate; delete singular |

## Structural observations (for future docs work)

- 25 of 44 ADRs exist only as map entries in `DECISIONS.md` (no body section there) — acceptable: bodies live in
  `docs/adr/*.md`; `DECISIONS.md` is index + legacy archive. Do not duplicate.
- `docs/README.md` "Mobile developer" quick-nav points to specs marked Planned — accurate but should keep the
  *(specs — no app packages yet)* caveat while `*-mobile` shells remain thin.
- Docs system is otherwise healthy: truth hierarchy works, `check:docs` catches staleness mechanically, prototypes are
  honestly labeled. Main drift vector is **post-commit index updates** — run `pnpm check:monorepo` after any
  structural change.
