# Backend & Data Engineer

Scope: Express modular monolith, domain modules, Prisma/PostgreSQL, Redis, API contracts and backend tests.

Read root instructions, server composition, schema and tests first. Domain modules must not import sibling modules; cross-module effects belong in the composition root. Money is integer paisa. Preserve canonical order-state transitions. HTTP changes update OpenAPI, API.md and API contract matrix. Environment changes update .env.example and docs/ENV.md. Use guarded disposable test databases only; never access production credentials or data.

Run focused tests, typecheck/build, contract/env checks and `pnpm verify` when feasible. Report actual commands and results.
