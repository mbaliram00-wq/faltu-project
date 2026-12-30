# Faltu API Reference

**Last Updated:** 2026-12-30
**Status:** Implemented
**API surface:** Stage 1 modular monolith
**OpenAPI:** [openapi.yml](./openapi.yml) · served at `/openapi.json` and `/openapi.yaml`
**Contract matrix:** [API_CONTRACT_MATRIX.md](./API_CONTRACT_MATRIX.md)
**Standard:** [standards/api-documentation.md](./standards/api-documentation.md)
**Sync check:** `pnpm check:api-contract`

---

## Contents

1. [Overview](#1-overview) (includes [demo seed data](#demo-seed-data-local))
2. [Purpose](#2-purpose)
3. [Scope](#3-scope)
4. [Intended Audience](#4-intended-audience)
5. [Base URL](#5-base-url)
6. [API Version](#6-api-version)
7. [Versioning Strategy](#7-versioning-strategy)
8. [Authentication](#8-authentication)
9. [Authorization](#9-authorization)
10. [Request Lifecycle](#10-request-lifecycle)
11. [Common Headers](#11-common-headers)
12. [Content Types](#12-content-types)
13. [Rate Limiting](#13-rate-limiting)
14. [Error Handling](#14-error-handling)
15. [Filtering](#15-filtering)
16. [Idempotency](#16-idempotency)
17. [Endpoints](#17-endpoints)
18. [SDK Support](#18-sdk-support)
19. [Changelog](#19-changelog)
20. [Deprecation Policy](#20-deprecation-policy)
21. [Version Compatibility](#21-version-compatibility)
22. [Security Considerations](#22-security-considerations)
23. [Troubleshooting](#23-troubleshooting)
24. [FAQ](#24-faq)
25. [References](#25-references)

---

## 1. Overview

Faltu is a hyperlocal delivery platform. In **Stage 1**, the public HTTP API is served by a single Express modular monolith (`apps/backend/monolith`). Domain logic lives in workspace modules under `packages/modules/*` and is mounted on the monolith process.

This document is the human-readable source of truth for the **implemented** public API. The machine-readable contract is [openapi.yml](./openapi.yml). If this document and the code disagree, treat the running handlers and Zod validators as correct and update the docs.

### Demo seed data (local)

Examples in this document use **fixed UUIDs** created by `pnpm eco db:seed` (`packages/db/prisma/seed.ts`). IDs are valid RFC 4122 UUID v4 so they pass Zod `.uuid()` validation.

| Entity | ID | Notes |
| --- | --- | --- |
| Buyer user | `11111111-1111-4111-8111-111111111111` | authenticated user id (`sub`) / `role: buyer` |
| Admin user | `99999999-9999-4999-8999-999999999999` | session identity / admin role |
| Store | `22222222-2222-4222-8222-222222222222` | Faltu Demo Store |
| Product | `33333333-3333-4333-8333-333333333333` | Amul Butter 100g @ **4500** paisa |
| Product 2 | `44444444-4444-4444-8444-444444444444` | Toned Milk 1L |
| Inventory | same store + product | `available: 42`, `reserved: 3` |

```bash
pnpm eco db:seed   # or: pnpm --filter @faltu/db db:seed
# In local development, create an opaque Redis-backed buyer session:
#   export TOKEN="$(pnpm mint-token buyer)"
```

Canonical constants: `packages/db/prisma/seed-ids.ts`.

### Conventions

| Topic | Rule |
| --- | --- |
| Identifiers | UUIDs (`String @id @default(uuid())` in Prisma) |
| Timestamps | ISO 8601 / RFC 3339 UTC strings (`createdAt`, `updatedAt`) |
| Money | Integer **paisa** only (`totalPaisa`, `amountPaisa`, `unitPricePaisa`, `pricePaisa`). ₹1 = 100 paisa |
| JSON fields | camelCase |
| Success body | Resource object or array — **no** `{ "data": ... }` envelope |
| Error body | `{ "error": { "code", "message", "details?" } }` |

---

## 2. Purpose

Enable clients (mobile apps, internal tools, integration tests, and future SDKs) to:

- Create and read buyer orders
- Transition order status through the formal state machine
- Create and confirm payments for orders
- Read inventory levels by store and product
- Probe service health (database and Redis)

---

## 3. Scope

### In scope (implemented)

| Mount path | Module | Endpoints |
| --- | --- | --- |
| `GET /health` | Monolith | Health check (DB + Redis aggregate) |
| `GET /healthz` | Monolith | Liveness probe (process alive, no dependency check) |
| `GET /readyz` | Monolith | Readiness probe (same DB + Redis gate as `/health`) |
| `GET /openapi.json` | Monolith | OpenAPI 3.1 (JSON) |
| `GET /openapi.yaml` | Monolith | OpenAPI 3.1 (YAML) |
| `/orders` | `@faltu/modules/order` | Create, get, list, transition status |
| `/payments` | `@faltu/modules/payment` | Checkout, get, confirm, refund, refund-advice, by-order, list, webhook |
| `/cart/quote` | `@faltu/modules/cart` | `POST`: read-only server-priced checkout quote (buyer/cart/options bound, 120-second expiry, no order or HARD stock reservation); when no city is supplied, production derives it from the persisted cart store, never Gurgaon; PREPAID refused with ONLINE_PAYMENT_UNAVAILABLE unless isolated YouPI sandbox enabled |
| `/inventory` | `@faltu/modules/inventory` | Get stock level |
| `/webhooks` | `@faltu/modules/webhooks` | Partner webhook CRUD (admin) — signed outbound delivery on order transitions |
| `/moderation` | `@faltu/modules/moderation` | Content moderation (admin) — moderate, blocklist CRUD, human review queue |

### Scope boundaries and contract authority

This document contains historical Stage 1 prose alongside routes added in later stages. Do **not** use the old Stage 1 list as evidence that a domain is absent: catalog, cart, search-related routes, dispatch, inventory operations, notifications, returns, support, partner operations, and other domain routers have since evolved. The current route inventory is [API_CONTRACT_MATRIX.md](./API_CONTRACT_MATRIX.md); machine-readable operations are in [openapi.yml](./openapi.yml). The implementation and validators in `apps/backend/monolith/src/server.ts` and `packages/modules/*/src/routes.ts` remain the final authority when docs disagree.

Faltu's product scope is **restaurant food delivery and grocery / quick commerce**. Dineout/table reservations, train-food ordering, travel concierge, B2B distribution, and unrelated Swiggy business lines are not Faltu API requirements. An architectural proposal, ADR, prototype or roadmap entry does not by itself make an endpoint public or implemented.

The payment webhook receiver `POST /payments/webhook` is part of the current route surface; see the Payments section below. For API versioning, use the current [API_VERSIONING.md](./API_VERSIONING.md) together with the live route implementation rather than relying on older Stage 1 statements.

---

## 4. Intended Audience

| Audience | Use this doc to |
| --- | --- |
| Frontend / mobile developers | Call the right paths, auth, and schemas |
| Backend engineers | Keep handlers, validators, and docs aligned |
| QA engineers | Build integration and contract tests |
| DevOps / SRE | Health checks, rate limits, error codes |
| Technical writers | Maintain this reference |
| External integrators | Integrate against sandbox or local stacks |

---

## 5. Base URL

| Environment | Base URL | Notes |
| --- | --- | --- |
| Local development | `http://localhost:3000` | Default `PORT` / `API_URL` from env |
| Production | Configure via deployment (`API_URL`) | No hard-coded production host in Stage 1 code |

All paths in this document are relative to the base URL (for example `POST /orders` → `http://localhost:3000/orders`).

---

## 6. API Version

| Property | Value |
| --- | --- |
| Path versioning | **None** — paths are unversioned (`/orders`, not `/v1/orders`) |
| Header versioning | Date-based `Accept-Version` negotiation is enforced; see [API_VERSIONING.md](./API_VERSIONING.md) |
| Document revision | 2026-11-14 (documentation date; not an API version identifier) |
| OpenAPI `info.version` | `0.1.0-stage1` |

---

## 7. Versioning Strategy

**Current:** Date-based `Accept-Version` header negotiation enforced on the monolith (see [API_VERSIONING.md](./API_VERSIONING.md)). Two versions: `2026-07-01` (oldest active, deprecated — Deprecation/Sunset headers) and `2026-08-01` (current); omitted header → oldest active. Responses carry `Faltu-Version` / `Faltu-Latest-Version`, RFC 9745 `Deprecation` and RFC 8594 `Sunset` headers, `410 version_sunset` / `400 unknown_version`. Per-version handler fork live on `GET /orders` — `Accept-Version: 2026-08-01` returns `{ orders, meta }` instead of the legacy bare array.

---

## 8. Authentication

### Mechanism

| Property | Current behavior |
| --- | --- |
| HTTP transport | `Authorization: Bearer <session-token>` |
| Access token | Opaque, randomly generated session token; it is **not a JWT** |
| Server-side session | Redis record keyed by the SHA-256 hash of the token |
| Access-session lifetime | 24 hours by default |
| Refresh token | Opaque, single-use token with a 7-day lifetime; successful refresh rotates it |
| OTP protection | OTP digests use HMAC-SHA256 with `OTP_HMAC_SECRET`; this secret is not a JWT signing key |

The monolith's `expressAuth` middleware resolves bearer tokens against Redis-backed sessions. A missing credential remains anonymous until a route applies its authentication guard. An invalid or expired bearer session returns `401 UNAUTHORIZED`.

Where supported by the route, browser clients can authenticate with the HttpOnly session cookie (`faltu_session` locally and `__Host-faltu_session` in production). Cookie-authenticated unsafe requests are subject to the CSRF guard and must send the matching `x-csrf-token` value. The exact cookie and bearer requirements are route-specific; use the route matrix rather than assuming every route in a mount has the same policy.

### Obtaining a session

For normal client sign-in, use the OTP flow:

1. `POST /auth/otp/send` requests an OTP for the normalized phone number. A configured SMS provider must accept the delivery request.
2. `POST /auth/otp/verify` verifies and consumes the code, then returns the session credentials and persisted role/store scope.
3. `POST /auth/refresh` consumes the one-time refresh token and rotates the session credentials.
4. `POST /auth/logout` revokes the session and clears supported browser cookies.

Restaurant partner onboarding starts with `POST /auth/partner/register`; the account and first outlet are completed by the partner OTP verification flow. See the authentication route rows below and [API_CONTRACT_MATRIX.md](./API_CONTRACT_MATRIX.md).

For local development only, `pnpm mint-token [role]` creates a Redis-backed session for a seeded demo identity and prints an opaque access token. It requires Redis and built workspace packages. It bypasses OTP delivery and must not be used as a production login mechanism. Supported roles in the helper are `buyer`, `admin`, `partner`, `picker`, `packer`, `rider`, `kitchen`, `manager`, `support` and `supplier`.

The dev-only `POST /auth/dev-login` endpoint is enabled only when `NODE_ENV=development` and `AUTH_DEV_LOGIN=1`. It is unavailable in production.

### Public endpoints

Health and specification endpoints do not require a session:

| Endpoint | Auth |
| --- | --- |
| `GET /health` | Not required |
| `GET /healthz` | Not required |
| `GET /readyz` | Not required |
| `POST /analytics/events` | Bearer — any authenticated user (global rate limit applies; @faltu/analytics SDK batch ingest) |
| `GET /openapi.json` | Not required |
| `GET /openapi.yaml` | Not required |

The OTP registration/send/verify endpoints are also unauthenticated entry points; OTP delivery still depends on server-side provider configuration. Check the route matrix for exact endpoint semantics and rate limits.

### Protected endpoints

Authentication and authorization are applied per route. Do not infer a uniform role or ownership rule for an entire mount such as `/orders`, `/inventory`, `/support` or `/payouts`. Use [API_CONTRACT_MATRIX.md](./API_CONTRACT_MATRIX.md) and the corresponding route validator/handler for the current requirement. A support case's optional order link is authorized when the case is created and re-authorized on every timeline read; see [modules/support.md](./modules/support.md).

### Auth error shape

```json
{
  "error": {
    "code": "UNAUTHORIZED",
    "message": "Authentication required"
  }
}
```

| Status | Code | Cause | Resolution | Retry |
| --- | --- | --- | --- | --- |
| 401 | `UNAUTHORIZED` | Missing or invalid session on a protected route | Sign in or provide a valid bearer/session cookie | After obtaining a new session |
| 403 | `FORBIDDEN` | Authenticated principal lacks the required role or permission | Use an account with the required persisted role and scope | Not by blind retry |

## 9. Authorization

Authorization uses the role and scope stored in the resolved server-side session and persisted account/staff records.

| Role | Behavior |
| --- | --- |
| `buyer` (default) | Access own orders and payments only |
| `admin` | Read any order/payment; list orders for any `buyerId` query param |

### Order access

| Operation | Rule |
| --- | --- |
| `GET /orders/:id` | Owner (`order.buyerId === user.sub`) or `admin` |
| `GET /orders` | Non-admin: always scoped to `user.sub`. Admin: optional `buyerId` query. Partner: every outlet they own (Swiggy "All Outlets"), narrowed by `?storeIds=a,b` (ids they do not own are dropped). Store staff: their own store |
| `POST /orders` | `buyerId` set from `user.sub` (client cannot override) |
| `PATCH /orders/:id/status` | Owner or `admin`; actor recorded as `user.sub` |

### Payment access

| Operation | Rule |
| --- | --- |
| `GET /payments/:id` | Owner (`payment.userId === user.sub`) or `admin` |
| `POST /payments/:id/confirm` | Same ownership check as get |
| `POST /payments/checkout` | `userId` set from `user.sub` |

### Inventory access

| Operation | Rule |
| --- | --- |
| `GET /inventory/:storeId/:productId` | Any authenticated user (no ownership check in Stage 1) |

### Forbidden response

Returned by `requireRole` when used (not currently applied on order/payment/inventory routes beyond ownership checks):

```json
{
  "error": {
    "code": "FORBIDDEN",
    "message": "Insufficient permissions"
  }
}
```

---

## 10. Request Lifecycle

```text
Client
  │
  ▼
Helmet / CORS / compression / JSON body parser (1mb)
  │
  ▼
X-Request-Id assignment (incoming header or new UUID)
  │
  ▼
Request logging (on response finish)
  │
  ▼
expressAuth (optional Redis session lookup → req.user)
  │
  ▼
Global rate limiter (Redis store when available)
  │
  ▼
Route: requireAuth → Zod validate → handler → JSON response
  │
  ▼
Error middleware (AppError → status + error body; else 500)
```

---

## 11. Common Headers

### Request headers

| Header | Required | Description |
| --- | --- | --- |
| `Authorization` | Yes on protected routes | `Bearer <session-token>` |
| `Content-Type` | Yes on JSON bodies | `application/json` |
| `X-Correlation-ID` | No | Canonical trace header. If omitted (and no `X-Request-Id`), the server generates a UUID, stores it on the request for logs, and echoes it back on the response |
| `X-Request-Id` | No | Legacy alias of `X-Correlation-ID` — accepted, same value propagated and echoed |

### Response headers

| Header | When | Description |
| --- | --- | --- |
| Rate limit headers from `express-rate-limit` | All rate-limited routes | Standard rate limit headers (`RateLimit-*` / draft standard headers enabled; legacy `X-RateLimit-*` disabled) |
| `Content-Type` | JSON responses | `application/json; charset=utf-8` (Express default) |

Tracing (`X-Correlation-ID`/`X-Request-Id`) and `Accept-Version` are optional. `Idempotency-Key` (alias `X-Idempotency-Key`) is **required in production for direct `POST /orders`**, optional for development and for `POST /payments/checkout`; see [§16](#16-idempotency). Prefer the quoted `/cart/quote` → `/cart/checkout` flow.

---

## 12. Content Types

| Direction | Content type | Notes |
| --- | --- | --- |
| Request body | `application/json` | Max body size **1mb** |
| Success response | `application/json` | Resource or array |
| Error response | `application/json` | `{ error: { ... } }` |

File uploads and multipart forms are not supported.

---

## 13. Rate Limiting

| Property | Value |
| --- | --- |
| Scope | Global limiter on all routes + per-endpoint limiters (auth, orders, cart, inventory/catalog, location ingest, admin, support, webhooks, public, device) |
| Window | 60,000 ms (1 minute) |
| Global max | `RATE_LIMIT_MAX` env (default **200** per window) |
| Per-endpoint max | See [RATE_LIMITING.md](./RATE_LIMITING.md) — e.g. `POST /orders` 30/min per user, auth 10/min per IP, admin 30/min per admin |
| Store | Redis (`REDIS_URL`) when Redis is ready; in-memory fallback otherwise |
| Library | `express-rate-limit` + `rate-limit-redis` |

When limited, clients receive HTTP **429** with `Retry-After` header and body `{ error: { code: 'RATE_LIMITED', ... } }`. Wait for the window to reset before retrying. Prefer exponential backoff.

---

## 14. Error Handling

### Error envelope

All application errors use:

```json
{
  "error": {
    "code": "NOT_FOUND",
    "message": "Order not found",
    "details": null
  }
}
```

| Field | Type | Description |
| --- | --- | --- |
| `error.code` | string | Stable machine-readable code |
| `error.message` | string | Human-readable summary |
| `error.details` | unknown, optional | Validation issue list or extra context |

### HTTP status codes in use

| Status | Meaning | Typical codes |
| --- | --- | --- |
| 200 | Success | — |
| 201 | Resource created | — |
| 400 | Validation failure | `VALIDATION_ERROR` |
| 401 | Not authenticated | `UNAUTHORIZED` |
| 403 | Authenticated but not allowed | `FORBIDDEN` |
| 404 | Resource missing or inaccessible | `NOT_FOUND` |
| 429 | Rate limited | (limiter) |
| 500 | Unhandled error | `INTERNAL_ERROR` |
| 503 | Health check degraded | — |

### Application error codes

| Code | Status | Cause | Resolution | Retry |
| --- | --- | --- | --- | --- |
| `VALIDATION_ERROR` | 400 | Body/params/query failed Zod schema | Fix fields listed in `error.details` | No — correct the request |
| `UNAUTHORIZED` | 401 | Missing auth on protected route | Attach valid Bearer session | After new token |
| `FORBIDDEN` | 403 | Role not permitted | Use a principal with the required role | No |
| `NOT_FOUND` | 404 | Resource missing, wrong owner, or failed status transition (see notes) | Verify id, ownership, and allowed transitions | No for bad id; yes after fixing transition |
| `BAD_REQUEST` | 400 | Generic client error via `badRequest()` | Follow message/details | Depends |
| `INVALID_RETURN_ITEMS` | 400 | `POST /returns` `orderItemIds` references lines not on the order | Ensure each `orderItemIds[i]` is a valid line of the given `orderId` | No — fix the request |
| `INVALID_REFUND_AMOUNT` | 409 | Partial refund exceeds original charge (`refundedAmountPaisa > amountPaisa`) | Verify `refundAmountPaisa` ≤ `amountPaisa` on the payment | No |
| `INTERNAL_ERROR` | 500 | Unhandled exception | Retry with backoff; contact support with `X-Request-Id` from logs if available | Yes, with backoff |

### Validation error details

```json
{
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "Request validation failed",
    "details": [
      {
        "path": "storeId",
        "message": "Invalid uuid",
        "code": "invalid_string"
      }
    ]
  }
}
```

### Order status transition failures

`PATCH /orders/:id/status` calls the state machine. Buyers may only request **CANCELLED**; admins any legal edge. Illegal machine edge → **404**; role forbidden → **403**. CANCELLED releases stock; DELIVERED consumes. Payment confirm advances status without this PATCH. PACKED → ASSIGNED requires an active rider in the same transaction. Missing rider returns 409 `ASSIGNMENT_REQUIRED`.

---

## 15. Filtering

| Endpoint | Parameter | Who | Behavior |
| --- | --- | --- | --- |
| `GET /orders` | `buyerId` (query, string) | `admin` only | Lists orders for that buyer. Non-admin callers ignore client `buyerId` and always use authenticated user id (`sub`). |

List endpoints support status filters and sort on `/payments` (and query filters on most others); cursor
pagination, date ranges, and sparse fieldsets are not implemented.

---

## 16. Idempotency

| Operation | Behavior |
| --- | --- |
| `POST /orders` | **Production requires** a full delivery pin, `Idempotency-Key` header (legacy alias `X-Idempotency-Key`) and configured server-owned store-city fees/serviceability. Same buyer + key + same canonical payload → replays the same order (200); PostgreSQL atomically links `Order` and `OrderCreationIdempotency` on insert. Same key + different payload → `409 IDEMPOTENCY_KEY_CONFLICT`. Development may omit the key, but such requests have no safe retry identity. |
| `POST /payments/checkout` | **Idempotent with `Idempotency-Key` header** (legacy alias `X-Idempotency-Key` accepted). Same key + same request body → returns the existing `PENDING` payment (200) instead of a duplicate; key stored on the Payment row (unique — race-safe under concurrent double-tap). Same key + different body → `409 IDEMPOTENCY_KEY_CONFLICT`. Without the header, each call creates a new payment. Optional `cardToken` (6–200 chars) → mock-PSP fingerprint stored on the Payment; same card >3 orders in 10 min escalates the order's FraudScore to REVIEW. |
| `POST /payments/:id/confirm` | **Idempotent by `gatewayTxId`.** Advances order CREATED→PENDING_PAYMENT→PAYMENT_CONFIRMED via monolith inject. |
| `POST /orders/:id/items` | **Requires `Idempotency-Key`** (8–128 chars of `[A-Za-z0-9._:-]`). Durable mutation identity is scoped to buyer + order + key. Same key + same payload resumes/replays one saga; same key + different payload → `409 IDEMPOTENCY_KEY_CONFLICT`; a deliberate second add, even with identical lines, must use a new key. The saga journals stock reserve/compensation, absolute payment amount synchronization and atomic order-line append; retries reuse the key after timeouts. Product and add-on prices are resolved from active server catalog records; any client-supplied customization price is ignored. An unrepresentable order or COD total is rejected with `409 ADD_ITEMS_TOTAL_OUT_OF_RANGE` before stock/payment side effects or creation of a durable add-items intent. Confirmed payment amounts cannot be reduced by add-items sync (`AMOUNT_SYNC_DECREASE_FORBIDDEN`); captured real-PSP increases still require a new charge. Deterministic payment rejections release the newly reserved stock, while uncertain failures preserve same-key recovery. The order cannot transition while a mutation remains incomplete. |
| `GET *` | Safe and idempotent by HTTP semantics. |
| `PATCH /orders/:id/status` | **Idempotent on a same-status replay.** Retrying an already-committed status returns the order with **200**, emits no new `OrderEvent`, and replays journalled stock recovery (terminal transition effects and persisted substitution legs) using the original operation keys. Completed stock operations are no-ops; a failed recovery is surfaced as a conflict. Illegal machine edge → **404**; role forbidden → **403**. |

Other legacy Stage 1 mutations do not support the `Idempotency-Key` header, except the inventory stock mutations (reserve / release / consume / promote / soft-reserve / release-soft / count / restock) — same key + same body replays the recorded response, same key + different body → `409 IDEMPOTENCY_KEY_CONFLICT` (24h, Redis). `POST /orders/:id/items` is a separate durable PostgreSQL saga and requires the header; its recovery semantics are described above.

---

## 17. Endpoints

### Endpoint index

| Method | Path | Auth | Purpose |
| --- | --- | --- | --- |
| `GET` | `/health` | No | Liveness/readiness of DB and Redis |
| `GET` | `/healthz` | No | Liveness probe — process alive, no dependency check |
| `GET` | `/readyz` | No | Readiness probe — DB + Redis gate, 503 when degraded |
| `POST` | `/analytics/events` | Yes | Batched client analytics events from the @faltu/analytics SDK; any authenticated user, global rate limit |
| `GET` | `/me` | Yes | session principal (`sub`, `role`, optional `storeId`) + profile fields (`name`, `phone`, `email`, best-effort) |
| `PATCH` | `/me` | Yes | Update own `name` (≤60) and/or `email` (validated); empty string clears; phone not updatable |
| `POST` | `/auth/register` | No | Register buyer `{ email?, phone? }` (≥1) → 201 `{ userId, email, phone }`; phone is canonicalized to `+91…` E.164 (invalid rejected 400 `BAD_REQUEST`); 409 `ALREADY_REGISTERED` |
| `POST` | `/auth/otp/send` | No | Send OTP `{ phone, role? }` → `{ ok, otpLength, expiresIn, resendAfter, remainingAttempts }` only after the configured SMS webhook returns 2xx (server-driven policy; phone canonicalized to `+91…` E.164 server-side); 5/phone/hour + 10/IP/min; `role: "partner"` on a phone with no restaurant → 404 `PARTNER_NOT_REGISTERED`; 502 `SMS_PROVIDER_REJECTED` / `SMS_DELIVERY_FAILED`; 503 `SMS_UNAVAILABLE` when production has no provider |
| `POST` | `/auth/otp/verify` | No | Verify OTP `{ phone, code, role?, acceptRoles? }` → `{ token, refreshToken, userId, role, storeId }` (phone canonicalized; atomic consume). Buyer find-or-create only when the accepted role is buyer — a staff hint does not insert a buyer. `acceptRoles` constrains; issued role is the database role. `storeId` for store-scoped roles comes from an active Staff row. `role: "partner"` → partner session + `outlets[]`. 401 `OTP_INVALID`; 403 `ROLE_MISMATCH` / `ACCOUNT_DISABLED`; 404 `PARTNER_NOT_REGISTERED` |
| `POST` | `/auth/partner/register` | No | Register a restaurant `{ name, phone, restaurantName, location?, cuisine?, state? }` → 202 `{ ok, otpLength, expiresIn, resendAfter, remainingAttempts }` only after the configured SMS webhook returns 2xx (phone canonicalized); the account + first restaurant (closed, unapproved) are created on `/auth/otp/verify` with `role: "partner"`; 409 `ALREADY_REGISTERED`; 502 `SMS_PROVIDER_REJECTED` / `SMS_DELIVERY_FAILED`; 503 `SMS_UNAVAILABLE` when production has no provider |
| `POST` | `/auth/refresh` | No | Exchange the single-use 7-day refresh token. Native clients send `{ token }`. Browsers send the HttpOnly `faltu_refresh` cookie and may omit the body. Sets a new session cookie and refresh cookie. Same session id. 401 `OTP_INVALID` |
| `POST` | `/auth/logout` | No | End the session — revokes the session id server-side, drops the presented refresh token `{ token? }`, clears the session+CSRF cookies; read the access token from the `Authorization` header or the session cookie |
| `POST` | `/auth/dev-login` | No | Dev-only session mint `{ userId, role?, storeId?, cookie? }` — dead in production; elsewhere only with `AUTH_DEV_LOGIN=1` |
| `GET` | `/auth/me` | Yes (bearer/cookie) | Current principal (`sub`, `role`, optional `restricted`) — ADR-024 cookie mode |
| `DELETE` | `/auth/me` | Yes (bearer/cookie) | Play/DPDP account self-deletion — buyer only; anonymizes contact data + device tokens, orders/payments retained; clears session cookie |
| `GET` | `/policy/decide` | admin | Policy enforcer probe: `?resource=&action=&role?` → `{ decision }` (internal enforcer; ROADMAP 150) |
| `GET` | `/ops/metrics` | admin | Ops dashboard snapshot: active orders by status, order velocity (5-min rolling), fleet idle/pool/surge, top 3 surge zones, 5-minute error ring (`errors.ratio` null below the sample floor — this process only) (REALTIME_OPS_DASHBOARD.md) |
| `GET` | `/ops/alerts` | admin | SLA breach list — open actives stuck > 45 min, worst first, cap 100; plus `moneyExceptions` (stuck refunds, failed payments on open orders) (W7) |
| `GET` | `/metrics` | No | Prometheus text metrics (in-memory counters/histograms + scrape-time gauges) |
| `GET` | `/openapi.json` | No | OpenAPI 3.1 document (JSON) |
| `GET` | `/openapi.yaml` | No | OpenAPI 3.1 document (YAML) |
| `GET` | `/images/:productId` | No | Product image — deterministic placeholder SVG (ETag + cache 86400); uuid ids fall through to byte serving |
| `GET` | `/images/meta/:productId` | No | Uploaded image metadata for product (404 if none) |
| `POST` | `/images/upload` | admin/ops | Upload catalog-safe raster `{ data: canonical base64, productId?, contentType? }` (≤5MB decoded); only JPEG/PNG/WebP signatures are accepted and optional `contentType` must match; SVG/documents/unknown binary rejected → 201 `{ id, url, webp }` |
| `GET` | `/images/:id` | No | Serve only signature-verified JPEG/PNG/WebP bytes; MIME is derived from bytes and `nosniff` is set; private/current and legacy delivery-proof images return 404; trusted backend SVG placeholders remain supported |
| `POST` | `/orders` | Yes | Create order; Zomato parity: optional `cookingInstructions` (≤500) + `noCutlery` persisted on the order; optional `deliveryLat`/`deliveryLng` (both or neither) persist the drop-off pin; line `customizations[]` supported (priced add-ons fold into the line unit price)  / prepaid requires explicit sandbox gateway (`ONLINE_PAYMENT_UNAVAILABLE` otherwise) |
| `GET` | `/orders` | Yes | List orders; filters · Stage 149 statusPrefix · Stage 171 updated window |
| `GET` | `/orders/:id` | Yes | Get order; Stage 111 `?includeEvents=` |
| `PATCH` | `/orders/:id/status` | Yes | Transition order status |
| `GET` | `/orders/:id/events` | Yes | Order events + annotated notes (e.g. substitution); Stage 74 `?limit=` · Stage 89 `?offset=` |
| `GET` | `/orders/:id/timeline` | Yes | Timeline; Stage 112 `?eventsLimit=` · `etaMinutes`/`etaMin`/`etaMax` heuristic ETA (null when terminal) · `riderFix` live GPS from ASSIGNED through IN_TRANSIT (null otherwise) · `liveEtaMin`/`liveEtaMax` + `etaBasis` + `etaMode` + `etaDistanceKm` + `etaLastFixAt` (live ETA) |
| `GET` | `/orders/:id/eta` | Yes | Live customer ETA — arrival window plus where it came from: `basis` `rider-position` (travel time from the rider's live fix to the drop-off) or `sla` (status estimate); `mode` `road`/`straight-line` (null when no travel time was computed); `distanceKm` + `lastFixAt` when known |
| `POST` | `/orders/:id/rating` | Buyer owner | Stage 17: rate delivered order (1–5 stars, once) |
| `GET` | `/orders/:id/rating` | Yes | Stage 17: get rating (`404` if none) |
| `PATCH` | `/orders/:id/rating` | Buyer owner | Stage 51: edit existing rating |
| `DELETE` | `/orders/:id/rating` | Buyer owner | Stage 37: delete rating (re-rate allowed) |
| `PATCH` | `/orders/:id/note` | Buyer owner | Stage 33/38: edit note + optional `code` pre-dispatch |
| `PATCH` | `/orders/:id/cooking-instructions` | kitchen/partner/manager/admin | Zomato parity: update `cookingInstructions` (string\|null) and/or `noCutlery` (boolean) |
| `POST` | `/orders/:id/tip` | Buyer owner | Stage 40: post-delivery tip add-on (Redis; no PSP) |
| `PATCH` | `/orders/:id/tip` | Buyer owner | Stage 55: edit post-delivery tip (must already exist) |
| `DELETE` | `/orders/:id/tip` | Buyer owner | Stage 56: remove post-delivery tip |
| `POST` | `/orders/:id/items` | Buyer owner | Requires `Idempotency-Key`; add items within 5 min of payment confirmation; durable resumable stock/payment/order saga; retries reuse the same key, a new intentional add uses a new key; lines accept `customizations[]`; active add-on prices are resolved server-side and client-supplied `pricePaisa` is ignored |
| `POST` | `/orders/:id/return` | Buyer owner | Return within 24h; Stage 32 `{ reason?, code?, evidence? }` (evidence requires code or reason, max 4 × 500 chars) |
| `POST` | `/orders/:id/return/complete` | Ops roles | Complete return → `RETURNED` + restock + auto-refund meta |
| `POST` | `/orders/:id/delivery-proof/otp` | rider/ops | Request delivery OTP challenge; code sent to buyer, only its hash stored |
| `POST` | `/orders/:id/delivery-proof` | rider/ops | Submit proof `{ type: OTP\|PHOTO\|SIGNATURE, otp?, evidenceBase64? }` → `DELIVERED`. OTP requires a prior challenge; PHOTO/SIGNATURE require server-stored evidence. |
| `POST` | `/orders/:id/delivery-proof/photo` | rider | Upload validated JPEG/PNG/WebP evidence bytes (≤5MB) when `photo_delivery_proof` is enabled; stores as private evidence. |
| `GET` | `/orders/:id/delivery-proof/photo/:photoId` | buyer owner/assigned rider/ops | Read verified evidence for that order only; `Cache-Control: private, no-store`, `nosniff`. |
| `POST` | `/orders/:id/pickup-handover` | partner/manager/kitchen | Issue a short-lived, single-use handover code for a packed order (feature-gated). |
| `GET` | `/orders/:id/delivery-proof` | buyer owner/assigned rider/ops | Proof status/attempts for own order or authorized assignment; OTP hash and challenge nonce are never returned |
| `GET` | `/orders/:id/cod` | rider/ops | COD status: due / collected / outstanding |
| `GET` | `/orders/:id/cod/collections/:key` | rider/ops | Exact keyed receipt for timeout/app-restart recovery; 404 means not recorded |
| `POST` | `/orders/:id/cod/collect` | rider/ops | Record `{ amountPaisa, method? }`; omitted tender remains unknown. New UPI collections are gated (`409 DELIVERY_UPI_UNAVAILABLE`); exact historical UPI receipts remain recoverable. **Required `Idempotency-Key`**: replay requires same amount+tender; otherwise 409 `IDEMPOTENCY_CONFLICT` |
| `POST` | `/orders/:id/cod/fail` | rider/ops | Flag collection failed → RECONCILIATION path |
| `GET` | `/orders/:id/substitute-candidates` | picker | Ranked same-category candidates for an out-of-stock item (`?productId=` required) |
| `POST` | `/orders/cx` | owner/ops | B.5 autonomous CX agent reply `{ orderId, query }` (rules-first + optional LLM) |
| `POST` | `/orders/:id/return/photo` | owner/ops | D.1 lite: AI forensics verdict on return photo `{ photoUrl }`; verdict persisted to note store |
| `POST` | `/orders/:id/cancel` | Buyer/ops (ACL) | Cancel + optional auto-refund; Stage 29–31 `{ reason?, code? }`; support must pass `caseId` for confirmed-payment auto-refunds (refund-intent, exact order, OPEN/RESOLVED), checked again before refund. On a menu store from STORE_ACCEPTED→PACKED a **buyer** cancel parks as `mac: "PENDING"` instead |
| `POST` | `/orders/:id/merchant-reject` | kitchen/partner/manager/admin | Mode F refuse a live order `{ code, reason?, productIds? }`; IOOS unlists the named items |
| `POST` | `/orders/:id/mac` | kitchen/partner/manager/admin | Mode F answer a parked buyer cancel `{ decision: "confirm" \| "deny" }` |
| `POST` | `/orders/:id/settle` | admin/support/manager | RETURNED/REFUNDED → SETTLED |
| `GET` | `/orders` | Yes | List; optional `?status=` / admin `?buyerId=` |
| `GET` | `/payments` | admin/support | Payments; filters · Stage 159 providerPrefix · Stage 172 statusPrefix |
| `GET` | `/payments/methods` | No | Read-only COD and YouPI sandbox UPI availability; no-store; never settlement evidence |
| `POST` | `/payments/checkout` | Yes | Create payment checkout (idempotent with optional `Idempotency-Key` header) |
| `GET` | `/payments/:id` | Yes | Get payment by id |
| `POST` | `/payments/:id/confirm` | Yes | Disabled in deployed monolith (403), even with no online provider configured. Only explicit non-production mock payments may be directly confirmed in isolated unit tests. |
| `GET` | `/payments/by-order/:orderId` | owner/admin/support | Payment for order |
| `POST` | `/payments/:id/refund` | admin/support | Admin refunds omit `caseId`; Support must pass a buyer-owned, non-rider refund-intent case in OPEN/RESOLVED linked to the exact payment order. Durable PENDING ledger claim precedes bounded PSP I/O; Support audit message + ledger stamp follow processing. Only Support may attach `caseId` (R7) |
| `GET` | `/payments/refunds` | admin/support | Refund ledger rows (payment, order, amount, status, PSP id, actor, reason) + window rollup (R4) |
| `GET` | `/payments/:id/refund-advice` | admin/support | Risk score/verdict |
| `POST` | `/payments/webhook` | Disabled in monolith | Legacy provider callbacks retired (404 in deployed monolith); not valid for YouPI payments |
| `POST` | `/payments/youpi/webhook` | Legacy + optional V2 raw-body HMAC | Non-production advisory only; validates exact payment/amount/currency; durably deduplicates signed deliveries in PostgreSQL before 202 (`duplicate: boolean`). Reused ID with changed payload returns 409. Never confirms payment or advances orders |
| `GET` | `/webhooks` | admin | List partner webhooks; optional `?storeId=` (secrets never returned) |
| `POST` | `/webhooks` | admin | Register webhook `{ storeId, url, secret? }` — secret returned once; URL host must be public (SSRF guard) |
| `PATCH` | `/webhooks/:id` | admin | Patch `url`/`secret`/`enabled`; re-enable resets failure streak; URL host must be public (SSRF guard) |
| `DELETE` | `/webhooks/:id` | admin | Delete webhook |
| `POST` | `/moderation/moderate` | admin | Moderate `{ contentId, contentType, text, category? }` → ALLOW/FLAG/BLOCK; bounded regex capacity exhaustion returns retryable `503 MODERATION_CAPACITY` with `Retry-After: 3` (no policy result persisted) |
| `POST` | `/moderation/classify` | admin | Advisory review-queue classify `{ text }` → `classes` + optional `llm` + `ticket` routing intent |
| `GET` | `/moderation/blocklist` | admin | Enabled zero-ML blocklist rules |
| `POST` | `/moderation/blocklist` | admin | Add rule `{ pattern, type, reason?, action? }`; regex validation worker capacity returns retryable `503 MODERATION_CAPACITY` with `Retry-After: 3` |
| `DELETE` | `/moderation/blocklist/:id` | admin | Delete rule |
| `GET` | `/moderation/queue` | admin | Review queue; optional `?status=` filter |
| `PATCH` | `/moderation/queue/:id` | admin | `{ action }`: APPROVE overrules, REJECT keeps, ESCALATE |
| `POST` | `/moderation/reply-suggestions` | admin | B.6: AI reply drafts for `{ text }` → `{ drafts }` (Ollama when `LLM_ENABLED=1`, else canned) |
| `GET` | `/moderation/rules` | admin | List moderation policy rules (incl. disabled) |
| `POST` | `/moderation/rules` | admin | Create rule `{ name, pattern, action?, reason?, excludeCategories? }` → 201; validation worker capacity returns retryable `503 MODERATION_CAPACITY` with `Retry-After: 3` |
| `PATCH` | `/moderation/rules/:id` | admin | Update rule (any of pattern/action/reason/excludeCategories/enabled); pattern validation worker capacity returns retryable `503 MODERATION_CAPACITY` with `Retry-After: 3` |
| `DELETE` | `/moderation/rules/:id` | admin | Delete rule (204) |
| `POST` | `/moderation/sla-scan` | admin | Escalate PENDING reviews past SLA (`{ olderThanMs? }`); idempotent → `{ escalated, count }` |
| `GET` | `/inventory/:storeId` | Yes | Stock levels; `?limit=` (1–500) and `?productIds=` (comma-separated, max 100) for bounded page reads |
| `GET` | `/inventory/:storeId/:productId` | Yes | Get available, reserved, consumed stock |
| `POST` | `/inventory/:storeId/:productId/restock` | Admin or partner(store) | Body `{ quantity }`; returns level |
| `POST` | `/inventory/:storeId/count` | Admin or partner(store) | Cycle count: body `{ lines: [{ productId, countedQty }], reason? }` (1–50 lines, reason ≤200 chars). Absolute AVAILABLE for submitted lines only; uncounted unchanged; SOFT/HARD untouched. Every adjustment row records the authenticated `actorId`, `actorRole` and optional `reason`. 403 if not store's partner; 409 on post failure |
| `GET` | `/inventory/:storeId/adjustments` | Admin or partner(store) | Cycle-count audit trail `{ adjustments: [{ id, storeId, productId, fromQty, toQty, delta, actorId, actorRole, reason, createdAt }] }` newest first; `?limit=` default 50 (max 200). Restocks are not recorded here. Actor fields are null only for historical rows that predate attribution |
| `GET` | `/inventory/:storeId/reconcile` | Admin or partner/manager(store) | Read-only grocery check: negative balances, expired/missing-expiry SOFT holds, aggregate HARD shortfalls against active order demand, finalized unresolved short-pick lines, missing terminal hooks, substitution reserve/release journals and verifiable journal kind/status/hash/effect mismatches. Shared HARD excess is not classified because standalone reserve calls are also supported; SOFT is not compared with cart demand. Detects **potential** unlinked order-creation HARD reservations only when both the unlinked claim and matching store-scoped keyed reserve journal are aged at least 15 minutes, and validates effect hash. Both checkout scans are bounded to 500 candidates and may be incomplete. A separate store-scoped scan checks the newest 500 substitution reserve/promote journals older than 15 minutes for missing persisted substitution lines, invalid or conflicting journals; the reported timestamp is the journal creation time. All findings are review evidence only; never auto-releases. Returns `{ storeId, checkedAt, discrepancies[], stuckOperations[] }`; never mutates stock |
| `GET` | `/inventory/:storeId/summary` | Admin or partner/manager(store) | Bounded counts `{ storeId, totalProducts, outCount, lowCount }` for dashboards; `?lowThreshold=` (default 5) |
| `POST` | `/inventory/:storeId/reserve` | Yes | Conditional AVAILABLE→HARD `{ productId, quantity }`; 409 if short |
| `POST` | `/inventory/:storeId/release` | Yes | Conditional HARD→AVAILABLE `{ productId, quantity }` |
| `POST` | `/inventory/:storeId/consume` | Yes | Conditional HARD→CONSUMED `{ productId, quantity }` |
| `POST` | `/inventory/:storeId/promote` | Yes | SOFT→HARD `{ productId, quantity }`; fresh AVAILABLE fallback |
| `POST` | `/inventory/:storeId/soft-reserve` | Yes | AVAILABLE→SOFT TTL hold `{ productId, quantity }` (60s) |
| `POST` | `/inventory/:storeId/release-soft` | Yes | Best-effort SOFT→AVAILABLE `{ productId, quantity }` |
| `GET` | `/favorites` | Yes | Favorites; filters · Stage 151 productIdPrefix · Stage 174 storeIdPrefix |
| `POST` | `/favorites` | Yes | Stage 19: save product `{ storeId, productId }` |
| `DELETE` | `/favorites` | Yes | Stage 30: clear all favorites (`cleared` count) |
| `POST` | `/favorites/to-cart` | Yes | Stage 23/42/45/48: → cart (`productId?`, `clear?`, `storeId?`, `quantity?`) |
| `DELETE` | `/favorites/:productId` | Yes | Stage 19: unsave product |
| `GET` | `/feed/home` | Yes | Personalised home feed — time-of-day + order-history rails (trending, fast delivery, top rated, recently ordered); empty sections omitted |
| `GET` | `/stores` | Yes | List stores; filters · Stage 169 hasRating · Stage 180 hasLocation · `cuisine`/`imageUrl` (FOOD_HOME: null cuisine = grocery) · fulfillment from city anchor: `etaMinutes`/`openNow`/`openLocal`/`closeLocal`/`timezone`/`deliveryFeePaisa`/`freeDeliveryAbovePaisa` (all nullable — null = no city anchor, show no promise) |
| `GET` | `/stores/:storeId` | Yes | Store profile + `rating` `{ average, count }` + `cuisine`/`imageUrl` + same fulfillment fields as `GET /stores` (server-clock `openNow`; address-dependent serviceability stays on `GET /config/serviceability?storeId=`) |
| `PATCH` | `/stores/:storeId/open` | partner, manager, admin | Body `{ isOpen: boolean }`. Manual intake. Not Busy/Paused. 403 while the store is unapproved. |
| `PATCH` | `/stores/:storeId/intake` | partner, manager, admin | Body `{ mode: 'OPEN'|'BUSY'|'PAUSED'|'CLOSED' }`. Non-OPEN pauses intake. 403 while the store is unapproved. |
| `POST` | `/stores/:storeId/approve` | admin | Stamps `Store.approvedAt` — a self-registered restaurant (via `/auth/partner/register`) can then open intake. Idempotent. |
| `GET` | `/stores/:storeId/scan?barcode=` | session | Exact GTIN → product, 404 unknown. |
| `GET` | `/me/stores` | authenticated partner session | Stores owned by this partner (`id`, `name`, `isOpen`, `intakeMode`, `approvedAt` — null = pending admin approval). |
| `POST` | `/me/switch-store` | authenticated partner session | Body `{ storeId }` → updates the active Redis access-session scope in place. Bearer clients receive the same token; cookie clients keep their existing HttpOnly cookie unchanged. No new credential is minted. |
| `GET` | `/stores/:storeId/products` | Yes | Products; filters · Stage 140 namePrefix · Stage 160 hasCategory · `variantGroupId` siblings · `veg` = explicit dietary flag (null = unknown). On a dark store, `available === 0` is omitted by default (Blinkit shelf); menu stores ignore stock · `includeUnlisted=true` also returns 86'd rows (`listed=false`) — partner/manager (own store) or admin only |
| `POST` | `/stores/:storeId/products` | partner, manager, admin | Create SKU: `{ name, pricePaisa (int paisa ≥ 1), ...optional fields }` → 201 product row; 403 wrong store; 404 unknown store |
| `GET` | `/products/:productId` | Yes | Authoritative single product for PDP (identity fields + live `available`); 404 when unknown/deleted |
| `PATCH` | `/products/:productId` | partner, manager, admin | Partial update of known fields (money integer paisa); ≥1 field required; 404 unknown id; 403 wrong store |
| `GET` | `/stores/:storeId/recommendations` | Yes | Co-purchase + popularity; `productId` seeds co-purchase, `limit` 1–20 |
| `GET` | `/stores/:storeId/ratings` | partner/manager (own store), admin/support | Partner feedback — aggregate `{ average, count }` (null when none) + `items[]` of recent order ratings `{ orderId, stars, comment, createdAt, reply?, repliedAt? }`; `?stars=` 1–5 filter, `?q=` comment/reply text match (limit 1–50, default 20). No buyer identity |
| `PATCH` | `/stores/:storeId/ratings/:orderId` | partner/manager (own store), admin/support | Merchant reply to one rating (Zomato parity) — body `{ reply }` (trimmed ≤300 chars); persists to the rating blob; 404 when the order is not in this store or carries no rating |
| `PATCH` | `/stores/:storeId/rush-hour` | partner, manager, admin | Body `{ rushHourActive?: boolean, rushHourExtraMinutes?: integer (0–180) }`; both fields are strictly validated; extra minutes extends kitchen prep during peak |
| `GET` | `/stores/:storeId/categories` | partner/manager (own store), admin | Zomato category configs — timings windows (`[{days:[0-6], start, end}]`), `listed`, `sortOrder` per category |
| `PUT` | `/stores/:storeId/categories/:name` | partner/manager (own store), admin | Category settings — `{ listed?: boolean, sortOrder?: integer (-10000–10000), timings? }` upsert; invalid boolean types return 400 |
| `POST` | `/stores/:storeId/products/:productId/variants` | partner, manager, admin | Zomato size-based variants — new Product row sharing `variantGroupId` |
| `GET` | `/stores/:storeId/addons` | partner/manager (own store), admin, buyer, support | The store's add-on groups (the menu screen's "Add-ons" tab) — `{ addons: [{ name, count, pricePaisa, products }] }`; buyers/support see active add-ons only |
| `GET` | `/stores/:storeId/products/:productId/addons` | partner/manager (own store), admin, support, buyer | Zomato dish add-ons list — buyers/support see active only; owners see all (for editing) |
| `POST` | `/stores/:storeId/products/:productId/addons` | partner/manager (own store), admin | Create add-on `{ name, pricePaisa (int paisa ≥ 0) }` |
| `PATCH` | `/addons/:id` | partner/manager (own store), admin | Update add-on `{ name?, pricePaisa?, active? }` |
| `DELETE` | `/addons/:id` | partner/manager (own store), admin | Delete add-on |
| `GET` | `/stores/:storeId/staff` | partner/manager (own store), admin | Staff roster including active state and whether an existing user account is linked. |
| `POST` | `/stores/:storeId/staff` | partner, manager, admin | Add roster-only record; partner/manager default to kitchen role; only admin may assign another allowlisted role or link `userId`. No login or invitation is created. |
| `PATCH` | `/stores/:storeId/staff/:id` | partner, manager, admin | Partner/manager may pause; only admin may reactivate, change role or link account. |
| `DELETE` | `/stores/:storeId/staff/:id` | partner, manager, admin | Remove staff |
| `GET` | `/stores/:storeId/leaves` | partner/manager (own store), admin | Zomato planned closures `{ label, startDate, endDate, reason? }` |
| `POST` | `/stores/:storeId/leaves` | partner, manager, admin | Schedule a closure |
| `DELETE` | `/stores/:storeId/leaves/:id` | partner, manager, admin | Cancel a scheduled closure |
| `GET` | `/stores/:storeId/metrics` | partner/manager (own store), admin/support | Zomato business metrics — AOV, bad orders, dish trends, customer funnel; `?days=` (default 7) |
| `PATCH` | `/stores/:storeId/outlet-info` | partner, manager, admin | Zomato outlet management — `{ fssaiNumber?, bankDetails?, name?, location? }` |
| `GET` | `/stores/:storeId/support-cases` | partner/manager (own store), admin | Zomato help centre: merchant case threads with messages |
| `POST` | `/stores/:storeId/support-cases` | partner, manager, admin | Open a case — `{ subject, message? }` → 201 OPEN case (first message = SupportCaseMessage). Optional `Idempotency-Key` header (1–128 `[A-Za-z0-9._:-]`, scoped to store and creator) returns 200 for an identical replay and 409 for a different payload |
| `GET` | `/stores/:storeId/support-cases/:id` | admin, support, store owner or active store manager | Returns the case and its messages (200). The server checks access against the store saved on the case, without comparing it to the URL store ID. |
| `DELETE` | `/stores/:storeId/support-cases/:id` | Same access as GET | Deletes the case and its messages (200, `{ deleted: true }`). A linked refund preserves the case and returns 409 with `error.details.code=SUPPORT_CASE_REFUND_HISTORY`. Both methods return 400 for a malformed case ID, 401 for missing authentication, 403 for denied access and 404 for a missing case. |
| `PATCH` | `/stores/:storeId/support-cases/:id` | partner, manager, admin | `{ status?: OPEN\|RESOLVED\|CLOSED, subject? }` |
| `POST` | `/stores/:storeId/support-cases/:id/messages` | partner, manager, admin, support | `{ body \| message }` (≤1000) returns the case thread. Optional `Idempotency-Key` is scoped to case and author. Identical replay returns 200 and changed text returns 409. |
| `PUT` | `/stores/:storeId/categories/:name` | partner, manager, admin | Zomato category timings — `{ listed?, sortOrder?, timings? }` upsert |
| `PATCH` | `/orders/:id/cooking-instructions` | kitchen, partner, manager, admin | Zomato cooking instructions — `{ cookingInstructions?, noCutlery? }` on the order |
| `GET` | `/business/report` | partner (own outlets), admin/support (any), store staff (own store) | Partner business report across the scope (Swiggy "All Outlets" card) — `{ outlets[], days, windowDays, today, window, prevWindow, byHour[24], byDay[], prevByDay[] }`; `?days=` 1–30 (default 7), `?storeIds=` narrows the scope (ids the partner does not own are dropped) |
| `GET` | `/stores/:storeId/report` | partner/manager (own store), admin/support | Owner's Hub report — `{ storeId, windowDays, today, window, prevWindow, byHour[24], byDay[], prevByDay[] }`. Buckets `{ salesPaisa, orders, cancelled }` count completed/cancelled orders; an order whose payment was refunded counts as cancelled even after it advances to `SETTLED` (money back is not sales); `prevWindow` is the equal-length window before (delta basis); `byHour` is today's completed sales per local hour, `byDay`/`prevByDay` are per-day series for the current and previous window (sparklines), paisa. `?days=` 1–30, default 7 |
| `GET` | `/stores/:storeId/customer-counts` | partner/manager (own store), admin/support | Real per-buyer order counts (customer ordinals) — `{ storeId, counts: Record<buyerId, number> }` from one order groupBy; `?buyerIds=` comma list UUIDs, max 200 |
| `GET` | `/stores/:storeId/dish-ratings` | partner/manager (own store), admin/support | Per-dish average stars (feedback drill) — dishes ranked by rated units, `{ storeId, dishes: [{ productId, name?, avg, orders }] }`; a dish inherits the stars of recent rated orders it shipped in (unit-weighted); `?limit=` 1–25, default 10 |
| `GET` | `/catalog/search` | Yes | Search; filters · Stage 140 namePrefix · Stage 160 hasCategory · `brand` |
| `GET` | `/catalog/search/global` | Yes | Cross-store search: `mode=food\|grocery` store pool, products + matched stores + facets + exact `total`; `sort=relevance\|name\|price_asc\|price_desc` |
| `GET` | `/cart` | Yes | Shared cart with optional `includeMeta` and `includeStock`. A missing key is empty. Storage failures return 503 with `details.code=CART_UNAVAILABLE`. |
| `GET` | `/cart/stock-check` | Yes | Grocery AVAILABLE plus this buyer’s live store-specific SOFT holds. Listed dishes have `available: null` and `ok: true`. Unavailable dishes or kitchens return 409. See [cart availability](modules/cart.md#availability-at-checkout). `?shortOnly=true` returns shortages. |
| `POST` | `/cart/trim-stock` | Yes | Trim grocery quantities to buyer-specific stock. Validate menu carts without trimming. On 409 `CART_CHANGED`, reload the cart before retrying. |
| `GET` | `/cart/pin` | Yes | Stage 27/49: saved pin + optional `label` (`404` if none) |
| `PUT` | `/cart/pin` | Yes | Stage 27/49: save `{ lat, lng, citySlug?, label? }` (label ≤240 characters) |
| `DELETE` | `/cart/pin` | Yes | Stage 27: clear saved pin |
| `GET` | `/cart/pins` | Yes | Stage 54/106/119/143/153 list/sort/citySlug/limit/offset |
| `POST` | `/cart/pins` | Yes | Stage 54: add address (max 5; label ≤240 characters) |
| `DELETE` | `/cart/pins` | Yes | Stage 68: clear address book |
| `DELETE` | `/cart/pins/:addressId` | Yes | Stage 54: remove address |
| `PATCH` | `/cart/pins/:addressId` | Yes | Stage 57: edit address fields (label ≤240 characters) |
| `POST` | `/cart/pins/:addressId/use` | Yes | Stage 54: copy to primary pin |
| `PUT` | `/cart` | Yes | Replace cart `{ storeId, items }` with optional `customizations[]`. A 409 for a withdrawn dish or unavailable kitchen preserves the basket. |
| `POST` | `/cart/items` | Yes | Add/merge line; optional `customizations[]` (`{ name, value, pricePaisa? }`; empty `value` = priced add-on line, folded into the line unit price at order creation); grocery stock cap or restaurant listing and intake validation. On 409 `CART_CHANGED`, reload the cart before retrying. |
| `PATCH` | `/cart/items` | Yes | Stage 50: bulk set quantities. On 409 `CART_CHANGED`, reload the cart before retrying. |
| `PATCH` | `/cart/items/:productId` | Yes | Stage 22/41: set qty (0 removes; stock cap 409). On 409 `CART_CHANGED`, reload the cart before retrying. |
| `DELETE` | `/cart/items/:productId` | Yes | Remove line. On 409 `CART_CHANGED`, reload the cart before retrying. |
| `DELETE` | `/cart` | Yes | Clear cart. On 409 `CART_CHANGED`, reload the cart before retrying. |
| `POST` | `/cart/checkout` | Yes | Requires a current `quoteId` from `POST /cart/quote`; rejects PREPAID and omitted tender when online gateway unavailable, before order creation/stock; COD remains available; revalidates cart, server prices and live pin. Grocery checkout reserves live buyer holds and any remaining shared stock atomically. Menu availability is checked again at insertion. After commit, recover a known order via `CHECKOUT_ALREADY_PLACED` and `orderId`. If the city is omitted, the store determines it. The server checks any supplied city against that store before fees or HARD stock. |
| `GET` | `/config/promos` | Yes | Promos; filters · Stage 164 percent · Stage 175 codePrefix |
| `GET` | `/config/promos/:code` | Yes | One promo |
| `PATCH` | `/config/promos/:code` | admin | Update promo overlay (Stage 16) |
| `POST` | `/cart/reorder` | Yes | Revalidate restaurant items before replacing the basket from a past order (default last DELIVERED) |
| `POST` | `/cart/reorder-ai` | Yes | AI reorder — best candidate among recent orders (LLM seam, deterministic fallback); 409 `FEATURE_DISABLED`/`REORDER_NOT_CONFIGURED` |
| `POST` | `/cart/apply-promo` | Yes | Apply promo code; returns discount amount and description |
| `POST` | `/config/city-launch-drafts` | admin | Persist an inactive DRAFT-only city proposal with operator-supplied slug/name and optional validated hours, fees, timezone and coordinates; never activates checkout/dispatch |
| `GET` | `/config/city-launch-drafts/:slug` | admin | Read an inactive city proposal and a read-only readiness assessment (`configComplete`, missing fields, validation issues, blockers, `publishAllowed:false`); never publishes or enables orders; absent slug returns 404 |
| `GET` | `/config/cities` | Yes | Cities; filters · Stage 165/176 fee bounds · Stage 155 hasDefaultStore |
| `GET` | `/config/cities/:slug` | Yes | One city (`gurgaon`, `bangalore`) |
| `GET` | `/config/serviceability` | Yes | `?lat=&lng=` returns eligible outlet hits (`scope=store`) using GeoHash candidates and intake checks. Raw distance must fit the smallest of 5 km, the city and outlet limits. `radiusKm` is that effective limit. `distanceKm` is rounded for display only. City-anchor fallback uses `scope=city`. Supply `storeId` to probe one outlet. |
| `POST` | `/config/serviceability/reload` | admin | Rebuild GeoHash coverage index (city anchors + per-store coords) |
| `PATCH` | `/config/stores/:storeId/geo` | admin | Set outlet coordinates/radius and optional configured `citySlug`: `{ lat, lng, radiusKm?, citySlug? }`; city association drives outlet-specific hours/SLA; explicit city mappings require real outlet coordinates; legacy null mappings use `defaultStoreId` fallback |
| `POST` | `/orders/:id/substitute` | assigned picker (same store) | PICKING only; same category, ≤1.3× price; order total unchanged (price delta reported on fresh success). Grocery stock swap, order-item write and substitution event share a transaction; restaurant menu stock is bypassed. A recorded replacement yields `409 CONFLICT` with `details.code=ALREADY_SUBSTITUTED`, `refreshRequired=true`, and `sameTarget=true/false`; refresh the order rather than replay stock. An unknown outcome without authorized readback preserves the original error. Historical partial effects require reconciliation. |
| `GET` | `/orders/:id/picklist` | order owner; matching active store staff (picker/packer/partner/manager); admin/support | Server-owned pick list and read-only per-line progress |
| `PATCH` | `/orders/:id/picklist/item` | assigned picker only | Body `{ productId, pickedQty, reason? }`; requires `status=PICKING` and `Order.pickerId === auth.sub`; `reason` (`DAMAGED` \| `EXPIRED` \| `NOT_STOCKED`) only on a short pick, cleared at full qty |
| `PATCH` | `/config/cities/:slug` | admin | Hot-update Redis overlay: `{ deliveryFeePaisa?, freeDeliveryAbovePaisa?, slaMinutes?, openLocal?, closeLocal?, radiusKm?, peakBands? }` — fees/thresholds are non-negative PostgreSQL Int32 integers in paisa (≤2147483647) (no numeric-string/boolean/null coercion); SLA is a positive safe integer; radius is a non-negative finite number; effective immediately; `peakBands` = per-city surge windows `[{ startHour, endHour, multiplier }]` (endHour exclusive, ≤ startHour wraps midnight) |
| `GET` | `/config/flags` | Yes | Flags; filters · Stage 135 sort · Stage 145 keyPrefix |
| `GET` | `/config/flags/:key` | Yes | One flag (`reorder`, `auto_dispatch`, …) |
| `PATCH` | `/config/flags/:key` | admin | Body subset of `{ enabled?, killSwitch?, rolloutPercentage?, userIds?, cohorts?, afterDate? }` → Postgres SoT + Redis hot path |
| `GET` | `/notifications` | Yes | Inbox; filters · Stage 138 sort · Stage 148 q |
| `DELETE` | `/notifications` | Yes | Stage 65: clear entire inbox → `{ deleted }` |
| `GET` | `/notifications/unread-count` | Yes | Stage 21/128/158/179 type/since/until |
| `POST` | `/notifications/read-all` | Yes | Stage 21: mark all caller notifications read → `{ updated }` |
| `PUT` | `/notifications/devices` | Yes | Register/transfer FCM token to the authenticated account (NOTIFICATIONS.md) |
| `DELETE` | `/notifications/devices` | Yes | Remove the caller's own FCM token mapping; transferred tokens are unaffected |
| `GET` | `/notifications/preferences` | Yes | Preference center: `{ channels:{push,sms,email}, quietStart, quietEnd, timezone }` |
| `PUT` | `/notifications/preferences` | Yes | Update prefs (channel toggles, quiet hours "HH:MM", timezone) |
| `GET` | `/notifications/:id` | Yes | Get notification (owner or admin/support) |
| `DELETE` | `/notifications/:id` | Yes | Stage 59: delete own notification |
| `PATCH` | `/notifications/:id/read` | Yes | Mark read (owner) |
| `PATCH` | `/notifications/:id/unread` | Yes | Stage 60: mark unread (owner) |
| `GET` | `/dispatch/queue` | partner/manager/admin/support/rider | Queue; filters · Stage 147 sort · Stage 177 minTotal |
| `GET` | `/dispatch/my-assignments` | rider (admin/support + `?riderId`) | Jobs; limit/status · Stage 127 offset |
| `GET` | `/dispatch/my-history` | rider | Completed / failed / returned deliveries (limit 1–100, default 20) |
| `GET` | `/dispatch/loads` | partner/manager/admin/support | Loads; filters · Stage 137 withGps · Stage 156 sort |
| `POST` | `/dispatch/location` | rider | Body `{ lat, lng }` plus optional `at` (source capture time; >30s stale / >5s future rejected), `accuracy`, `speed`, `heading`, `batteryLevel`, `vehicleType` |
| `GET` | `/dispatch/location/:riderId` | rider (self) / ops / buyer (assigned rider) | One rider location |
| `GET` | `/dispatch/locations` | ops / rider (self) | Pool locations; Stage 157 offset · Stage 178 sort |
| `POST` | `/dispatch/location/batch` | rider | Up to 20 pings/call, per-ping staleness guard, 10s throttle |
| `GET` | `/dispatch/assignments/:orderId` | Yes (ops) | Assignment for order |
| `POST` | `/dispatch/assign` | partner/manager/admin/support | Body `{ orderId, riderId? }`. First claim commits with the order event. A retry for that rider returns 201 without another push. A rival gets 409 `ASSIGNMENT_EXISTS`. Production requires an explicit riderId, a persisted rider role, a fresh online heartbeat and real pickup and drop-off coordinates. Failed checks return 409 `RIDER_NOT_ELIGIBLE`, `RIDER_NOT_AVAILABLE` or `DELIVERY_COORDINATES_MISSING`. A missing transaction adapter returns 503 `ASSIGNMENT_UNAVAILABLE`. |
| `POST` | `/dispatch/auto-assign` | partner/manager/admin/support | Development/demo only until verified store-scoped rider supply is deployed. **Production disabled** (`FEATURE_DISABLED`) even when the legacy feature flag is on; do not auto-assign against seeded pool. |
| `POST` | `/dispatch/offers` | partner/manager/admin/support | Body `{ orderId, riderId? }`. Production filters on persisted rider-role identity and online heartbeat, including forced riders; missing live pickup/drop-off yields no offers and Ops escalation. No demo candidates. |
| `GET` | `/dispatch/my-offers` | rider | Open offers for the authenticated rider; stale offers auto-expire on read |
| `GET` | `/dispatch/availability` | rider | Own online/offline availability (heartbeat TTL) |
| `POST` | `/dispatch/availability` | rider | Set availability `{ online, intent?, heartbeat? }`; `heartbeat` renews only, never creates/revives; legacy online while offline → 409 `CLIENT_UPGRADE_REQUIRED`; offline riders excluded from offers |
| `GET` | `/dispatch/contact-capability` | rider | Returns whether the approved masked-call provider is configured; private, no-store |
| `POST` | `/dispatch/orders/:orderId/contact-session` | currently assigned rider | Creates/reuses a short-lived one-way Exotel virtual number for the rider → customer call; returns only `maskedNumber` and `expiresAt`, never real phone numbers; 404 if assignment is not active, 409 if allocation is in progress, 429 after 3 new allocations/minute/rider, 503 if provider is off/unavailable; provider allocation is revoked on reassignment/end where possible and auto-expires as fallback |
| `POST` | `/dispatch/offers/:orderId/accept` | rider | Accept the current unexpired offer, withdraw rivals and assign the order in one transaction. A lost claim returns 409. **Production rechecks** rider identity, current online heartbeat, and pickup/drop-off coordinates before claiming the offer (409 on refusal). |
| `POST` | `/dispatch/offers/:orderId/decline` | rider | Decline own offer → DECLINED, rivals stay open, order stays PACKED |
| `GET` | `/dispatch/surge` | partner/manager/admin/support | Current surge multiplier (≤ 3.0) + demand/supply breakdown |
| `GET` | `/dispatch/surge/zones` | any authenticated session | H3 res-7 surge zones + per-zone multiplier (5-min cache) |
| `GET` | `/dispatch/nearest` | rider/ops | H3 res-9 kRing nearest riders; `k_ring` 0–4, `limit` 1–20 |
| `GET` | `/dispatch/reposition-suggestions` | partner/manager/admin/support | Advisory pre-positioning suggestions; `?minDemandMultiplier=` (≥1) `?limit=` (1–100) |
| `GET` | `/dispatch/escalations` | partner/manager/admin/support | Capped newest-first log; partner/manager see only events for orders in their DB-authorized store scope; admin/support global |
| `POST` | `/dispatch/escalations/:id/resolve` | partner/manager/admin/support | Mark escalation handled; `{ note? }` (≤500) — idempotent; partner/manager must own/manage the event's target order store |
| `POST` | `/dispatch/escalations/:id/reassign` | partner/manager/admin/support | Claim an escalated PACKED order with `{ riderId, note? }`. Success closes the escalation and returns 201. A stale escalation cannot replace the winner (409). Partners and managers must own or manage the order’s store. |
| `GET` | `/dispatch/batch/status` | admin | Batch collector status: `{ peak, pending, windowMs, lastFlushAt, lastFlushCount }` |
| `POST` | `/dispatch/batch/flush` | admin | Force-flush queued batch jobs via Hungarian solver (no 500ms wait) |
| `PATCH` | `/dispatch/batch/peak` | admin | Body `{ peak: boolean }` — ops override of peak batching gate |
| `GET` | `/compliance/welfare/:state/:quarter` | ops roles | Welfare fee summary (rides by class + fee + filing) |
| `POST` | `/compliance/welfare/:state/:quarter/filing` | admin/support | Mark quarterly filing deposited `{ depositDate?, receiptUrl? }` |
| `GET` | `/compliance/welfare/me` | any authenticated session | Rider transparency: own welfare accruals, totals, per-quarter breakdown |
| `GET` | `/compliance/accruals` | ops roles | Per-ride welfare accruals; filters `riderId`/`state`/`quarter`/`limit` |
| `POST` | `/returns` | buyer | Body `{ orderId, reasonCode, description?, evidenceUrls?, orderItemIds? }` → PENDING return; `orderItemIds` = partial-line return (validated ⊆ order, line-level refund at inspect) |
| `GET` | `/returns` | buyer (own) / admin/support | Returns; filter `status`/`limit` |
| `GET` | `/returns/:id` | owner buyer / admin/support | One return request |
| `POST` | `/returns/:id/cancel` | buyer (owner) | Cancel PENDING return |
| `POST` | `/returns/:id/inspect` | admin/support | Body `{ verified, notes?, fssaiFlag? }` → RESOLVED (refund+restock if verified; rejected → order `REJECTED` terminal, notes become reject reason) |
| `POST` | `/returns/:id/resolve` | admin | Body `{ type, amountPaisa?, notes? }` override resolution (REJECTED → order `REJECTED` terminal) |
| `POST` | `/support` | buyer or rider | `{ subject, message, orderId? }` creates an open case with an initial message. An optional `Idempotency-Key` replays the same actor’s case as 201. Changed payload returns 409. |
| `GET` | `/support` | buyer (own) / admin/support | Cases; filter `status`/`limit` |
| `GET` | `/support/:id` | owner buyer / admin/support | One case with message thread |
| `GET` | `/support/:id/timeline` | owner buyer / admin/support | Case timeline: messages + the order's authoritative event trail, time-ordered (W7) |
| `POST` | `/support/:id/replies` | buyer or rider (own, OPEN) / admin/support | `{ body }` returns a message as 201. The optional `Idempotency-Key` is scoped to case and author. Identical replies replay after closure. Changed text returns 409. |
| `PATCH` | `/support/:id` | admin/support | Body `{ status?, intent? }`; `CLOSED` terminal; reopen sets `resolvedAt` null |
| `POST` | `/payouts/weekly` | admin | C1.2 weekly batch; body `{ week? }` (ISO, default previous). If the selected week has delivered rider assignments and no approved rider rate card is configured, returns `409 RIDER_RATE_CARD_NOT_CONFIGURED` before writing rider or partner settlements. Partner settlement calculation resumes only for a batch with no unpriced rider deliveries. |
| `GET` | `/payouts/earnings/me` | rider/partner | C1.4 read-only accrual snapshot |
| `GET` | `/payouts/settlements` | self; admin/support w/ `payeeId`+`payeeType` | C1.3 settlement list; `?limit=` |
| `POST` | `/payouts/payout` | admin | C1.6 create payout; settlement recipient is authoritative; idempotent on `idempotencyKey` |
| `POST` | `/payouts/clawbacks` | admin | C1.5 record fraud clawback (PENDING) |
| `POST` | `/payouts/clawbacks/:id/apply` | admin | C1.5 apply clawback to next payout |
| `POST` | `/payouts/financial-settlement` | admin | C2.1 ingest PSP report → reconciliation status |
| `GET` | `/payouts/mismatches` | admin/support | C2.2 reconciliation mismatches; `?limit=` |
| `GET` | `/ai/costs` | admin | D2 per-feature AI spend snapshot (in-memory) |
| `POST` | `/ai/suggest` | none (rate-limited) | Smart search: products + summary line (buyer `useAI`) |
| `POST` | `/ai/voice-intent` | none (rate-limited) | Voice transcript → structured intent (buyer-mobile seam) |
| `POST` | `/assistant/plan` | buyer | Shopping-assistant basket plan (buyer-web AI plan button) |
| `POST` | `/spark/ask` | partner/manager (own store), admin/support | Zomato Spark — grounded partner assistant: `{ storeId, question(≤300) }` → `{ answer, source, facts }`. Answers phrased only from real facts (Owner's-Hub window report, rating aggregate, window bestseller); LLM gloss when `LLM_ENABLED=1`, deterministic stands on degrade/failure. Kitchen → 403 (no KPI signal) |

---

### 17.1 Health check

| Field | Value |
| --- | --- |
| **Name** | Health check |
| **Purpose** | Report process health and dependency connectivity |
| **Method / URL** | `GET /health` |
| **Auth** | None |

#### Success response `200`

```json
{
  "status": "ok",
  "checks": {
    "database": "ok",
    "redis": "ok",
    "uptime": "123.45"
  }
}
```

| Field | Type | Description |
| --- | --- | --- |
| `status` | `"ok"` | All checks passed |
| `checks.database` | `"ok"` \| `"error"` | Prisma `SELECT 1` |
| `checks.redis` | `"ok"` \| `"error"` | Redis `PING` |
| `checks.uptime` | string | `process.uptime()` as string |

#### Degraded response `503`

```json
{
  "status": "degraded",
  "checks": {
    "database": "error",
    "redis": "ok",
    "uptime": "123.45"
  }
}
```

Returned when database or Redis check fails. Use for orchestration readiness probes.

#### Probe variants

| Endpoint | Purpose | Behavior |
| --- | --- | --- |
| `GET /health` | Aggregate health (DB + Redis + uptime + prototypes) | `200 ok` / `503 degraded` |
| `GET /healthz` | Liveness — process alive | Always `200 { "status": "ok" }`, no dependency check |
| `GET /readyz` | Readiness — can serve traffic | Same DB + Redis gate as `/health`; `503 degraded` on failure |

Kubernetes-style lifecycle: `healthz` = liveness, `readyz` = readiness, `health` = operator aggregate.

#### Examples

```bash
curl -sS http://localhost:3000/health
```

```typescript
const res = await fetch('http://localhost:3000/health');
const body = await res.json();
console.log(body.status, body.checks);
```

```python
import requests
r = requests.get("http://localhost:3000/health")
print(r.status_code, r.json())
```

---

### 17.1b OpenAPI specification

| Field | Value |
| --- | --- |
| **Name** | OpenAPI discovery |
| **Purpose** | Download the machine-readable Stage 1 contract |
| **Methods / URLs** | `GET /openapi.json`, `GET /openapi.yaml` |
| **Auth** | None |

#### Success `200`

- `/openapi.json` — `Content-Type: application/json` body is the OpenAPI 3.1 document
- `/openapi.yaml` — `Content-Type: application/yaml` body is `docs/openapi.yml`

#### Error `404`

Returned when the deployment image or process cannot resolve the spec files (missing `docs/openapi.*`).

```bash
curl -sS http://localhost:3000/openapi.json | head -c 200
curl -sS http://localhost:3000/openapi.yaml | head -n 5
```

Repo sources of truth: [openapi.yml](./openapi.yml) and generated [openapi.json](./openapi.json). Regenerate JSON after YAML edits:

```bash
python3 -c "import yaml,json; d=yaml.safe_load(open('docs/openapi.yml')); json.dump(d, open('docs/openapi.json','w'), indent=2)"
```

---

### 17.2 Create order

| Field | Value |
| --- | --- |
| **Name** | Create order |
| **Purpose** | Create a new order in `CREATED` status for the authenticated buyer |
| **Method / URL** | `POST /orders` |
| **Auth** | Bearer session token required |
| **Side effects** | Pricing requires a listed product at the submitted store (**400** otherwise). Grocery orders reserve HARD stock (**409** if insufficient). For restaurants the insert locks and rechecks the dishes (**409** if withdrawn after pricing). |

#### Request body

| Field | Type | Required | Constraints |
| --- | --- | --- | --- |
| `storeId` | string (UUID) | Yes | Must be UUID format |
| `items` | array | Yes | Min length 1 |
| `items[].productId` | string (UUID) | Yes | UUID |
| `items[].quantity` | integer | Yes | Positive integer (`> 0`) |
| `deliveryLat` | number | No | Drop-off latitude, −90…90. Send with `deliveryLng` or not at all — a half-specified destination is **400** |
| `deliveryLng` | number | No | Drop-off longitude, −180…180 |

`buyerId` is **not** accepted from the client; it is set from authenticated user id (`sub`).
`deliveryLat`/`deliveryLng` are the buyer's drop-off pin and both are mandatory in production. An incomplete pair is rejected in every environment. The production route also requires `Idempotency-Key` and a configured server-authoritative store-city/pricing/serviceability resolver; it rejects unknown stores/cities, out-of-range destinations, closed outlets and missing policy wiring before inventory reservation. Delivery fees, surge and free-delivery thresholds come from server configuration, never buyer-supplied amounts. Admin and buyer roles may create orders. The default tender is PREPAID and is rejected while production online checkout is disabled; use `paymentMethod: "COD"` for production COD orders. The order row and idempotency pointer commit atomically for keyed requests; stock reservations are journalled separately and require crash recovery/reconciliation checks.

#### Success response `201` — `Order`

| Field | Type | Description |
| --- | --- | --- |
| `id` | string (UUID) | Order id |
| `buyerId` | string | Authenticated user id |
| `storeId` | string (UUID) | Store id |
| `items` | `OrderItem[]` | Line items with priced units |
| `items[].productId` | string | Product id |
| `items[].quantity` | integer | Quantity ordered |
| `items[].unitPricePaisa` | integer | Unit price snapshot in paisa |
| `status` | string | Initial `CREATED` |
| `totalPaisa` | integer | Sum of `unitPricePaisa * quantity` |
| `createdAt` | string | ISO timestamp |
| `updatedAt` | string | ISO timestamp |

#### Errors

| Status | Code | Cause | Resolution |
| --- | --- | --- | --- |
| 401 | `UNAUTHORIZED` | No auth | Send Bearer token |
| 400 | `VALIDATION_ERROR` | Invalid body | Fix `details` paths |
| 429 | — | Rate limited | Back off |

#### Examples

```bash
# After: pnpm eco db:seed  and TOKEN from `pnpm mint-token buyer`
curl -sS -X POST http://localhost:3000/orders \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d '{
    "storeId": "22222222-2222-4222-8222-222222222222",
    "items": [
      { "productId": "33333333-3333-4333-8333-333333333333", "quantity": 2 }
    ]
  }'
# Expected line total: 2 × 4500 = 9000 paisa
```

```typescript
const res = await fetch('http://localhost:3000/orders', {
  method: 'POST',
  headers: {
    Authorization: `Bearer ${token}`,
    'Content-Type': 'application/json',
  },
  body: JSON.stringify({
    storeId: '22222222-2222-4222-8222-222222222222',
    items: [{ productId: '33333333-3333-4333-8333-333333333333', quantity: 2 }],
  }),
});
const order = await res.json();
```

```python
import requests
r = requests.post(
    "http://localhost:3000/orders",
    headers={"Authorization": f"Bearer {token}"},
    json={
        "storeId": "22222222-2222-4222-8222-222222222222",
        "items": [{"productId": "33333333-3333-4333-8333-333333333333", "quantity": 2}],
    },
)
print(r.status_code, r.json())
```

#### Success response example

```json
{
  "id": "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
  "buyerId": "11111111-1111-4111-8111-111111111111",
  "storeId": "22222222-2222-4222-8222-222222222222",
  "items": [
    {
      "productId": "33333333-3333-4333-8333-333333333333",
      "quantity": 2,
      "unitPricePaisa": 4500
    }
  ],
  "status": "CREATED",
  "totalPaisa": 9000,
  "deliveryFeePaisa": 5220,
  "surgeMultiplier": 1.8,
  "surgeFeePaisa": 2320,
  "createdAt": "2026-07-24T10:00:00.000Z",
  "updatedAt": "2026-07-24T10:00:00.000Z"
}
```

Fee itemization (`DYNAMIC_PRICING.md`): `deliveryFeePaisa` = fee actually charged (0 = free); `surgeMultiplier` applied at checkout; `surgeFeePaisa` = uplift vs base city fee.

#### Related endpoints

- `POST /payments/checkout` — pay for the order
- `PATCH /orders/:id/status` — advance lifecycle
- [ORDER_STATE_MACHINE.md](./ORDER_STATE_MACHINE.md) — domain transition rules

---

### 17.3 List orders

| Field | Value |
| --- | --- |
| **Name** | List orders |
| **Purpose** | List orders for the authenticated buyer, newest first |
| **Method / URL** | `GET /orders` |
| **Auth** | Bearer session token required |

#### Query parameters

| Name | Required | Description |
| --- | --- | --- |
| `buyerId` | No | **Admin only.** Buyer UUID to list. Ignored for non-admin (always `user.sub`). |

#### Success response `200`

JSON array of `Order` objects (same schema as create). Empty list is `[]`.

#### Errors

| Status | Code | Cause | Resolution |
| --- | --- | --- | --- |
| 401 | `UNAUTHORIZED` | No auth | Send Bearer token |

#### Examples

```bash
curl -sS http://localhost:3000/orders \
  -H "Authorization: Bearer $TOKEN"
```

```typescript
const res = await fetch('http://localhost:3000/orders', {
  headers: { Authorization: `Bearer ${token}` },
});
const orders = await res.json();
```

```python
r = requests.get(
    "http://localhost:3000/orders",
    headers={"Authorization": f"Bearer {token}"},
)
print(r.json())
```

---

### 17.4 Get order

| Field | Value |
| --- | --- |
| **Name** | Get order |
| **Purpose** | Return a single order with items |
| **Method / URL** | `GET /orders/:id` |
| **Auth** | Bearer session token required; owner or admin |

#### Path parameters

| Name | Type | Required | Description |
| --- | --- | --- | --- |
| `id` | string (UUID) | Yes | Order id |

#### Success response `200`

Single `Order` object.

#### Errors

| Status | Code | Cause | Resolution |
| --- | --- | --- | --- |
| 401 | `UNAUTHORIZED` | No auth | Send Bearer token |
| 404 | `NOT_FOUND` | Missing order or not owner (non-admin) | Verify id and principal |

#### Examples

```bash
curl -sS "http://localhost:3000/orders/$ORDER_ID" \
  -H "Authorization: Bearer $TOKEN"
```

```typescript
const res = await fetch(`http://localhost:3000/orders/${orderId}`, {
  headers: { Authorization: `Bearer ${token}` },
});
if (res.status === 404) throw new Error('Order not found');
const order = await res.json();
```

```python
r = requests.get(
    f"http://localhost:3000/orders/{order_id}",
    headers={"Authorization": f"Bearer {token}"},
)
r.raise_for_status()
print(r.json())
```

---

### 17.5 Transition order status

| Field | Value |
| --- | --- |
| **Name** | Transition order status |
| **Purpose** | Move an order to a new status if the transition is allowed |
| **Method / URL** | `PATCH /orders/:id/status` |
| **Auth** | Bearer session; owner (`order.buyerId`) or `admin` |
| **Side effects** | Updates `Order.status`; appends `OrderEvent` with `actorId = user.sub` |

#### Path parameters

| Name | Type | Required | Description |
| --- | --- | --- | --- |
| `id` | string (UUID) | Yes | Order id |

#### Request body

| Field | Type | Required | Constraints |
| --- | --- | --- | --- |
| `status` | string | Yes | Must be a known order status key (see table below) |

#### Allowed statuses (state machine keys)

`CREATED`, `PENDING_PAYMENT`, `PAYMENT_CONFIRMED`, `STORE_ACCEPTED`, `PICKING`, `PACKED`, `ASSIGNED`, `PICKED_UP`, `IN_TRANSIT`, `DELIVERED`, `FAILED_DELIVERY`, `RE_ATTEMPT`, `RETURNED`, `REJECTED`, `CANCELLED`, `REFUNDED`, `SETTLEMENT_PENDING`, `SETTLED`

#### Allowed transitions

| From | To |
| --- | --- |
| `CREATED` | `PENDING_PAYMENT`, `CANCELLED` |
| `PENDING_PAYMENT` | `PAYMENT_CONFIRMED`, `CANCELLED` |
| `PAYMENT_CONFIRMED` | `STORE_ACCEPTED`, `CANCELLED` |
| `STORE_ACCEPTED` | `PICKING`, `CANCELLED` |
| `PICKING` | `PACKED`, `CANCELLED` |
| `PACKED` | `ASSIGNED`, `CANCELLED` |
| `ASSIGNED` | `PICKED_UP` |
| `PICKED_UP` | `IN_TRANSIT` |
| `IN_TRANSIT` | `DELIVERED`, `FAILED_DELIVERY` |
| `FAILED_DELIVERY` | `RE_ATTEMPT`, `RETURNED` |
| `RE_ATTEMPT` | `IN_TRANSIT`, `RETURNED` |
| `RETURN_REQUESTED` | `RETURNED`, `REJECTED` |
| `RETURNED` | `SETTLEMENT_PENDING` |
| `REJECTED` | _(terminal)_ |
| `CANCELLED` | `REFUNDED` |
| `REFUNDED` | `SETTLEMENT_PENDING` |
| `SETTLEMENT_PENDING` | `SETTLED` |
| `SETTLED` | _(terminal)_ |
| `DELIVERED` | _(terminal)_ |

#### Success response `200`

Updated `Order` object.

#### Errors

| Status | Code | Cause | Resolution | Retry |
| --- | --- | --- | --- | --- |
| 401 | `UNAUTHORIZED` | No auth | Send Bearer token | After auth |
| 400 | `VALIDATION_ERROR` | Unknown status string | Use a valid status enum value | No |
| 404 | `NOT_FOUND` | Order missing, not owner (non-admin), **or** transition not allowed | Verify principal; `GET` order; choose legal next state | After correcting target status |

#### Examples

```bash
curl -sS -X PATCH "http://localhost:3000/orders/$ORDER_ID/status" \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"status":"PENDING_PAYMENT"}'
```

```typescript
const res = await fetch(`http://localhost:3000/orders/${orderId}/status`, {
  method: 'PATCH',
  headers: {
    Authorization: `Bearer ${token}`,
    'Content-Type': 'application/json',
  },
  body: JSON.stringify({ status: 'PENDING_PAYMENT' }),
});
```

```python
r = requests.patch(
    f"http://localhost:3000/orders/{order_id}/status",
    headers={"Authorization": f"Bearer {token}"},
    json={"status": "PENDING_PAYMENT"},
)
print(r.status_code, r.json())
```

---

### 17.6 Create payment checkout

| Field | Value |
| --- | --- |
| **Name** | Create payment checkout |
| **Purpose** | Create a `PENDING` payment for an order |
| **Method / URL** | `POST /payments/checkout` |
| **Auth** | Bearer session token required |
| **Side effects** | Inserts `Payment` with `status: PENDING`, `userId` from session |
| **Idempotency** | Optional `Idempotency-Key` header (legacy alias `X-Idempotency-Key` accepted). See replay semantics below. |

#### Request body

| Field | Type | Required | Constraints |
| --- | --- | --- | --- |
| `orderId` | string (UUID) | Yes | UUID |
| `amountPaisa` | integer | No | Defaults to order `totalPaisa` when omitted; must match if sent |
| `provider` | string | No | Defaults to `youpi`; Razorpay and mock prepaid creation are retired; returns ONLINE_PAYMENT_UNAVAILABLE when YouPI sandbox is off |

#### Request headers

| Header | Required | Constraints |
| --- | --- | --- |
| `Idempotency-Key` | No | 8–128 chars of `[A-Za-z0-9._:-]`; legacy alias `X-Idempotency-Key` accepted |

#### Idempotency semantics (with `Idempotency-Key`)

- **First call with a key**: creates the payment → `201`.
- **Replay — same key + same request body**: returns the existing payment → `200` (no new row; the key is stored on the Payment row and the unique constraint is the race guard for concurrent double-taps — exactly one payment per key). For pending YouPI payments, the service rechecks that the order is payable and its price has not changed before requesting another hosted session; a cancelled or repriced order is rejected.
- **Replay — same key + different request body** (`orderId`, `userId`, `amountPaisa`, or `provider` differs): `409 IDEMPOTENCY_KEY_CONFLICT`.
- **No key**: legacy behavior unchanged — each call creates a new payment (a second checkout for the same `orderId` still fails `409 PAYMENT_EXISTS`).

#### Success response `201` — `Payment` (created)

| Field | Type | Description |
| --- | --- | --- |
| `id` | string (UUID) | Payment id |
| `orderId` | string | Order id |
| `userId` | string | Payer user id |
| `status` | `"PENDING"` \| `"CONFIRMED"` \| `"FAILED"` \| `"REFUNDED"` | Lifecycle status |
| `amountPaisa` | integer | Amount in paisa |
| `provider` | string | PSP identifier |
| `gatewayTxId` | string, optional | Set only after authorized confirmation |
| `youpiPaymentId` | string or null, optional | Unique provider session ID linked in PostgreSQL before the hosted URL is returned; not proof of settlement |
| `createdAt` | string | ISO timestamp |
| `updatedAt` | string | ISO timestamp |

Success response `200` — same `Payment` shape (idempotent replay of an existing payment).

**Experimental YouPI checkout response:** when `YOUPI_SANDBOX_ENABLED=1` in non-production, the response also includes
`youpi: { paymentId, checkoutUrl }`. Only the app's verified allowlisted hosted checkout URL may be opened.
The gateway's signed `POST /payments/youpi/webhook` is advisory and returns 202; neither a UTR, bank
notification nor an operator-uploaded statement triggers payment confirmation in Faltu. Refunds for
`provider=youpi` are blocked until independent bank settlement and refund reconciliation exist.
Razorpay new checkouts and production online payments are disabled; COD remains enabled. Every new YouPI checkout requires an authoritative injected order lookup: buyer, order status and current server total must match. The order is checked again after gateway I/O; if it was cancelled or repriced while the session was created, Faltu stores the session ID for callback correlation but withholds its hosted URL. A successful YouPI sandbox checkout response is recorded against `Payment.youpiPaymentId` before the URL is returned. Signed callbacks that name another gateway session fail with 409; callbacks arriving before session persistence receive retryable 503.

#### Errors

| Status | Code | Cause | Resolution |
| --- | --- | --- | --- |
| 401 | `UNAUTHORIZED` | No auth | Send Bearer token |
| 400 | `VALIDATION_ERROR` | Invalid body | Fix fields |
| 400 | `BAD_REQUEST` | Invalid `Idempotency-Key` (not 8–128 chars of `[A-Za-z0-9._:-]`) | Send a well-formed key |
| 409 | `CONFLICT` (`details.code`: `IDEMPOTENCY_KEY_CONFLICT`) | Same `Idempotency-Key` reused with a different request body | Reuse the original request or a new key |
| 409 | `CONFLICT` (`details.code`: `ORDER_NOT_PAYABLE` / `PAYMENT_EXISTS`) | Order not payable, or a payment already exists for the order | Get existing payment |
| 409 | `CONFLICT` (`details.code`: `YOUPI_SESSION_CONFLICT` / `YOUPI_SESSION_INVALID`) | Gateway returned a reused, changed or malformed hosted-session ID | Stop and review provider idempotency; do not redirect buyer |
| 503 | `ORDER_LOOKUP_UNAVAILABLE` | Authoritative order ownership/amount lookup is missing | Do not initiate online checkout; repair the service dependency |
| 400 | `BAD_REQUEST` | Checkout amount is not a positive PostgreSQL Int32 paisa value | Fix invalid amount; never round currency |

#### Examples

```bash
curl -sS -X POST http://localhost:3000/payments/checkout \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -H "Idempotency-Key: checkout_aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa" \
  -d '{
    "orderId": "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
    "amountPaisa": 9000,
    "provider": "razorpay"
  }'
```

```typescript
const res = await fetch('http://localhost:3000/payments/checkout', {
  method: 'POST',
  headers: {
    Authorization: `Bearer ${token}`,
    'Content-Type': 'application/json',
    'Idempotency-Key': `checkout_${orderId}`,
  },
  body: JSON.stringify({
    orderId,
    amountPaisa: 9000,
    provider: 'razorpay',
  }),
});
const payment = await res.json();
```

```python
r = requests.post(
    "http://localhost:3000/payments/checkout",
    headers={
        "Authorization": f"Bearer {token}",
        "Idempotency-Key": f"checkout_{order_id}",
    },
    json={
        "orderId": order_id,
        "amountPaisa": 9000,
        "provider": "razorpay",
    },
)
print(r.json())
```

#### Success response example

```json
{
  "id": "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
  "orderId": "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
  "userId": "11111111-1111-4111-8111-111111111111",
  "status": "PENDING",
  "amountPaisa": 9000,
  "provider": "razorpay",
  "createdAt": "2026-07-24T10:01:00.000Z",
  "updatedAt": "2026-07-24T10:01:00.000Z"
}
```

#### Related endpoints

- `POST /payments/:id/confirm`
- `GET /payments/:id`
- [PAYMENT_ARCHITECTURE.md](./PAYMENT_ARCHITECTURE.md)

---

### 17.7 Get payment

| Field | Value |
| --- | --- |
| **Name** | Get payment |
| **Purpose** | Return a payment by id |
| **Method / URL** | `GET /payments/:id` |
| **Auth** | Bearer session; owner or admin |

#### Path parameters

| Name | Type | Required | Description |
| --- | --- | --- | --- |
| `id` | string (UUID) | Yes | Payment id |

#### Success response `200`

Single `Payment` object.

#### Errors

| Status | Code | Cause | Resolution |
| --- | --- | --- | --- |
| 401 | `UNAUTHORIZED` | No auth | Send Bearer token |
| 404 | `NOT_FOUND` | Missing or not owner | Verify id and principal |

#### Examples

```bash
curl -sS "http://localhost:3000/payments/$PAYMENT_ID" \
  -H "Authorization: Bearer $TOKEN"
```

```typescript
const res = await fetch(`http://localhost:3000/payments/${paymentId}`, {
  headers: { Authorization: `Bearer ${token}` },
});
```

```python
r = requests.get(
    f"http://localhost:3000/payments/{payment_id}",
    headers={"Authorization": f"Bearer {token}"},
)
print(r.json())
```

---

### 17.8 Confirm payment

| Field | Value |
| --- | --- |
| **Name** | Confirm payment |
| **Purpose** | Mark a payment `CONFIRMED` with a gateway transaction id |
| **Method / URL** | `POST /payments/:id/confirm` |
| **Auth** | Bearer session; owner or admin |
| **Idempotency** | Same `gatewayTxId` returns the existing payment if already recorded |

#### Path parameters

| Name | Type | Required | Description |
| --- | --- | --- | --- |
| `id` | string (UUID) | Yes | Payment id |

#### Request body

| Field | Type | Required | Constraints |
| --- | --- | --- | --- |
| `gatewayTxId` | string | Yes | Non-schema-length-limited string from the PSP |

#### Success response `200`

`Payment` with `status: "CONFIRMED"` and `gatewayTxId` set (or previously confirmed payment with same gateway id).

#### Errors

| Status | Code | Cause | Resolution |
| --- | --- | --- | --- |
| 401 | `UNAUTHORIZED` | No auth | Send Bearer token |
| 400 | `VALIDATION_ERROR` | Missing/invalid `gatewayTxId` | Send `{ "gatewayTxId": "<non-empty string>" }` |
| 404 | `NOT_FOUND` | Missing payment or not owner | Verify id and principal |

#### Examples

```bash
curl -sS -X POST "http://localhost:3000/payments/$PAYMENT_ID/confirm" \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"gatewayTxId":"pay_gateway_abc123"}'
```

```typescript
const res = await fetch(`http://localhost:3000/payments/${paymentId}/confirm`, {
  method: 'POST',
  headers: {
    Authorization: `Bearer ${token}`,
    'Content-Type': 'application/json',
  },
  body: JSON.stringify({ gatewayTxId: 'pay_gateway_abc123' }),
});
```

```python
r = requests.post(
    f"http://localhost:3000/payments/{payment_id}/confirm",
    headers={"Authorization": f"Bearer {token}"},
    json={"gatewayTxId": "pay_gateway_abc123"},
)
print(r.json())
```

---

### 17.9 Get inventory level

| Field | Value |
| --- | --- |
| **Name** | Get inventory level |
| **Purpose** | Return available and reserved quantities for a product in a store |
| **Method / URL** | `GET /inventory/:storeId/:productId` |
| **Auth** | Bearer session token required (any role) |

#### Path parameters

| Name | Type | Required | Constraints |
| --- | --- | --- | --- |
| `storeId` | string (UUID) | Yes | UUID |
| `productId` | string (UUID) | Yes | UUID |

#### Success response `200` — `InventoryLevel`

| Field | Type | Description |
| --- | --- | --- |
| `productId` | string | Product id |
| `storeId` | string | Store id |
| `available` | integer | Sum of quantities with status `AVAILABLE` |
| `reserved` | integer | Sum of quantities with status `SOFT` or `HARD` |

Missing stock rows yield zeros (`available: 0`, `reserved: 0`), not 404.

#### Errors

| Status | Code | Cause | Resolution |
| --- | --- | --- | --- |
| 401 | `UNAUTHORIZED` | No auth | Send Bearer token |
| 400 | `VALIDATION_ERROR` | Path params not UUIDs | Fix path segments |

#### Examples

```bash
curl -sS "http://localhost:3000/inventory/$STORE_ID/$PRODUCT_ID" \
  -H "Authorization: Bearer $TOKEN"
```

```typescript
const res = await fetch(
  `http://localhost:3000/inventory/${storeId}/${productId}`,
  { headers: { Authorization: `Bearer ${token}` } },
);
const level = await res.json();
```

```python
r = requests.get(
    f"http://localhost:3000/inventory/{store_id}/{product_id}",
    headers={"Authorization": f"Bearer {token}"},
)
print(r.json())
```

#### Success response example

```json
{
  "productId": "33333333-3333-4333-8333-333333333333",
  "storeId": "22222222-2222-4222-8222-222222222222",
  "available": 42,
  "reserved": 3
}
```

---

### 17.10 Create return request

| Field | Value |
| --- | --- |
| **Name** | Create return request |
| **Purpose** | Buyer requests a return for a DELIVERED order within the return window |
| **Method / URL** | `POST /returns` |
| **Auth** | Bearer session token required (buyer role) |

#### Request body

| Field | Type | Required | Description |
| --- | --- | --- | --- |
| `orderId` | string (UUID) | Yes | Order to return |
| `reasonCode` | string | Yes | One of `DAMAGED`, `EXPIRED`, `WRONG_ITEM`, `UNDERWEIGHT`, `MISSING`, `QUALITY`, `OTHER` |
| `description` | string | No | Free-text reason (max 1000 chars) |
| `evidenceUrls` | string[] | No | Photo/video URLs (max 4, https only) |
| `orderItemIds` | string[] | No | Partial-line return: OrderItem ids to return (max 50, must belong to the order) |

#### Success response `201` — `ReturnRequest`

| Field | Type | Description |
| --- | --- | --- |
| `id` | string (UUID) | Return request id |
| `orderId` | string (UUID) | Order id |
| `buyerId` | string (UUID) | Buyer id |
| `reasonCode` | string | One of 7 codes |
| `description` | string \| null | Free-text reason |
| `evidenceUrls` | string[] | Evidence URLs |
| `orderItemIds` | string[] | Partial-line return OrderItem ids (empty = whole order) |
| `status` | string | `PENDING`, `CANCELLED`, `RESOLVED` |
| `verified` | boolean \| null | Inspection result |
| `inspectorNotes` | string \| null | Ops notes |
| `fssaiFlag` | boolean | FSSAI compliance flag |
| `resolutionType` | string \| null | `REFUND`, `REPLACEMENT`, `COUPON`, `REJECTED` |
| `resolutionAmountPaisa` | integer \| null | Partial refund amount (paisa); null = full refund |
| `resolutionNotes` | string \| null | Resolution notes |
| `createdAt` | string (ISO8601) | Creation timestamp |
| `updatedAt` | string (ISO8601) | Last update |
| `resolvedAt` | string (ISO8601) \| null | Resolution timestamp |

#### Errors

| Status | Code | Cause | Resolution |
| --- | --- | --- | --- |
| 400 | `INVALID_RETURN_ITEMS` | `orderItemIds` references lines not on the order | Fix `orderItemIds` to valid lines |
| 401 | `UNAUTHORIZED` | No auth | Send Bearer token |
| 403 | `FORBIDDEN` | Not the order's buyer | Use the buyer's session token |
| 409 | `CONFLICT` | Return already requested for this order | Cannot create duplicate |
| 429 | `RATE_LIMITED` | Global rate limit exceeded | Retry after `Retry-After` seconds |

#### Examples

```bash
curl -sS -X POST "http://localhost:3000/returns" \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d '{
    "orderId": "ORDER_UUID",
    "reasonCode": "MISSING",
    "orderItemIds": ["ITEM_UUID"]
  }'
```

```typescript
const res = await fetch('http://localhost:3000/returns', {
  method: 'POST',
  headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
  body: JSON.stringify({ orderId, reasonCode: 'MISSING', orderItemIds: [itemId] }),
});
const ret = await res.json();
```

---

### 17.11 Inspect return request

| Field | Value |
| --- | --- |
| **Name** | Inspect return request |
| **Purpose** | Ops verifies or rejects a return; verified triggers refund+restock |
| **Method / URL** | `POST /returns/:id/inspect` |
| **Auth** | Bearer session token required (admin/support role) |

#### Request body

| Field | Type | Required | Description |
| --- | --- | --- | --- |
| `verified` | boolean | Yes | `true` = approved (refund+restock), `false` = rejected |
| `notes` | string | No | Inspector notes (max 1000 chars) |
| `fssaiFlag` | boolean | No | Set if FSSAI compliance issue |

#### Success response `200` — `ReturnRequest` (resolved)

Same fields as `POST /returns` with `status: RESOLVED`, `verified`, `resolutionType`, `resolutionAmountPaisa`, `resolvedAt` populated.

#### Errors

| Status | Code | Cause | Resolution |
| --- | --- | --- | --- |
| 401 | `UNAUTHORIZED` | No auth | Send Bearer token |
| 403 | `FORBIDDEN` | Role not admin/support | Use an ops session token |
| 409 | `CONFLICT` | Return not in PENDING state | Inspect only PENDING returns |

---

### 17.12 Payout settlement (C1/C2)

Weekly rider + partner payout settlement (CONTEXT.md: Payout Settlement / Payout / Payout Clawback / Financial Settlement; partner leg keyed on `Store.partnerId`). All endpoints under `/payouts`.

#### `POST /payouts/weekly` (admin)

| Field | Type | Required | Description |
| --- | --- | --- | --- |
| `week` | string | No | ISO week `YYYY-Www`; default = previous week |

Rider earnings are deliberately not calculated until Finance/Operations approve a versioned, effective-dated rate card with immutable historical inputs. If the selected week contains any DELIVERED rider assignments, the endpoint returns `409 RIDER_RATE_CARD_NOT_CONFIGURED` before writing either rider or partner settlements; it does not substitute a placeholder amount. When no delivered rider assignments require an unapproved rate, the batch calculates menu-store partner settlements at 15% of food gross (`totalPaisa - deliveryFeePaisa`; dark-store inventory is excluded). Existing READY/PAYOUT_CREATED snapshots are never overwritten. The period is keyed on `Order.deliveredAt` (set at the DELIVERED transition — a later return doesn't shift the settlement week).

Success `201`: `{ count, settlements }` with `settlements[]` = `{ id, payeeId, payeeType, week, grossPaisa, deductionsPaisa, netPaisa, status, orderIds }`.

#### `GET /payouts/earnings/me` (rider/partner)

Read-only accrual: `{ currentWeek: { grossPaisa, netPaisa, orderCount }, lastSettledWeek: { week, netPaisa } | null, pendingPayouts }`.

#### `GET /payouts/settlements` (self; admin/support with `payeeId` + `payeeType` query)

Settlement history, newest week first. `?limit=` max 200. Current self-scoped API rows include `orderCount` and `payout`. `orderCount: null` means a legacy settlement has no usable order ID list, not that it contains zero orders. `payout: null` means no linked payout row was found. During a rolling deployment, an omitted `payout` field means the server is an older version and payout state is unknown — clients must not treat omission as proof that no payout exists. The payout summary exposes only its ID, amount, method, status, gateway reference, created time and processed time; account snapshots and internal failure reasons are not returned. `PAYOUT_CREATED` means a payout record was created, not that money has arrived — use `payout.status` (`PENDING|PROCESSING|SUCCESS|FAILED|REVERSED`) for the actual disbursement state. Ops only: `?attention=stale&staleDays=7` returns READY settlements older than the cutoff with no live payout.

#### `POST /payouts/payout` (admin)

| Field | Type | Required | Description |
| --- | --- | --- | --- |
| `settlementId` | uuid | No | Settlement this payout originates from |
| `amountPaisa` | int | Yes | Payout amount |
| `method` | bank/upi/wallet/cash | Yes | Disbursement method |
| `accountSnapshot` | object | Yes | Audit snapshot only; caller-supplied `razorpayFundAccountId` is rejected with 409 `PAYOUT_DESTINATION_UNVERIFIED` |
| `idempotencyKey` | string | Yes | Retry-safe create (≤128 chars) |

When `settlementId` is supplied, the server derives the payee from that settlement and rejects conflicting caller-supplied `payeeId`/`payeeType` with 409 `PAYOUT_PAYEE_MISMATCH`. Caller-supplied `razorpayFundAccountId` is rejected with 409 `PAYOUT_DESTINATION_UNVERIFIED`. This endpoint is ledger-only: it creates a `PENDING` payout record and cannot call Razorpay; payout routes have no PSP client dependency. Same `idempotencyKey` returns the existing payout. Do not treat ledger creation or `PAYOUT_CREATED` as evidence that money moved. Live transfers require a verified server-side beneficiary lifecycle and separate release review.

#### `POST /payouts/clawbacks` (admin)

| Field | Type | Required | Description |
| --- | --- | --- | --- |
| `payoutId` | uuid | Yes | Executed payout to claw back |
| `amountPaisa` | int | Yes | Deduction for next payout |
| `reason` | FRAUD_DELIVERY/COLLUSION/FAKE_ORDERS/OTHER | Yes | Fraud classification |
| `demandNoticeRef` | string | No (required > ₹10,000) | Legal demand-notice reference |

Creates PENDING clawback; the original payout record is never modified (audit integrity). 404 if payout missing. 409 `CLAWBACK_DEMAND_REQUIRED` when the amount exceeds ₹10,000 without a `demandNoticeRef`.

#### `POST /payouts/clawbacks/:id/apply` (admin)

Body `{ nextPayoutId }` — decrements the next payout amount, marks clawback APPLIED. 409 `CLAWBACK_NOT_PENDING` (already applied) or `CLAWBACK_EXCEEDS_PAYOUT` (next payout smaller than clawback).

#### `POST /payouts/financial-settlement` (admin)

| Field | Type | Required | Description |
| --- | --- | --- | --- |
| `reportDate` | string `YYYY-MM-DD` | Yes | PSP report date |
| `provider` | string | Yes | PSP identifier (e.g. `razorpay`) |
| `pspBatchId` | string | Yes | PSP batch reference (unique per provider) |
| `pspGrossPaisa` | int | Yes | PSP-reported gross |
| `pspFeesPaisa` | int | Yes | PSP-reported fees |
| `pspNetPaisa` | int | Yes | PSP-reported net |
| `rawReport` | object/array | Yes | Raw PSP row; array of `{ paymentId|id, amountPaisa|amount }` lines enables per-transaction matching |

Matches against CONFIRMED internal payments (provider + createdAt day). Result: `MATCHED` (≤ ₹10 tolerance), `MISMATCH_OVER` / `MISMATCH_UNDER` (> ₹10). Beyond tolerance with an array `rawReport`, the response includes `discrepancies`: `{ internalCount, pspCount, unmatchedInternal[], unmatchedPsp[] }` (per-transaction reconciliation detail, also persisted). Upsert on `provider_pspBatchId`.

#### `GET /payouts/mismatches` (admin/support)

Rows with status `MISMATCH_OVER` / `MISMATCH_UNDER` / `PENDING_REVIEW`, newest first. `?limit=` max 200.

#### `GET /ai/costs` (admin)

Per-feature AI spend snapshot from the live `onCall` hook: `{ costs: [{ feature, calls, costPaisa, tokens, latencyMs (avg), cached, degraded }] }`, sorted by cost desc. In-memory — resets on restart. Feeds IMPLEMENTATION_STAGES.md D2.

#### Errors

| Status | Code | Cause | Resolution |
| --- | --- | --- | --- |
| 400 | `BAD_REQUEST` | Bad body / missing `payeeId`+`payeeType` for ops list | Fix the request |
| 403 | `FORBIDDEN` | Role below admin/support (or buyer on earnings) | Use an ops session token |
| 404 | `NOT_FOUND` | Payout/clawback missing | Check ids |
| 409 | `CLAWBACK_NOT_PENDING` / `CLAWBACK_EXCEEDS_PAYOUT` / `CLAWBACK_DEMAND_REQUIRED` | Clawback state/amount/notice | Apply only PENDING clawbacks to a larger payout; add `demandNoticeRef` above ₹10,000 |

---

### 17.13 Supplier replenishment (ETERNAL_SPLIT supply)

| Field | Value |
| --- | --- |
| **Name** | List / raise replenishment requests, receive goods |
| **Purpose** | Hyperpure-shaped supply leg — receiving is the only writer of retail stock |
| **Method / URL** | `GET /supplier/replenishments` · `POST /supplier/replenishments` · `POST /supplier/receipts` |
| **Auth** | Bearer session, role `partner` or `admin` |

**GET /supplier/replenishments** — query `storeId` (UUID), `status`
(`OPEN|RECEIVED|CANCELLED`). Returns `{ replenishments: [...] }`, max 100 newest.

**POST /supplier/replenishments** — body `{ storeId, productId, quantity }`
(integer paisa-free count ≥ 1). No forecast engine: the caller supplies the
quantity.

**POST /supplier/receipts** — body `{ requestId, quantity, coldChain?, receiptId? }`.
A stable 8–128 character `receiptId` in the body or `Idempotency-Key` header is
required. Persist the key before sending and reuse the exact same value and
payload after timeout/retry. Partial receipts accumulate against the requested
quantity; an exact cumulative receipt closes the request as `RECEIVED`. Pending
claims reserve the remaining quantity until safely retried.

`GET /supplier/replenishments` rows include `receivedQuantity` (committed stock),
`pendingQuantity`, `remainingQuantity` (not yet committed or claimed), and
`pendingReceipts[]` containing the receipt IDs and quantities that can be retried.
The supplier UI displays partial progress, retries pending IDs, and only offers
new receipts for the unclaimed remainder.

A store with `cuisine` set is a restaurant (Mode F): it owns its own food and
has no `StockSlot` rows, so the receipt row is still written for cold-chain
audit but no stock is added.

#### Errors

| Status | Code | Cause | Resolution |
| --- | --- | --- | --- |
| 400 | `BAD_REQUEST` | `quantity` < 1 / not an integer, or missing ids | Fix the body |
| 401 | `UNAUTHORIZED` | Missing or invalid session | Obtain a token |
| 404 | `NOT_FOUND` | `requestId` unknown | Check the id |
| 409 | `REPLENISHMENT_NOT_OPEN` | Request is already `RECEIVED`/`CANCELLED` | Raise a new request |
| 409 | `RECEIPT_OVER_QUANTITY` | Receiving more than the request asked for | Receive split amounts |
| 409 | `RECEIPT_STOCK_FAILED` | Injected stock write returned false | Retry / inspect inventory |

---

### 17.14 Ads (ETERNAL_SPLIT retail media)

| Field | Value |
| --- | --- |
| **Name** | Ad campaigns, event ingest, ranking |
| **Purpose** | Zomato-shaped retail media — sponsored slots for store products |
| **Method / URL** | `GET/POST /ads/campaigns` · `PATCH /ads/campaigns/:id` · `POST /ads/events` · `GET /ads/rank` |
| **Auth** | Bearer session; `partner` (store entitlement required) or `admin` for campaign management; buyer only for event ingest; buyer/admin or entitled partner for ranking |

**Campaigns** carry `storeId`, `productId` and `bidPaisa` — integer paisa only
(ADR-005). `status` is `DRAFT | ACTIVE | PAUSED`; only ACTIVE campaigns rank.

**POST /ads/events** accepts `{ campaignId, type: "impression"|"click", userId? }`
and returns `202` with an event ID. The monolith asynchronously attempts a
best-effort Redis increment for the campaign counter and, when configured,
emits the event to Redpanda. There is no Flink consumer, deduplication, or
reconciliation job in the current repository. Duplicate requests can inflate
counts and Redis failures can lose them; these counters are approximate, not
audited billing evidence.

**GET /ads/rank** returns `score = bidPaisa × min(relevance, 1)`. Relevance is
the click share of the impressions in Redis, so a zero-engagement campaign
scores 0 even at the top bid. When Redis is unreachable the route returns a
bid-ordered list with all scores 0 — never a 500.

#### Errors

| Status | Code | Cause | Resolution |
| --- | --- | --- | --- |
| 400 | `BAD_REQUEST` | Non-integer/negative `bidPaisa`, bad `type`, missing ids, bad `status` | Fix the body |
| 401 | `UNAUTHORIZED` | Missing or invalid session | Obtain a token |
| 404 | `NOT_FOUND` | `campaignId` unknown on PATCH | Check the id |

---

### 17.15 Partner order controls (ETERNAL_SPLIT Mode F)

Order management follows the Zomato shape on the **Mode F** (restaurant) store: a
`Store` with `cuisine` set has no pick floor, so the partner accepts, prepares and
refuses orders directly. A `cuisine = null` store is **Mode Q** (Blinkit shape):
platform-owned stock, a picklist, and picker substitution instead of a refusal.

There is one state machine for both (CONTEXT.md §1). These routes add no status:

| Verb | Zomato equivalent | Faltu |
| --- | --- | --- |
| New order lands | `orders/relay` webhook | `status: PAYMENT_CONFIRMED` + notification |
| Kitchen accepts | `order/confirm` | `PATCH /orders/:id/status` → `STORE_ACCEPTED` |
| Kitchen refuses | `order/reject` | `POST /orders/:id/merchant-reject` |
| Food ready | `order/ready` | `PATCH /orders/:id/status` → `PACKED` |
| Prep time | KPT | optional `prepMinutes` on the accept call |
| Buyer wants a cancel | MAC | `mac: "PENDING"` + `POST /orders/:id/mac` |
| Rider collects / delivers | `order/pickedup` / `delivered` | `PICKED_UP` / `DELIVERED` |

**`POST /orders/:id/merchant-reject`** — body `{ code, reason?, productIds? }`
with `code` ∈ `IOOS | KITCHEN_CLOSED | TOO_BUSY | OTHER`. Only from
`PAYMENT_CONFIRMED` or `STORE_ACCEPTED`; later cancellations use
`POST /orders/:id/cancel`. `IOOS` requires `productIds` naming lines of the
order and only works on a menu store — those products become `listed: false` and
drop out of catalog lists/search. On a dark store `IOOS` is `400` (the picker
substitutes instead). Roles: `kitchen`, `partner`, `manager`, `admin`.

**`POST /orders/:id/mac`** — body `{ decision: "confirm" | "deny" }`. Answers a
buyer cancel that parked because the kitchen had already accepted. `confirm`
performs the real cancel (stock release + refund hook); `deny` closes the request
and leaves the order untouched. Same roles.

**Acceptance SLA** — a background sweep (15 s) cancels **menu-store** orders still at
`PAYMENT_CONFIRMED` after 90 s, the SLA documented in ORDER_STATE_MACHINE.md.
The cancellation is the standard `CANCELLED` transition, so stock release and the
refund hook behave exactly as they do for a user-initiated cancel.

**Mode Q auto-accept (Blinkit shape)** — a dark store (`Store.cuisine` null) has no
human accept step. `advanceToPaymentConfirmed` moves a paid dark-store order straight
to `STORE_ACCEPTED` (actor `system:auto-accept`), which also writes the picklist, so
a picker starts immediately. A menu store still stops at `PAYMENT_CONFIRMED` for the
kitchen. The sweep above skips dark stores — nothing is ever "unaccepted" there.

#### Errors

| Status | Code | Cause | Resolution |
| --- | --- | --- | --- |
| 400 | `IOOS_NOT_MENU_STORE` | `IOOS` reject on a dark store | Use picker substitution |
| 400 | `IOOS_PRODUCT_IDS_REQUIRED` | `IOOS` without `productIds` | Send the item ids |
| 400 | `REJECT_PRODUCT_NOT_ON_ORDER` | `productIds` are not lines of the order | Send line product ids |
| 403 | `FORBIDDEN` | Not a merchant role, or store mismatch | Check role/store |
| 404 | `NOT_FOUND` | No cancel request is parked | Only when a buyer cancel parked |
| 409 | `MERCHANT_REJECT_INVALID_STATUS` | Kitchen already started moving | Use `POST /orders/:id/cancel` |
| 409 | `CANCEL_AFTER_PACK` | Buyer cancel of a packed dark-store order | Use support, or cancel before `PACKED` |

---

## 18. SDK Support

| Client | Status |
| --- | --- |
| Official SDK | Not published |
| OpenAPI codegen | Use [openapi.yml](./openapi.yml) with your generator of choice |
| Internal packages | Domain modules are server-side only (`@faltu/modules/*`) |

Recommended interim approach: generate TypeScript types from OpenAPI, or share Zod schemas from module validators for monorepo clients.

---

## 19. Changelog

| Date | Change |
| --- | --- |
| 2026-11-19 | Same-status `PATCH /orders/:id/status` recovery replays committed substitution reserve/release legs as well as terminal stock effects; no additional `OrderEvent` is appended. |
| 2026-08-20 | `POST /payments/checkout` idempotent via optional `Idempotency-Key` header (alias `X-Idempotency-Key`): same key + same body → 200 with existing payment (key stored on Payment row, unique — race-safe); same key + different body → `409 IDEMPOTENCY_KEY_CONFLICT`; no key → legacy behavior |
| 2026-08-18 | Added `GET /healthz` (liveness) and `GET /readyz` (readiness) probes; `X-Correlation-ID` accepted as canonical trace header (alias of `X-Request-Id`); `POST /orders` idempotent via optional `Idempotency-Key` header (Redis 24h) |
| 2026-07-24 | Added `GET /openapi.json` and `GET /openapi.yaml`; payment confirm invalid body returns `400 VALIDATION_ERROR` |
| 2026-07-24 | Documentation realigned to Stage 1 modular monolith: unversioned paths `/orders`, `/payments`, `/inventory`, `/health`; error envelope `{ error: { code, message, details? } }`; removed non-implemented endpoint catalogue from this reference |
| Prior | Draft multi-service `/v1/*` catalogue existed in older revisions; not reflective of Stage 1 mounts |

---

## 20. Deprecation Policy

- The monolith currently enforces date-based `Accept-Version` negotiation; public paths remain unversioned.
- Current supported versions, response headers, deprecation dates and sunset behavior are documented in [API_VERSIONING.md](./API_VERSIONING.md).
- For an incompatible contract change, add a versioned behavior and migration path before removing the older supported behavior.

---

## 21. Version Compatibility

| Client expectation | Stage 1 reality |
| --- | --- |
| `/v1/...` paths | Not served — public paths remain unversioned; use the `Accept-Version` header for date-based contract negotiation |
| `{ "data": ... }` success envelope | Not used — bare resource objects |
| RFC 9457 Problem Details | Not used — `{ error: { code, message } }` |
| Prefixed ids (`ord_`, `pay_`) | Not used — UUID primary keys |
| Firebase Auth | Not used by the monolith; API authentication uses opaque bearer sessions resolved from Redis |

---

## 22. Security Considerations

| Topic | Guidance |
| --- | --- |
| Transport | Use TLS in all non-local environments |
| Secrets | Never commit production `OTP_HMAC_SECRET`; minimum 32 characters |
| Session token | Treat as a bearer secret; store securely and never log it. Access sessions expire after 24 hours by default. |
| CORS | Restricted to `API_URL` origin; methods `GET`, `POST`, `PATCH`, `DELETE` |
| Body size | 1mb JSON limit reduces oversized payload risk |
| Helmet | Enabled on the monolith |
| Ownership | Orders and payments enforce owner-or-admin on get/list/status/confirm |
| Inventory | Authenticated but not ownership-scoped in Stage 1 — treat as internal-trusted clients only |
| Logging | Request method, URL, status, duration, and request id are logged — avoid putting secrets in URLs |

---

## 23. Troubleshooting

| Symptom | Likely cause | What to do |
| --- | --- | --- |
| 401 on every protected call | Missing, invalid or expired session | Use OTP sign-in or the local-only session helper; verify Redis is available |
| 400 with `VALIDATION_ERROR` | Schema mismatch | Read `error.details[].path` and fix payload |
| 404 on status patch | Illegal transition or bad id | `GET` order; consult transition table |
| 503 on `/health` | Postgres or Redis down | Check `DATABASE_URL`, `REDIS_URL` |
| 429 | Hit global rate limit | Wait for window; raise `RATE_LIMIT_MAX` only in controlled envs |
| 400 Product not found in store | Unknown product or product belongs to another store | Use seed product+store pair |
| 409 Insufficient stock | Not enough AVAILABLE stock for line items | Check GET /inventory; re-seed |
| 409 Order cancelled but stock release failed | HARD slot missing/short | Inspect StockSlot; ops fix |
| 409 Payment already exists for order | Second checkout same orderId | GET existing payment |
| 400 amountPaisa must match | Checkout amount ≠ order total | Use order.totalPaisa |
| Confirm returns 400 | Invalid confirm body | Send `{ "gatewayTxId": "<non-empty string>" }` |

---

## 24. FAQ

**Q: Why is there no `/v1` prefix?**
A: Stage 1 mounts modules directly. Path versioning may be introduced later with gateway work; see [API_VERSIONING.md](./API_VERSIONING.md).

**Q: Why do some older docs mention Firebase Auth and RFC 9457?**
A: Those describe target or historical designs. This reference documents the running Stage 1 code only.

**Q: How do I create a user or product via API?**
A: There are no public catalog or user APIs in Stage 1. Seed via Prisma / database tooling for local development.

**Q: Is payment checkout talking to Razorpay?**
A: Checkout creates a local `Payment` row. PSP orchestration is out of band; the sim webhook route
`POST /payments/webhook` (shared secret or HMAC) or `POST /payments/:id/confirm` confirms payment.

**Q: Can I list all orders as admin?**
A: Admin may pass `buyerId`. There is no unscoped “list all orders” query without a buyer id.

---

## 24. Extended route groups (Phase 3.5–5, added 2026-08-02)

Stage 1 contract above covers the core commerce surface. The following groups
were shipped after the Stage 1 contract freeze — see
[IMPLEMENTATION_STATUS.md](./IMPLEMENTATION_STATUS.md) for the full route table
and per-route auth. OpenAPI coverage for these groups is pending; the contract
checker scans their sources (`check-api-contract.mjs` ROUTE_SOURCES).

**Removed 2026-09** (zero consumers, commit 08c75df — historical removals):
Kitchen `/kitchen`, Pharmacy `/pharmacy`, Subscriptions `/subscriptions`, Gourmet
`/gourmet`, Pickpath `/pickpath`, DR `/dr`, Experiments `/experiments`, and the
removed passkey/session/history routes. Supplier `/supplier` is **not removed**:
its replenishment and receipt routes are live; see the Supplier section and
[API_CONTRACT_MATRIX.md](./API_CONTRACT_MATRIX.md). Ads `/ads` is also live and
must not be confused with the removed `retail-media` prototype package.
`policy` was **inlined** into the monolith (`src/policy.ts` — `GET /policy/decide` still live).

| Group | Mount | Notable routes |
| --- | --- | --- |
| Assistant / AI | `/assistant/*`, `/ai/*`, `/spark/*` | `POST /assistant/plan` (contracted: `assistantPlan`) · `POST /ai/suggest` (`aiSuggest`) · `POST /ai/voice-intent` (`aiVoiceIntent`) · `POST /spark/ask` (`sparkAsk` — partner console assistant over real store facts) — source `apps/backend/monolith/src/ai-routes.ts` + `spark-routes.ts` (added 2026-10) |
| Images | `/images/*` | `GET /meta/:productId` |
| Cart | `/cart/*` | `POST /reorder-ai` (AI reorder, added alongside) |

SCIM 2.0 (`/scim/v2/*`) was removed with the prototype package 2026-09; MCP
(stdio JSON-RPC, non-HTTP) gateway package was removed 2026-08 — both remain
documented only in their module docs (now Deprecated).

## 25. References

| Document | Description |
| --- | --- |
| [openapi.yml](./openapi.yml) | Machine-readable OpenAPI 3.1 contract |
| [API_CONTRACT_MATRIX.md](./API_CONTRACT_MATRIX.md) | Route IDs, sources, operationIds |
| [standards/api-documentation.md](./standards/api-documentation.md) | Documentation excellence standard |
| [ORDER_STATE_MACHINE.md](./ORDER_STATE_MACHINE.md) | Domain order lifecycle |
| [PAYMENT_ARCHITECTURE.md](./PAYMENT_ARCHITECTURE.md) | Payment design context |
| [API_VERSIONING.md](./API_VERSIONING.md) | Planned versioning policy |
| [RATE_LIMITING.md](./RATE_LIMITING.md) | Target rate-limit design |
| [SECURITY.md](./SECURITY.md) | Broader security posture |
| [SETUP.md](./SETUP.md) | Local environment setup |
| [ARCHITECTURE.md](./ARCHITECTURE.md) | System architecture |
| Source | `apps/backend/monolith/src/server.ts` |
| Source | `packages/modules/{order,payment,inventory}/src/` |
| Source | `packages/utils/src/{auth,error,validate}.ts` |
| Source | `packages/db/prisma/schema.prisma` |


**Grocery floor mutation boundary:** `PATCH /orders/:id/picklist/item`, `POST /orders/:id/substitute`, and `GET /orders/:id/substitute-candidates` are picker-owned operations. The authenticated picker must match the order's persisted `pickerId`; partner/manager consoles can read pick progress but cannot mutate it. Packers can complete the permitted packing transition only after a picker claim exists. See [AUTHORIZATION.md](./AUTHORIZATION.md).


**Restaurant vs grocery partner transitions:** Restaurant/menu-store partners continue to own the restaurant accept → prep → ready workflow. Grocery/dark-store partner and manager consoles remain read-only for picking, substitutions, picked quantities and packing; these actions require the assigned picker. The menu-store exception is resolved server-side from the persisted Store type.
