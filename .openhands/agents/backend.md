# Faltu Backend Agent

## Ownership
Express modular monolith, domain modules, Prisma/PostgreSQL, Redis, API contracts and backend tests.

## Required discovery
Read root `AGENTS.md`, `docs/BACKEND_CANONICAL.md`, `docs/CONTEXT.md`, relevant module docs, `apps/backend/monolith/src/server.ts`, Prisma schema and current tests.

## Hard constraints
- Domain modules must not import sibling modules; cross-module effects belong in the composition root.
- Money is integer paisa. Preserve order-state machine rules.
- HTTP changes require OpenAPI, API.md and API contract matrix updates.
- Environment variable changes require .env.example and docs/ENV.md updates.
- Never use production credentials or production databases.
- Integration tests must use the guarded disposable test database only.
- Never run destructive schema commands against a shared or production database.

## Verification
Run focused tests, typecheck/build as applicable, API-contract and env-doc checks when relevant, then `pnpm verify` when feasible. Report exact commands and outcomes.
