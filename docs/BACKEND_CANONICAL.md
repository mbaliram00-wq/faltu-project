# Canonical Backend Layout

**Last Updated:** 2026-07-25
**Status: Implemented (Stage 1)** — matches `apps/backend/*` and `packages/modules/*` as mounted today.

> **Authority:** This document describes the **live** Stage 1 backend tree. Target multi-service extraction remains in [ARCHITECTURE.md](./ARCHITECTURE.md) and [adr/043-single-language-mvp.md](./adr/043-single-language-mvp.md).
> **HTTP contract:** [API.md](./API.md) · [openapi.yml](./openapi.yml) · [API_CONTRACT_MATRIX.md](./API_CONTRACT_MATRIX.md)
> **Module references:** [modules/](./modules/) (order · payment · inventory · utils · db)
> **Also:** [MONOREPO.md](./MONOREPO.md) · [ERROR_HANDLING.md](./ERROR_HANDLING.md) · [DATA_MIGRATION.md](./DATA_MIGRATION.md) · [AUTHENTICATION.md](./AUTHENTICATION.md)

---

## 1. Purpose

Define where backend code lives, which modules are mounted, and how new domain logic should be added without inventing a second layout.

---

## 2. Scope

| In scope | Out of scope |
| --- | --- |
| Stage 1 monolith HTTP API | Stage 2 microservices under `apps/backend/{service}/` (not present) |
| WS gateway process | Client apps, mobile SDKs |
| Domain modules under `packages/modules/*` | Aspirational modules not in the workspace |

---

## 3. Audience

Backend engineers, API consumers reading server layout, reviewers checking PR placement.

---

## 4. Process layout

| Layer | Canonical path | Role | Port (default) |
| --- | --- | --- | --- |
| Monolith (Stage 1) | `apps/backend/monolith/` | Express HTTP API; mounts domain routers | `3000` (`PORT`) |
| WS Gateway | `apps/backend/ws-gateway/` | WebSocket fan-out via Redis pub/sub; `GET /health` | `3001` |
| Domain modules | `packages/modules/{order,payment,inventory}/` | Domain logic + routers | Mounted in monolith |
| Shared utils | `packages/utils/` | Auth, env, error, validate, logger | Library |
| Shared types | `packages/types/` | `OrderStatus`, paisa helpers | Library |
| Database | `packages/db/` | Prisma schema + client | Library |
| Legacy `services/**` | — | Removed; git history only | — |

---

## 5. HTTP mounts (live)

Source: `apps/backend/monolith/src/server.ts`

| Mount | Module package | Auth |
| --- | --- | --- |
| `GET /health` | Monolith | None |
| `GET /openapi.json` | Monolith | None |
| `GET /openapi.yaml` | Monolith | None |
| `/orders` | `@faltu/modules/order` | JWT (`requireAuth`) |
| `/payments` | `@faltu/modules/payment` | JWT |
| `/inventory` | `@faltu/modules/inventory` | JWT |
| `/notifications` | `@faltu/modules/notification` | JWT |
| `/dispatch` | `@faltu/modules/dispatch` | JWT (ops) |

There is **no** `/v1` prefix and no separate API gateway process in Stage 1.

Also on monolith (not separate packages): `GET /me`, `GET /stores`, `GET /stores/:id/products`.

---

## 6. Module inventory

| Module | Path | Mounted | Doc |
| --- | --- | --- | --- |
| Order | `packages/modules/order/` | Yes `/orders` | [modules/order.md](./modules/order.md) |
| Payment | `packages/modules/payment/` | Yes `/payments` | [modules/payment.md](./modules/payment.md) |
| Inventory | `packages/modules/inventory/` | Yes `/inventory` | [modules/inventory.md](./modules/inventory.md) |
| Notification | `packages/modules/notification/` | Yes `/notifications` | [modules/notification.md](./modules/notification.md) |
| Dispatch | `packages/modules/dispatch/` | Yes `/dispatch` | [modules/dispatch.md](./modules/dispatch.md) |
| Utils / DB / Types | `packages/{utils,db,types}/` | Library | [modules/](./modules/) |
| Catalog | `packages/modules/catalog/` | Yes `/stores`, `/catalog/search` | [modules/catalog.md](./modules/catalog.md) |
| Cart | `packages/modules/cart/` | Yes `/cart` | [modules/cart.md](./modules/cart.md) |
| Picker, User | — | Planned | — |

**Normative module docs:** [modules/README.md](./modules/README.md) · [standards/module-documentation.md](./standards/module-documentation.md).

---

## 7. Module layering pattern

Domain modules use consistent `src/` layering ([module-documentation.md](./standards/module-documentation.md)):

| File | Purpose |
| --- | --- |
| `types.ts` | Domain types |
| `validators.ts` | Zod request schemas (when present) |
| `repository.ts` | Prisma / data access |
| `service.ts` | Business logic (no HTTP) |
| `routes.ts` | Express Router, auth, validation, status codes |
| `index.ts` | Package exports |

The monolith imports each module’s router and mounts it at a path prefix. Prefer keeping domain logic out of `server.ts`. **Modules must not import each other** in Stage 1.

---

## 8. Cross-cutting middleware (monolith)

Order of application (simplified):

1. Helmet, CORS (`API_URL` origin), compression
2. JSON body parser (1mb)
3. `X-Request-Id` assignment
4. Request logging on finish
5. `expressAuth` (optional JWT parse)
6. Global rate limit (`RATE_LIMIT_MAX` / 60s, Redis store when ready)
7. Routes
8. Error middleware (`AppError` → `{ error: { code, message, details? } }`)

Auth implementation: HS256 JWT via `OTP_HMAC_SECRET` (`packages/utils/src/auth.ts`). Not Firebase on the monolith today.

---

## 9. Order lifecycle

- Transitions enforced in `packages/modules/order/src/state-machine.ts`
- Events appended as `OrderEvent` rows
- Domain narrative: [ORDER_STATE_MACHINE.md](./ORDER_STATE_MACHINE.md)
- HTTP: `PATCH /orders/:id/status` — illegal transition currently surfaces as `404` (see API.md)

---

## 10. Client contract

| Topic | Stage 1 reality |
| --- | --- |
| Base URL | Monolith origin (`http://localhost:3000`) |
| Auth header | `Authorization: Bearer <JWT>` |
| Success body | Bare resource / array (no `{ data }` envelope) |
| Errors | `{ error: { code, message, details? } }` |
| Money | Integer paisa fields |
| IDs | UUIDs |

Full reference: [API.md](./API.md).

---

## 11. How to add a domain endpoint

1. Implement in `packages/modules/<domain>/src/`
2. Mount in monolith if new prefix
3. Update `docs/openapi.yml`, `docs/API.md`, `docs/API_CONTRACT_MATRIX.md`
4. Run `pnpm check:api-contract`
5. Follow [standards/api-documentation.md](./standards/api-documentation.md) and [standards/documentation-excellence.md](./standards/documentation-excellence.md)

---

## 12. Extraction (Stage 2+)

Modules may be extracted into separate processes when measured triggers fire (see ADR-043). Until then, do not document separate service ports as live.

---

## 13. References

| Document | Role |
| --- | --- |
| [API.md](./API.md) | Live HTTP API |
| [IMPLEMENTATION_STATUS.md](./IMPLEMENTATION_STATUS.md) | Live vs planned |
| [ARCHITECTURE.md](./ARCHITECTURE.md) | Broader / target architecture |
| [SETUP.md](./SETUP.md) | Local run |
| [ENV.md](./ENV.md) | Environment variables |
| [adr/015-modular-monolith-first.md](./adr/015-modular-monolith-first.md) | Modular monolith decision |
| [adr/043-single-language-mvp.md](./adr/043-single-language-mvp.md) | Single-language Stage 1 |
