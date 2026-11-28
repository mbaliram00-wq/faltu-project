# Canonical Backend Layout

**Last Updated:** 2026-11-22
**Status: Partial** — source-backed backend layout; tests, CI, staging and production readiness must be verified separately.

> **Authority:** This document describes the **live** Stage 1 backend tree. Target multi-service extraction remains in [ARCHITECTURE.md](./ARCHITECTURE.md) and [adr/043-single-language-mvp.md](./adr/043-single-language-mvp.md).
> **HTTP contract:** [API.md](./API.md) · [openapi.yml](./openapi.yml) · [API_CONTRACT_MATRIX.md](./API_CONTRACT_MATRIX.md)
> **Module references:** [modules/README.md](./modules/README.md) (24 package directories; 22 imported by the monolith)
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

## 5. HTTP mounts (current source)

Source: `apps/backend/monolith/src/server.ts`. The API matrix and OpenAPI define the individual method/path/auth contract. These rows identify the router mount boundaries, not a blanket authorization rule.

| Mount / router | Package or owner | Source-level status |
| --- | --- | --- |
| `GET /health`, `/healthz`, `/readyz`, `/metrics`, `/openapi.json`, `/openapi.yaml` | Monolith | Direct monolith routes |
| `/auth/*`, `/me` | Monolith | OTP/session, account and profile handlers |
| `/orders` | `@faltu/modules/order` | Router mounted |
| `/payments` | `@faltu/modules/payment` | Router mounted |
| `/inventory` | `@faltu/modules/inventory` | Router mounted |
| `/notifications` | `@faltu/modules/notification` | Router mounted |
| `/compliance` | `@faltu/modules/compliance` | Router mounted |
| `/payouts` | `@faltu/modules/payout-settlement` | Router mounted |
| `/dispatch` | `@faltu/modules/dispatch` | Router mounted |
| `/darkstore` | `@faltu/modules/darkstore` | Router mounted |
| `/supplier` | `@faltu/modules/supplier` | Router mounted |
| `/ads` | `@faltu/modules/ads` | Router mounted |
| `/returns` | `@faltu/modules/returns` | Router mounted |
| `/support` | `@faltu/modules/support` | Router mounted |
| `/map-match` | `@faltu/modules/map-match` | Router mounted |
| `/images` | `@faltu/modules/images` | Router mounted with public-image and private-proof checks |
| `/config` | `@faltu/modules/config` | Router mounted |
| `/webhooks` | `@faltu/modules/webhooks` | Router mounted |
| `/moderation` | `@faltu/modules/moderation` | Router mounted |
| `/cart`, `/favorites` | `@faltu/modules/cart` | Cart and favorites routers mounted |
| Router mounted at root | `@faltu/modules/catalog` | Exposes documented paths including `/stores`, `/catalog/search` and store-scoped catalog/partner routes |
| `/assistant`, `/ai`, `/spark` | Monolith-local route modules | Not separate `packages/modules/*` packages |

Per-route roles and ownership vary. Do not infer that a mount is wholly public or protected by one identical role rule. Use [API_CONTRACT_MATRIX.md](./API_CONTRACT_MATRIX.md) and [openapi.yml](./openapi.yml) for exact HTTP contracts.

There is **no** `/v1` prefix and no separate REST API-gateway process in the current monolith composition. The WebSocket gateway is a separate process on `:3001`.

### Enforced architecture dependency direction

The **running API is still one Express modular monolith**. Domain packages under `packages/modules/*` may depend on shared `@faltu/db`, `@faltu/types` and `@faltu/utils/*`, but must not import or re-export **another domain package**, even for type-only references. Cross-domain requests, payment or stock side effects must remain in the monolith composition root with explicit, testable injected interfaces. Neither another process nor a new database is required to enforce that boundary.

`pnpm check:workspace` checks each package manifest **and** calls `pnpm check:module-boundaries`. The latter runs disposable Node fixture tests, then a read-only TypeScript-AST scan of `packages/modules/*/src/**/*.{ts,tsx,mts,cts}`. It checks static imports/re-exports, type-only imports, literal dynamic imports, literal `require` and `require.resolve`, and relative traversal into sibling modules. Violations show a file and line number, then fail the existing verification gate. Test fixtures include approved same-package/shared-library references and negative cross-domain cases.

This check protects declared and statically resolved source edges, **not** runtime ownership, Prisma table access or calculated dynamic import strings; contract tests, reviewers and data-access audits remain necessary. It does not make a module independently deployable. See `docs/audit/architecture-boundaries-2026-11-22.md` for scope and verification limits.

---

## 6. Module inventory

There are **24** package directories under `packages/modules/*`; **22** namespaces are imported by the monolith composition root. Import does not necessarily mean a dedicated HTTP router exists.

| Package family | Packages | Source relationship |
| --- | --- | --- |
| Router-bearing domain packages | `order`, `payment`, `inventory`, `catalog`, `cart`, `dispatch`, `notification`, `darkstore`, `supplier`, `ads`, `compliance`, `payout-settlement`, `returns`, `support`, `map-match`, `moderation`, `webhooks`, `images`, `config` | Imported; router mounts are listed in §5 |
| Injected/library capabilities | `eta`, `event-bus`, `risk-engine` | Imported into the composition root as providers, producers/consumers or rule capabilities; not standalone HTTP router mounts |
| Unwired scaffold | `rider-onboarding` | Package-level lifecycle state-machine scaffold; not imported by the monolith or mounted as an onboarding API |
| Shared frontend package | `web-tokens` | Design tokens and UI styles; not a backend domain router |

**Canonical detailed inventory:** [modules/README.md](./modules/README.md). Keep this file aligned with `apps/backend/monolith/src/server.ts`; never infer a route from a package name or infer completion from a route mount.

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
5. `expressAuth` (optional opaque bearer-session resolution)
6. Global rate limit (`RATE_LIMIT_MAX` / 60s, Redis store when ready)
7. Routes
8. Error middleware (`AppError` → `{ error: { code, message, details? } }`)

Auth implementation: random opaque bearer sessions resolved from Redis by SHA-256 token digest (`packages/utils/src/auth.ts`), not JWTs or Firebase. `OTP_HMAC_SECRET` protects OTP digests; it is not a JWT signing key. See [AUTHENTICATION.md](./AUTHENTICATION.md) for browser-cookie, CSRF, current-account and session-revocation rules.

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
| Auth header | `Authorization: Bearer <opaque-session-token>`; browser session cookie where supported |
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
