# Canonical backend layout

**Last Updated:** 2026-07-21

**Status:** Accepted (2026-07-06) — Stage 1 monolith active; extraction triggers per [ADR-043](adr/043-single-language-mvp.md)

## Decision

| Layer | Canonical path | Role |
|---|---|---|
| Monolith (Stage 1) | `apps/backend/monolith/` | Single Express process, 8 domain modules on `:3000` |
| WS Gateway | `apps/backend/ws-gateway/` | Real-time push via WebSocket, Firestore fallback (`:3001`) |
| HTTP microservices (Stage 2+) | `apps/backend/{service}/` | Extracted from monolith modules per ADR-043 triggers |
| Domain modules | `packages/modules/*/` | 5-file layering — extract by copying dir + wrapping Express |
| Shared packages | `packages/*` (`@faltu/types`, `@faltu/db`, ...) | Types, Prisma, state machines |
| Legacy tree | ~~`services/**`~~ | Removed 2026-07-09. Git history only |

## Order lifecycle

- **ADR-001** append-only `order_events` is implemented in **`packages/modules/order`** using
  **`@faltu/order-state-machine`**. In Stage 1, all modules mount inside the monolith process.

## Client contract

- All Expo apps: `EXPO_PUBLIC_API_URL` → monolith origin (`:3000`); RTK in `@faltu/api` with shared auth registration
  (`RtkAuthRegistration`, `createFirebaseIdTokenProvider`).

## Service layering

All domain modules follow a consistent **5-file layering pattern** in `src/`:

| File | Purpose |
|---|---|
| `types.ts` | Domain types, interfaces |
| `validators.ts` | Zod schemas for request validation |
| `repository.ts` | Data access (in-memory for MVP, Prisma later) |
| `service.ts` | Business logic (no HTTP awareness) |
| `routes.ts` | Express Router, request validation, response formatting |

The monolith (`apps/backend/monolith/src/server.ts`) imports each module's `routes.ts` and mounts the router at a path prefix. No shared code across modules — extraction is a file-copy operation.

See ADR-004 for full rationale.

## Migration status

| Module | Path | Status | Extraction Trigger |
|---|---|---|---|
| Order | `packages/modules/order/` | Active | p99 > 200ms OR GC pause > 5% |
| Payment | `packages/modules/payment/` | Active | p99 > 200ms OR CPU-bound loop > 100ms |
| Dispatch | `packages/modules/dispatch/` | Active | p99 > 200ms OR GC pause > 5% |
| Inventory | `packages/modules/inventory/` | Active | p99 > 200ms |
| Picker | `packages/modules/picker/` | Active | p99 > 200ms |
| Notification | `packages/modules/notification/` | Active | p99 > 200ms |
| User | `packages/modules/user/` | Active | p99 > 200ms |
| Catalog | `packages/modules/catalog/` | Active | p99 > 200ms |

## Extraction pathway

1. Module crosses its trigger threshold (measured over 7-day rolling window)
2. Create `apps/backend/{module-name}/` with target language (Go/Rust/TS)
3. Implement the same `service.ts` interface in the target language
4. Archive the TS module at `packages/modules/{module-name}/` as reference implementation
5. Update monolith `server.ts` to remove the extracted module's route

See [ADR-043](adr/043-single-language-mvp.md) for full extraction criteria and language mapping.
