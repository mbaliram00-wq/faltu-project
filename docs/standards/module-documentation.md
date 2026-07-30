# Module Documentation — WerOne

**Last Updated:** 2026-07-25
**Status: Implemented** (normative for this monorepo)

> Parent: [documentation-excellence.md](./documentation-excellence.md) · Index: [../modules/README.md](../modules/README.md)
> Architecture: [../BACKEND_CANONICAL.md](../BACKEND_CANONICAL.md) · [ADR-015 modular monolith](../adr/015-modular-monolith-first.md)

---

## What a “module” is here

In WerOne **Stage 1**, a domain module is:

- A **pnpm workspace package** under `packages/modules/<name>` (`@faltu/modules/<name>`)
- An Express **Router** exported from `src/index.ts` and **mounted** on `@faltu/monolith`
- **Not** a separate deployable process (extraction is Planned — ADR-034)

Shared libraries (`@faltu/utils`, `@faltu/db`, `@faltu/types`) are also documented under `docs/modules/` even though they are not route mounts.

```text
apps/backend/monolith  ──mounts──►  packages/modules/{order,payment,inventory}
         │                                    │
         ├── @faltu/utils  (auth, env, error, logger, validate)
         ├── @faltu/db     (prisma)
         └── @faltu/types  (OrderStatus, Paisa)
```

## Hard rules (project-specific)

1. **Code wins.** Live claims must match `packages/**` and mounts in `apps/backend/monolith/src/server.ts`.
2. **HTTP SSOT is API.md + openapi.yml.** Module docs summarize routes; they do not re-spec every field.
3. **Money is paisa integers** ([ADR-005](../adr/005-paisa-arithmetic.md)). Never document rupee floats as stored values.
4. **No event bus in Stage 1.** Do not document published Kafka/Redpanda topics as live. DB `OrderEvent` ≠ bus event.
5. **No `/v1` prefix.** Paths are unversioned (`/orders`, not `/v1/orders`).
6. **Status labels:** Implemented · Partial · Planned · Historical · Superseded only.
7. **Cross-module side effects are explicit.** Today payment confirm does **not** advance order status — say so.

## Layering pattern (required for domain modules)

| File | Role in WerOne |
| --- | --- |
| `routes.ts` | Express router, `requireAuth`, `validate`, status codes |
| `service.ts` | Business orchestration (no `req`/`res`) |
| `repository.ts` | Prisma only (when used) |
| `validators.ts` / Zod in routes | Request schemas |
| `types.ts` | Domain types for this package |
| `index.ts` | Public exports only |
| pure helpers | e.g. `state-machine.ts`, `aggregate.ts`, `access.ts`, `refund-engine.ts` |

## Where docs live

| Artifact | Path |
| --- | --- |
| Module reference | `docs/modules/<name>.md` |
| Index | `docs/modules/README.md` |
| Package pointer | `packages/.../README.md` → module doc |
| HTTP contract | `docs/API.md` + `docs/openapi.yml` |

## Required outline for WerOne module docs

Use this order. **Skip sections that do not apply** (do not fill with “N/A” walls).

```markdown
# <Name> Module

**Last Updated:** YYYY-MM-DD
**Status: Implemented | Partial | Planned**
**Package:** `@faltu/...`
**Path:** `packages/...`
**Mount:** `/…` on monolith | *(library — no mount)*

> Links: API.md (if HTTP) · IMPLEMENTATION_STATUS · related domain doc

## Fit in Stage 1
## Responsibilities
## Code map
## Public exports
## HTTP surface          # or "No HTTP mount"
## Domain rules
## Data (Prisma models)
## Cross-module behavior  # how this interacts with other modules
## AuthN / AuthZ
## Errors
## Tests
## How to change this module
## Known limitations
## Planned (not live)
## References
## Changelog
```

Optional diagrams: mount path, create/confirm sequence, state graph (link ORDER_STATE_MACHINE if large).

## Minimum checklist before merge

- [ ] Package name/path/mount match monorepo
- [ ] Layering files listed match disk
- [ ] Exports match `src/index.ts`
- [ ] Routes match API.md / OpenAPI if HTTP
- [ ] AuthZ matches `routes.ts`
- [ ] Limitations include real footguns (e.g. price 0, no order↔payment auto-link)
- [ ] Planned work does not read as Implemented
- [ ] `pnpm check:docs` passes

## After code changes

```bash
pnpm --filter @faltu/modules/<name> build   # or pnpm build:packages
pnpm test
pnpm check:api-contract   # if routes/OpenAPI changed
pnpm check:docs
# bump Changelog in docs/modules/<name>.md
```
