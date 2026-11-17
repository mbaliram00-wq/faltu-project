# Documentation Standards

**Last Updated:** 2026-11-17
**Status: Implemented** — normative for all Faltu docs work

| Document | Role |
| --- | --- |
| [documentation-excellence.md](./documentation-excellence.md) | **Master framework** — mission, principles, IA, lifecycle, continuous loop, definition of done |
| [documentation-quality.md](./documentation-quality.md) | Short author/reviewer checklist |
| [api-documentation.md](./api-documentation.md) | Public HTTP API documentation excellence (OpenAPI + API.md) |
| [module-documentation.md](./module-documentation.md) | **Module documentation excellence** — domain/shared package references under `docs/modules/` |
| [SWIGGY_BACKEND_PATTERNS.md](./SWIGGY_BACKEND_PATTERNS.md) | Public Swiggy backend patterns, source caveats and Faltu modular-monolith adaptations |
| [liquid-glass.md](./liquid-glass.md) | **Liquid Glass standard** — functional-layer glass rules, platform policy, budgets, a11y |
| [documentation-audit-report.md](./documentation-audit-report.md) | Historical audit report — superseded by `docs/audit/` gap analyses |

Current audit evidence: [DOCUMENTATION_AUDIT_2026-11-17.md](../audit/DOCUMENTATION_AUDIT_2026-11-17.md).

## Continuous loop

```bash
# After any code or docs change:
pnpm verify                 # typecheck test lint build api-contract docs
# or:
pnpm check:api-contract     # OpenAPI ↔ Express routes ↔ API.md
pnpm check:env-docs         # Stage 1 getEnv() keys ↔ .env.example ↔ ENV.md
pnpm check:workspace        # package naming, exports, module boundaries
pnpm check:monorepo         # workspace + api + env + docs
pnpm check:docs             # Status labels, links, fences, truth docs (+ env + api + workspace)
```

1. Discover live behavior (`IMPLEMENTATION_STATUS`, code)
2. Align docs and examples (including `seed-ids.ts`)
3. Label **Status**
4. Prove with `pnpm verify`
5. Record contract changes in `CHANGELOG.md`

## Code + docs in the same PR

When a **behavior surface** changes (public HTTP, env, schema, flags, ops, authz, or live Status claims), update docs
in the same PR. **Required map:** HTTP → `API.md` + `openapi.yml`; env → `.env.example` + `ENV.md`. Carve-outs apply
for tests-only, lockfile-only, and behavior-identical refactors.

Full rule (not a second framework): [../CONTRIBUTING.md#code-and-documentation-same-pr](../CONTRIBUTING.md#code-and-documentation-same-pr).

## Related

- [../README.md](../README.md) — documentation index
- [../ONBOARDING.md](../ONBOARDING.md) — engineer path clone → first API call
- [../API.md](../API.md) — live API reference
- [../IMPLEMENTATION_STATUS.md](../IMPLEMENTATION_STATUS.md) — live vs planned
- [../CONTRIBUTING.md](../CONTRIBUTING.md) — PR workflow including docs + behavior-surface rule
