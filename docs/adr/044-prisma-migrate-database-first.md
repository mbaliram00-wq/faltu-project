# ADR-044: Prisma Migrate with Database-First Strategy

**Status:** Accepted (Updated 2026-07-22 for Prisma 7)
**Date:** 2026-07-22

## Context

The project previously used `prisma db push` for schema syncing, which creates an ad-hoc shadow
database state without a migration history. This is acceptable for rapid prototyping but lacks:
- Version-controlled migration artifacts
- Rollback capability
- Team collaboration on schema changes
- CI/CD integration for database changes

## Decision

Switch to `prisma migrate dev` for development and `prisma migrate deploy` for CI/CD production
deployments. All future schema changes must go through Prisma Migrate.

The existing `prisma/schema.prisma` is the single source of truth. Migrations are generated from
it and stored in `prisma/migrations/`.

### Prisma 7 Migration (2026-07-22)

Upgraded from Prisma 6 to Prisma 7 — an architectural breaking change:

1. **Generator:** Changed from `prisma-client-js` to `prisma-client` with explicit `output`
   (`../src/generated/prisma`). Generated client lives in the source tree, not `node_modules`.
2. **Driver adapter:** Mandatory for all databases. PostgreSQL uses `@prisma/adapter-pg` with
   `pg.Pool` for connection pooling, wired at `PrismaClient` construction.
3. **Configuration:** Moved from `package.json#prisma` and `datasource.url` in `schema.prisma`
   to a dedicated `prisma.config.ts` file with `defineConfig` from `prisma/config`.
4. **Import path:** Changed from `@prisma/client` to the generated path
   (`./generated/prisma/client.js`).
5. **Architecture:** Rust query engine removed. Pure TypeScript + WASM query compiler.
   Bundle size reduced ~90% (14MB → 1.6MB).
6. **Postinstall:** `prisma generate` runs on `pnpm install` and works without `DATABASE_URL`
   set (uses fallback URL from `prisma.config.ts`).

## Consequences

- **Positive:** Migration history is version-controlled, enabling rollbacks, reviewable schema
  changes, and deterministic CI/CD database updates.
- **Positive:** Schema drift detection via `prisma migrate diff` and `prisma migrate status`.
- **Positive:** Smaller deployment footprint (no Rust binary bundled).
- **Neutral:** Existing development databases must be recreated or baselined with
  `prisma migrate dev` against an empty database.
- **Neutral:** All existing PrismaClient imports changed from `@prisma/client` to generated path.
- **Negative:** Driver adapter is mandatory — cannot use PrismaClient without `@prisma/adapter-pg`
  or `accelerateUrl`.
- **Resolution path:** To baseline an existing dev database, run:
  1. `prisma migrate diff --from-empty --to-schema-datamodel prisma/schema.prisma --script > baseline.sql`
  2. Apply `baseline.sql` to the target database
  3. `prisma migrate resolve --applied baseline`
