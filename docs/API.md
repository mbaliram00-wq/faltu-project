# API Reference

> All client requests go through the API Gateway (`:3000`). Every endpoint is prefixed with `/v1/`. Every request
> carries `X-Correlation-ID` for distributed tracing. Version negotiation via `Accept-Version` header — see
> [API_VERSIONING.md](API_VERSIONING.md).
>
> **Contract-first design:** The OpenAPI 3.1 spec is the source of truth. Write the spec before implementing handlers.
> See [OpenAPI 3.1 Specification](#openapi-31-specification).

**Last Updated:** 2026-07-21

**Cross-reference:** [API_VERSIONING.md](API_VERSIONING.md) · [API_CONTRACT_MATRIX.md](API_CONTRACT_MATRIX.md) ·
[README.md](../README.md#11-api-reference) · `/openapi.json` · `/llms.txt`

## Contents

1. [Conventions](#conventions)
2. [Authentication & Headers](#authentication--headers)
3. [Environments](#environments)
4. [Service Registry](#service-registry)
5. [Response Format](#response-format)
6. [Error Codes](#error-codes)
7. [Query Conventions](#query-conventions)
8. [Idempotency Contract](#idempotency-contract)
9. [Conditional Requests](#conditional-requests)
10. [Caching](#caching)
11. [Async Operations](#async-operations)
12. [Webhooks](#webhooks)
13. [Bulk Operations](#bulk-operations)
14. [Consistency Guarantees](#consistency-guarantees)
15. [OpenAPI 3.1 Specification](#openapi-31-specification)
16. [AI Agent Discovery](#ai-agent-discovery)
17. [Module Reference](#module-reference)

---

## Conventions

### Symbols

| Symbol | Meaning                                                           |
| ------ | ----------------------------------------------------------------- |
| 🔑     | Idempotent endpoint (safe to retry with same `Idempotency-Key`)   |
| ⚠️     | Enforced invariant (see referenced doc)                           |
| 🔒     | Transactional with row-level locking                              |
| ⏳     | Async operation — returns 202 Accepted with `Location` header     |
| 🔄     | Serves stale data — eventual consistency (see [Consistency](#consistency-guarantees)) |

### Identifier Format

| Entity       | Prefix   | Example             |
| ------------ | -------- | ------------------- |
| Order        | `ord_`   | `ord_a1b2c3d4`      |
| Payment      | `pay_`   | `pay_txn_789`       |
| Store        | `store_` | `store_s29`         |
| Product/SKU  | `prod_`  | `prod_amul_butter`  |
| User         | `user_`  | `user_abc`          |
| Rider        | `rider_` | `rider_789`         |
| Picker       | `pcker_` | `pcker_456`         |
| Cart         | `cart_`  | `cart_xyz`          |
| Ticket       | `tkt_`   | `tkt_00123`         |
| Fraud Flag   | `flag_`  | `flag_abc123`       |

Prefixed IDs are immutable. Never reuse a prefix across entity types. Prefixed IDs are URL-safe, case-sensitive strings.
Internal numeric IDs exist only in database joins — never expose them in API responses.

### Date & Time

- All timestamps are **RFC 3339** (`2026-07-19T14:30:00Z`) — always UTC with `Z` suffix
- Date-only values (e.g. birth dates) are **ISO 8601** (`2026-07-19`)
- Durations are integers in **milliseconds** unless otherwise specified

### Monetary Values

- All monetary values are integers in **paisa** (₹1 = 100 paisa). This applies to `price`, `totalAmount`, `deliveryFee`,
  `refundAmount`, and all other financial fields.
- Display conversion (paisa → rupees) happens at the UI layer only.
- Currency is always INR unless otherwise specified.

### Nullability

- `null` and absent field have the same meaning: unknown or not applicable
- Empty arrays are `[]`, never `null`
- Numeric fields are `0`, never `null` (use absence for unknown)

---

## Authentication & Headers

### Required Headers

| Header              | Value          | Description                                                 |
| ------------------- | -------------- | ----------------------------------------------------------- |
| `Authorization`     | `Bearer <JWT>` | Firebase Auth JWT for all user-facing endpoints             |
| `X-Correlation-ID`  | UUID v4        | Distributed tracing — propagated to all downstream services |
| `Accept-Version`    | `2026-07-01`   | API version — see [API_VERSIONING.md](API_VERSIONING.md)    |
| `Idempotency-Key`   | UUID v4        | **Required** on all POST/PATCH. See [Idempotency](#idempotency-contract). |

### Standard Response Headers

The API Gateway emits the following standard HTTP headers on every response:

| Header                          | Description                                                           |
| ------------------------------- | --------------------------------------------------------------------- |
| `X-Request-Id`                  | Unique request identifier — include in support tickets                |
| `Deprecation` (RFC 9745)        | Date when the requested API version was deprecated                    |
| `Sunset` (RFC 8594)             | Date when the requested API version will return 410 Gone              |
| `Retry-After`                   | Seconds to wait before retry (sent on 429 and 503)                    |
| `X-RateLimit-Limit`             | Maximum requests allowed in the current window                        |
| `X-RateLimit-Remaining`         | Requests remaining in the current window                              |
| `X-RateLimit-Reset`             | Unix timestamp when the rate limit window resets                      |
| `WerOne-Version`                | The API version served for this request                               |
| `WerOne-Latest-Version`         | Latest available API version                                          |
| `Cache-Control`                 | Caching directive for GET responses (see [Caching](#caching))         |
| `ETag`                          | Entity tag for conditional requests (see [Conditional Requests](#conditional-requests)) |

### Auth Errors

Authentication failures return granular `type` URIs in the RFC 9457 error body:

| Scenario                        | Status | `type`                                      | `title`                     |
| ------------------------------- | ------ | ------------------------------------------- | --------------------------- |
| Missing `Authorization` header  | 401    | `/errors/AUTH_MISSING_TOKEN`                | No authentication token     |
| Expired JWT                     | 401    | `/errors/AUTH_TOKEN_EXPIRED`                | Token has expired           |
| Invalid JWT signature           | 401    | `/errors/AUTH_TOKEN_INVALID`                | Token validation failed     |
| Revoked token                   | 401    | `/errors/AUTH_TOKEN_REVOKED`                | Token has been revoked      |
| Insufficient role               | 403    | `/errors/AUTH_INSUFFICIENT_ROLE`            | Role lacks required permissions |
| Invalid service account key     | 401    | `/errors/AUTH_SERVICE_ACCOUNT_INVALID`      | Service-to-service auth failed |
| Idempotency key replay mismatch | 422    | `/errors/IDEMPOTENCY_KEY_MISMATCH`          | Key reused with different body |

**Clients should treat all 401 errors identically: refresh the token and retry.** The `type` URI is for observability.

### Auth Types

| Auth               | Used By                             | Mechanism                                     |
| ------------------ | ----------------------------------- | --------------------------------------------- |
| JWT                | All user-facing endpoints           | Firebase Auth token, validated by API Gateway |
| Service-to-service | Notification, State Machine, Payout | Pre-shared service account keys               |
| Razorpay signature | Payment webhook                     | HMAC-SHA256 of request body                   |

---

## Environments

| Environment | Base URL                      | Data Persistence      | Rate Limits |
| ----------- | ----------------------------- | --------------------- | ----------- |
| **Sandbox** | `https://sandbox.werone.app`  | Reset weekly, no SMS  | 5x standard |
| **Production** | `https://api.werone.app`  | Permanent, real PSPs  | Standard    |

All examples in this document use the production base URL. Use sandbox for integration testing — it returns realistic
mock data with no charges to real payment instruments.

---

## Service Registry

**Stage 1 (current):** All modules are mounted under the monolith at `:3000`. Individual service ports below are the
**Stage 2+ extraction target** — each module becomes its own service when extraction triggers are hit (see ADR-043).

| Module             | Port (Stage 2+) | Gateway Prefix              | Auth               | Stage 1 Module Package                     |
| ------------------ | --------------- | --------------------------- | ------------------ | ------------------------------------------ |
| API Gateway        | 3000            | `/health`, `/auth`          | None               | `apps/backend/monolith`                    |
| Catalog            | 3001            | `/v1/catalog`               | JWT                | `packages/modules/catalog`                 |
| Order              | 3002            | `/v1/orders`                | JWT                | `packages/modules/order`                   |
| Logistics          | 3003            | `/v1/logistics`             | JWT                | (in monolith routes)                       |
| Payment            | 3004            | `/v1/payments`              | JWT                | `packages/modules/payment`                 |
| Notification       | 3005            | `/v1/notifications`         | Service-to-service | `packages/modules/notification`            |
| Analytics          | 3006            | `/v1/analytics`             | JWT                | (in monolith routes)                       |
| Dispatch           | 3007            | `/v1/dispatch`              | JWT (Admin)        | `packages/modules/dispatch`                |
| Payout             | 3008            | `/v1/payouts`               | JWT                | (in monolith routes)                       |
| Support            | 3009            | `/v1/support`, `/v1/system` | JWT (Admin)        | (in monolith routes)                       |
| Search             | 3010            | `/v1/search`                | JWT                | (in monolith routes)                       |
| Picker             | 3011            | `/v1/picker`                | JWT                | `packages/modules/picker`                  |
| Inventory          | 3012            | `/v1/inventory`             | JWT                | `packages/modules/inventory`               |
| Location Ingestion | 3013            | `/v1/logistics/location`    | JWT                | (in monolith routes)                       |
| User               | 3014            | `/v1/users`                 | JWT                | `packages/modules/user`                    |
| Dynamic Pricing    | 3015            | `/v1/pricing`               | JWT                | (in monolith routes)                       |
| Ratings            | 3016            | `/v1/ratings`               | JWT                | (in monolith routes)                       |
| Delivery Matching  | 3017            | `/v1/delivery-matching`     | JWT                | (in monolith routes)                       |
| Serviceability     | 3018            | `/v1/serviceability`        | JWT                | (in monolith routes)                       |
| Cart               | 3019            | `/v1/cart`                  | JWT                | (in monolith routes)                       |
| Recommendations    | 3020            | `/v1/recommendations`       | JWT                | (in monolith routes)                       |
| B2B Supply Chain   | 3021            | `/v1/b2b`                   | JWT                | (in monolith routes)                       |
| Quick Commerce     | 3022            | `/v1/quick-commerce`        | JWT                | (in monolith routes)                       |
| Fraud Detection    | 3023            | `/v1/fraud`                 | JWT (Admin)        | (in monolith routes)                       |
| State Machine      | 3024            | `/v1/state-machine`         | Service-to-service | (in monolith routes)                       |
| Content Moderation | 3025            | `/v1/moderation`            | JWT (Admin)        | (in monolith routes)                       |
| Experiment         | 3030            | `/v1/experiments`           | JWT                | (in monolith routes)                       |

---

## Response Format

All responses follow a consistent envelope. The format differs between success and error responses.

### Success Response

```json
{ "data": { ... } }
```

For list endpoints, `data` is an array and `meta` carries pagination cursors:

```json
{
  "data": [ ... ],
  "meta": {
    "cursors": { "next": "eyJpZCI6IDUwfQ==", "prev": null },
    "hasMore": true
  }
}
```

### Error Response (RFC 9457 `application/problem+json`)

All errors use the [RFC 9457](https://www.rfc-editor.org/rfc/rfc9457) Problem Details format served as
`Content-Type: application/problem+json`:

```json
{
  "type": "https://docs.werone.app/errors/INSUFFICIENT_STOCK",
  "title": "Insufficient stock for the requested quantity",
  "status": 422,
  "detail": "Product 'Amul Butter' (prod_123) has 3 units available, requested 5.",
  "instance": "/v1/orders",
  "code": "INSUFFICIENT_STOCK",
  "fields": { "productId": "prod_123", "available": 3, "requested": 5 }
}
```

| Field      | Type   | Description                                                  |
| ---------- | ------ | ------------------------------------------------------------ |
| `type`     | URI    | Error type identifier — points to documentation              |
| `title`    | string | Short, human-readable summary                                |
| `status`   | int    | HTTP status code                                             |
| `detail`   | string | Human-readable explanation specific to this occurrence       |
| `instance` | URI    | URI identifying the specific occurrence of the problem       |
| `code`     | string | Stable application error code (see [Application Error Codes](#application-error-codes)) |
| `fields`   | object | Optional — field-level validation errors. Key is the field path, value is an array of error messages. |

**Error code categories:**

| Category     | HTTP Range | Example Codes                                         |
| ------------ | ---------- | ----------------------------------------------------- |
| Client Input | 400–422    | `INSUFFICIENT_STOCK`, `HYPERLOCAL_CONSTRAINT_VIOLATION` |
| Auth         | 401–403    | `AUTH_TOKEN_EXPIRED`, `AUTH_INSUFFICIENT_ROLE`        |
| Conflict     | 409        | `INVALID_STATE_TRANSITION`, `ORDER_ALREADY_EXISTS`    |
| Rate Limit   | 429        | `RATE_LIMIT_EXCEEDED`                                 |
| Server       | 500–503    | `MAINTENANCE_MODE`                                    |

Never return 200 OK with an error body. This breaks every off-the-shelf retry library and AI agent retry loop.

---

## Error Codes

### HTTP Status Codes

| Status | Meaning               | When                                               |
| ------ | --------------------- | -------------------------------------------------- |
| 200    | Success               | Request completed successfully                     |
| 201    | Created               | Resource created (POST)                            |
| 202    | Accepted              | Request accepted, processing async (see [Async Operations](#async-operations)) |
| 204    | No Content            | Success, no body (DELETE, idempotent replay)       |
| 400    | Bad Request           | Invalid input, invariant violation                 |
| 401    | Unauthorized          | Missing or invalid JWT                             |
| 403    | Forbidden             | Valid JWT but insufficient role                    |
| 404    | Not Found             | Resource not found                                 |
| 409    | Conflict              | State machine rejection, concurrent modification   |
| 410    | Gone                  | API version sunset — update client                 |
| 412    | Precondition Failed   | ETag/If-Match mismatch (see [Conditional Requests](#conditional-requests)) |
| 422    | Unprocessable Entity  | Business logic violation (insufficient stock, etc.) |
| 429    | Too Many Requests     | Rate limit exceeded                                |
| 500    | Internal Server Error | Unhandled server error                             |
| 503    | Service Unavailable   | Maintenance mode, upstream dependency down         |

### Application Error Codes

**Client Input (400–422)**

| Code                              | Status | Description                                | Source             |
| --------------------------------- | ------ | ------------------------------------------ | ------------------ |
| `HYPERLOCAL_CONSTRAINT_VIOLATION` | 422    | Request missing required `storeId`         | Catalog            |
| `PICK_FAILED`                     | 422    | Insufficient stock for inventory pick      | Catalog, Inventory |
| `INSUFFICIENT_STOCK`              | 422    | Item unavailable (partial order)           | Order              |
| `WEIGHT_MISMATCH`                 | 422    | Packing QC weight out of tolerance         | Picker             |
| `ALLERGEN_NOT_ACKNOWLEDGED`       | 422    | Cannot mark ready without allergen check   | Kitchen            |
| `REFUND_EXCEEDS_LIMIT`            | 422    | Refund amount requires supervisor approval | Support, Payment   |
| `RIDER_OFFLINE`                   | 422    | Rider is offline                           | Dispatch           |
| `OUT_OF_BOUNDS`                   | 422    | Delivery location outside service area     | Serviceability     |
| `VALIDATION_ERROR`                | 422    | Request body failed schema validation      | API Gateway        |
| `FIELD_REQUIRED`                  | 422    | Required field is missing                  | API Gateway        |
| `INVALID_ENUM`                    | 422    | Field value not in allowed set             | API Gateway        |
| `IDEMPOTENCY_KEY_MISMATCH`        | 422    | Key reused with different request body     | API Gateway        |
| `IDEMPOTENCY_KEY_EXPIRED`         | 422    | Key outside retention window, resubmit     | API Gateway        |

**Conflict (409)**

| Code                        | Status | Description                                | Source             |
| --------------------------- | ------ | ------------------------------------------ | ------------------ |
| `INVALID_STATE_TRANSITION`  | 409    | Order state machine rejected transition    | Order              |
| `ORDER_ALREADY_EXISTS`      | 409    | Duplicate order (idempotency collision)    | Order              |
| `RIDER_BUSY`                | 409    | Rider on another delivery                  | Dispatch           |
| `ZONE_LOCKED`               | 409    | Zone occupied by another picker            | Picker             |
| `CONCURRENT_MODIFICATION`   | 409    | Resource changed since last read           | Multiple           |

**Webhook (400–422)**

| Code                        | Status | Description                                | Source             |
| --------------------------- | ------ | ------------------------------------------ | ------------------ |
| `WEBHOOK_SIGNATURE_MISSING` | 401    | `X-WerOne-Signature` header not present    | API Gateway        |
| `WEBHOOK_SIGNATURE_INVALID` | 401    | HMAC-SHA256 signature does not match       | API Gateway        |
| `WEBHOOK_TIMESTAMP_EXPIRED` | 401    | `t` value more than 5 minutes in the past  | API Gateway        |

**Rate Limiting (429)**

| Code                  | Status | Description                                | Source             |
| --------------------- | ------ | ------------------------------------------ | ------------------ |
| `RATE_LIMIT_EXCEEDED` | 429    | Per-user/partner/admin limit hit           | API Gateway        |

**Server Errors (500–503)**

| Code                   | Status | Description                                | Source             |
| ---------------------- | ------ | ------------------------------------------ | ------------------ |
| `API_VERSION_SUNSET`   | 410    | Client must upgrade                        | API Gateway        |
| `MAINTENANCE_MODE`     | 503    | Platform in maintenance                    | API Gateway        |
| `UPSTREAM_DOWN`        | 503    | A downstream service is unreachable        | API Gateway        |
| `INTERNAL_ERROR`       | 500    | Unhandled exception — retry with backoff   | Any service        |

All errors are returned as `application/problem+json` per [RFC 9457](#error-response-rfc-9457-applicationproblemjson).
Use the `type` URI for programmatic handling — never parse error message strings.

---

## OpenAPI 3.1 Specification

The OpenAPI 3.1 spec is the **source of truth** for all API contracts. Write the spec before implementing handlers.

### Access Points

| Path               | Description                                           |
| ------------------ | ----------------------------------------------------- |
| `/openapi.json`    | Full OpenAPI 3.1 spec (JSON) — no auth required       |
| `/openapi.yaml`    | Full OpenAPI 3.1 spec (YAML) — no auth required       |
| `/llms.txt`        | Natural-language API summary for AI agent consumption |

### Contract-First Workflow

1. **Write the spec** in `openapi.yaml` (reviewed in PRs like source code)
2. **Generate types** with `openapi-typescript` (TypeScript) or `oapi-codegen` (Go)
3. **Generate server stubs** from the spec (not the other way around)
4. **Validate at runtime** — request/response bodies are validated against the spec schema
5. **Generate docs** from the spec via Mintlify, Fern, or ReadMe
6. **Generate SDKs** from the spec via Fern, Speakeasy, or OpenAPI Generator

### Deriving MCP Tools from OpenAPI

MCP (Model Context Protocol) tool definitions are **derived from the OpenAPI spec**, not hand-authored. The MCP server
library reads OpenAPI 3.1 and emits tool definitions automatically. This guarantees the AI-consumer surface stays in
sync with the REST surface.

---

## AI Agent Discovery

WerOne endpoints are designed for both human developers and AI agent consumers.

### `llms.txt`

A `llms.txt` file is served at the root domain. It provides a one-page natural-language summary of the API, reducing
token consumption by ~90% compared to crawling the documentation site.

### Agent-Friendly Design Rules

| Rule | Requirement |
| ---- | ----------- |
| **Idempotency** | Every POST/PATCH accepts `Idempotency-Key` header. Agents retry aggressively. |
| **Stable schemas** | OpenAPI `operationId`, `summary`, and `description` are user-facing copy — agents read these literally. |
| **Machine-readable errors** | All errors use RFC 9457 `application/problem+json` with `type` URIs for programmatic handling. |
| **Self-describing** | `/openapi.json` and `/llms.txt` are discoverable at stable URLs with no auth. |
| **Explicit retry signal** | `429` and `5xx` are retryable. `4xx` (except 408, 429) are not. Never return 200 with an error body. |

---

## Query Conventions

### Cursor Pagination

All list endpoints use **cursor-based pagination** by default. The response includes opaque cursors in `meta.cursors`.

| Parameter | Type    | Description                                                |
| --------- | ------- | ---------------------------------------------------------- |
| `cursor`  | string  | Opaque cursor from previous response's `meta.cursors.next` |
| `limit`   | integer | Max results per page (default: 50, max: 200)               |

Offset pagination (`?page=&limit=`) is permitted for admin/internal views with result sets under 10,000 records. All
public-facing collection endpoints must use cursor pagination.

**Rationale:** Offset pagination (`OFFSET 100,000`) forces the database to scan and discard rows — performance
collapses at scale. Cursor pagination keys off a stable identifier (UUID, timestamp) and executes in constant time
regardless of position.

### Sorting

Use `?sort=<field>:<direction>` where `<field>` is a sortable field name and `<direction>` is `asc` or `desc`.

```http
GET /v1/orders?sort=createdAt:desc
GET /v1/catalog/products?sort=price:asc
```

Multiple sort fields are chained with commas:

```http
GET /v1/orders?sort=status:asc,createdAt:desc
```

Sortable fields are documented per-endpoint in the OpenAPI spec. Default sort is `createdAt:desc` unless specified
otherwise. Passing an unsortable field returns `422 VALIDATION_ERROR`.

### Field Selection (Sparse Fieldsets)

Use `?fields=<field1>,<field2>` to request only a subset of fields. This reduces payload size and response time.

```http
GET /v1/orders/ord_456?fields=id,status,totalAmount
```

Nested fields use dot notation:

```http
GET /v1/orders/ord_456?fields=id,status,items.productId,items.quantity
```

If `fields` is omitted, all fields are returned. Unknown field names are silently ignored.

### Filtering

Use `?filter[<field>]=<value>` for equality filters:

```http
GET /v1/orders?filter[status]=PENDING_PAYMENT
GET /v1/orders?filter[status]=PENDING_PAYMENT&filter[storeId]=store_abc
```

| Operator | Syntax                                  | Example                                               |
| -------- | --------------------------------------- | ----------------------------------------------------- |
| eq       | `filter[<field>]=<value>`               | `filter[status]=DELIVERED`                            |
| neq      | `filter[<field>][neq]=<value>`          | `filter[status][neq]=CANCELLED`                       |
| gt       | `filter[<field>][gt]=<value>`           | `filter[totalAmount][gt]=5000`                        |
| gte      | `filter[<field>][gte]=<value>`          | `filter[createdAt][gte]=2026-07-01T00:00:00Z`         |
| lt       | `filter[<field>][lt]=<value>`           | `filter[totalAmount][lt]=100`                         |
| lte      | `filter[<field>][lte]=<value>`          | `filter[createdAt][lte]=2026-07-19T00:00:00Z`         |
| in       | `filter[<field>][in]=<v1>,<v2>`         | `filter[status][in]=PENDING_PAYMENT,PAYMENT_CONFIRMED` |

Supported operators are documented per-endpoint in the OpenAPI spec. Passing an unsupported operator returns
`422 VALIDATION_ERROR`.

### Embedding Related Resources

Use `?embed=<relation1>,<relation2>` to include related resources inline, avoiding N+1 requests:

```http
GET /v1/orders/ord_456?embed=items,payment
```

Embeddable relations are documented per-endpoint. Embedding deeply nested relations (e.g. `items.product`) follows the
same dot notation. The server may limit embed depth to 2 levels.

---

## Idempotency Contract

All POST and PATCH endpoints **require** the `Idempotency-Key` header. The API Gateway enforces idempotency semantics
at the edge — the downstream service never sees duplicate writes.

### Contract

- **Key format:** Client-generated UUID v4. Max 255 characters.
- **Scope:** Unique per `{key} + {path}` pair. Same key with different paths produces different results.
- **Window:** 24 hours from first request. Keys older than 24h are evicted and the next request with that key creates a
  new resource.
- **Caching:** The first response (including 5xx) is cached. Subsequent requests with the same key within the window
  return the cached response. Clients MAY retry on network errors without consequence.
- **Body mismatch:** If the same key arrives with a different request body within the window, the Gateway returns
  `422 IDEMPOTENCY_KEY_MISMATCH`.
- **Side effects:** Idempotent endpoints execute side effects exactly once. Side effects (webhook calls, state machine
  transitions, cache invalidations) are gated on first-request-only.
- **204 replay:** Successful DELETE responses are cached as 204 No Content — repeated deletes are safe.

### Key Derivation Table

| Operation               | Key                                       | Service  | Mechanism          |
| ----------------------- | ----------------------------------------- | -------- | ------------------ |
| Order creation          | `userId + vendorId + totalAmount`         | Order    | Application dedup  |
| Order status transition | `order-transition:{id}:{nextStatus}`      | Order    | Redis + idempotent |
| Checkout session        | `checkout:{orderId}`                      | Payment  | Redis              |
| Webhook processing      | `providerId:eventId`                      | Payment  | DB constraint      |
| Force-assign rider      | `assign:{orderId}:{riderId}`              | Dispatch | Redis              |
| Payout processing       | `payout:{orderId}`                        | Payout   | Redis              |
| Weekly sync             | `sync:YYYY-WW`                            | Payout   | Deterministic key  |
| Vendor settlement       | `settle-vendor:{vendorId}:{batchKey}`     | Payout   | DB transaction     |
| Rider settlement        | `settle-rider:{riderId}:{batchKey}`       | Payout   | DB transaction     |

### Client Contract

1. Generate a UUID v4 for every mutating request. Do not reuse keys across different logical operations.
2. On timeout or network error, retry with the same `Idempotency-Key`. The server guarantees at-most-once semantics.
3. Do not send the same key with different bodies — this is always a client bug.
4. For long-running workflows (e.g. payout settlement), use a deterministic composite key (e.g. `settle-{entity}-{id}`)
   to make key management predictable.

---

## Conditional Requests

Conditional requests let clients avoid unnecessary work by checking whether a resource has changed. The API uses standard
HTTP conditional headers.

### ETags

Every entity response includes an `ETag` header — an opaque hash of the resource state.

```http
HTTP/1.1 200 OK
ETag: "a38b9c2f1d"
```

### If-None-Match (Read Optimization)

Clients cache the ETag from a previous response and send it on subsequent GET requests:

```http
GET /v1/orders/ord_456
If-None-Match: "a38b9c2f1d"
```

If the resource has not changed, the server returns `304 Not Modified` with no body. The client uses its cached
representation.

### If-Match (Concurrent Modification Prevention)

Mutating endpoints (PATCH, DELETE) accept `If-Match` to prevent lost updates:

```http
PATCH /v1/orders/ord_456/status
If-Match: "a38b9c2f1d"
Content-Type: application/json

{ "nextStatus": "PAYMENT_CONFIRMED" }
```

If the ETag does not match the current resource state, the server returns `412 Precondition Failed` with a
`CONCURRENT_MODIFICATION` error. The client must re-fetch the resource and retry.

### Supported Endpoints

| Endpoint                       | ETag  | If-None-Match | If-Match |
| ------------------------------ | ----- | ------------- | -------- |
| `GET /v1/orders/:id`           | Yes   | Yes           | —        |
| `PATCH /v1/orders/:id/status`  | Yes   | —             | Yes      |
| `GET /v1/cart/:userId`         | Yes   | Yes           | —        |
| `PATCH /v1/cart/items/:itemId` | Yes   | —             | Yes      |
| `GET /v1/inventory/stock`      | Yes   | Yes           | —        |
| `PATCH /v1/inventory/adjust`   | Yes   | —             | Yes      |

---

## Caching

### GET Responses

Collection endpoints and entity endpoints include `Cache-Control` headers:

| Directive                        | When Used                     | Duration  |
| -------------------------------- | ----------------------------- | --------- |
| `private, max-age=30`            | User-specific data (cart)     | 30s       |
| `public, max-age=60`             | Catalog products, stores      | 60s       |
| `public, max-age=300`            | Store list, static config     | 5min      |
| `no-store`                       | Order status, user profile    | Never     |
| `public, max-age=0, must-revalidate` | Dynamic pricing estimates | Revalidate |

Clients with a cached response SHOULD use `If-None-Match` with the stored `ETag` to revalidate without downloading the
full body.

### What NOT to Cache

- Auth tokens and `Authorization` headers — never cached
- Error responses (4xx, 5xx)
- `POST`, `PATCH`, `DELETE` requests — use `Idempotency-Key` instead of caching

---

## Request Timeouts

Every API call has a maximum server-side processing time. Clients should set client-side timeouts slightly above these
values to avoid premature failure.

| Endpoint Category          | Server Timeout | Notes                                              |
| -------------------------- | -------------- | -------------------------------------------------- |
| Cacheable GETs (catalog)   | 2s             | CDN caches most requests                           |
| Real-time GETs (order)     | 5s             | Must hit primary database                          |
| Mutations (POST/PATCH)     | 10s            | Includes idempotency dedup and side effects        |
| Payments (checkout/refund) | 30s            | PSP call can take 5-20s under load                 |
| Async operations (202)     | 30s initial    | Poll `/v1/operations/{id}` for completion          |
| Webhook delivery           | 10s            | Per-attempt timeout (7 retries over ~31h total)    |

If the server timeout is exceeded, the client receives `504 Gateway Timeout`. Mutating requests with an
`Idempotency-Key` can be safely retried — the key guarantees at-most-once execution.

---

## Async Operations

Long-running operations that cannot complete within the HTTP request lifetime return `202 Accepted` with a `Location`
header pointing to a status endpoint.

### Pattern

```http
POST /v1/payouts/process-delivered/ord_456
Idempotency-Key: 550e8400-e29b-41d4-a716-446655440000

HTTP/1.1 202 Accepted
Location: /v1/operations/opr_abc123
Content-Type: application/json

{ "data": { "operationId": "opr_abc123", "status": "processing" } }
```

### Status Endpoint

```http
GET /v1/operations/opr_abc123

HTTP/1.1 200 OK
Content-Type: application/json

{
  "data": {
    "id": "opr_abc123",
    "status": "completed",
    "type": "payout:process",
    "createdAt": "2026-07-19T14:30:00Z",
    "completedAt": "2026-07-19T14:30:08Z",
    "result": { ... }
  }
}
```

`status` values: `processing`, `completed`, `failed`.

### Async Endpoints

| Endpoint                               | Operation              | Typical Duration |
| -------------------------------------- | ---------------------- | ---------------- |
| `POST /v1/payouts/process-delivered/:orderId` | Payout processing | 5–30s           |
| `POST /v1/payments/refund`             | Refund processing      | 5–60s            |
| `POST /v1/catalog/master/:id/sync`     | Product sync to stores | 2–60s            |
| `POST /v1/fraud/flags/:id/resolve`     | Fraud resolution       | 1–10s            |
| `POST /v1/serviceability/reload`       | Index rebuild          | 30s–5min         |

---

## Webhooks

Webhooks notify external systems of events in real time. All webhooks follow a consistent delivery contract.

### Delivery Contract

| Property              | Specification                                                  |
| --------------------- | -------------------------------------------------------------- |
| **Method**            | `POST`                                                         |
| **Content-Type**      | `application/json`                                             |
| **Timeout**           | 10 seconds                                                     |
| **Idempotency**       | Delivered with `Idempotency-Key` header — receivers MUST dedup |
| **Ordering**          | Best-effort per event type. Use `eventCreatedAt` to order.     |
| **Payload**           | See event payloads below                                       |

### Retry Schedule

If the receiver returns a non-2xx response (or the request times out), delivery is retried on this schedule:

| Attempt | Delay After Previous |
| ------- | -------------------- |
| 1       | Immediate            |
| 2       | 1 minute             |
| 3       | 5 minutes            |
| 4       | 30 minutes           |
| 5       | 2 hours              |
| 6       | 6 hours              |
| 7       | 24 hours             |

After 7 failed attempts, the webhook is marked `dead` and a support ticket is created. Retries resume when the endpoint
is updated.

### Signature Verification

Every webhook request carries a `X-WerOne-Signature` header:

```
X-WerOne-Signature: t=1721385000,v1=5257a869e7ecebeda32affa62cdca3fa51cad7e77a0e56ff536d0ce8e108d8bd
```

The signature is HMAC-SHA256 of the request body (raw JSON, no pretty-print) using the shared webhook secret.

**Verification steps:**

1. Extract `t` (timestamp) and `v1` (signature) from the header
2. Compute HMAC-SHA256 of the body using your shared secret
3. Compare the computed value with `v1`
4. Reject if `t` is more than 5 minutes in the past (replay protection)

### Webhook Events

| Event                  | Description                         | Trigger                     |
| ---------------------- | ----------------------------------- | --------------------------- |
| `order.created`        | Order placed                        | Buyer checkout              |
| `order.status_changed` | Order state transition              | Any status change           |
| `payment.captured`     | Payment confirmed by PSP            | Razorpay webhook            |
| `rider.assigned`       | Rider matched to order              | Dispatch decision           |
| `delivery.completed`   | Order delivered to buyer            | Rider marks delivered       |

---

## Bulk Operations

For batch operations against the same endpoint, use the `/batch` sub-resource.

### Pattern

```http
POST /v1/inventory/batch/pick
Idempotency-Key: 660e8400-e29b-41d4-a716-446655440001
Content-Type: application/json

{
  "operations": [
    { "storeId": "store_abc", "skuId": "sku_123", "quantity": 2, "orderId": "ord_456" },
    { "storeId": "store_abc", "skuId": "sku_456", "quantity": 1, "orderId": "ord_456" }
  ]
}
```

**Response:**

```json
{
  "data": {
    "results": [
      { "skuId": "sku_123", "status": "ok" },
      { "skuId": "sku_456", "status": "failed", "code": "INSUFFICIENT_STOCK", "detail": "...", "skuId": "sku_456" }
    ],
    "succeeded": 1,
    "failed": 1,
    "partial": true
  }
}
```

### Rules

- Each operation within a batch has its own status. Failure of one does not roll back others.
- The entire batch shares a single `Idempotency-Key`.
- Idempotent batch endpoints guarantee at-most-once per operation within the key's window.
- Maximum batch size: 100 operations per request. Larger batches must be split.
- All operations in a batch execute within a single database transaction where possible.

### Bulk Endpoints

| Endpoint                           | Per-Operation Limit | Transactional |
| ---------------------------------- | ------------------- | ------------- |
| `POST /v1/inventory/batch/pick`    | 100                 | Yes           |
| `POST /v1/catalog/batch/sync`      | 50                  | No            |
| `POST /v1/dispatch/batch/assign`   | 50                  | Yes           |

---

## Consistency Guarantees

Different parts of the system offer different consistency models. The model is documented per bounded context.

| Bounded Context  | Default Model     | Read-Your-Writes | Monotonic Reads | Notes                                           |
| ---------------- | ----------------- | ---------------- | --------------- | ----------------------------------------------- |
| **Order**        | Strong            | Yes              | Yes             | Single Postgres primary, no read replicas       |
| **Catalog**       | Read-after-write | Yes              | Yes             | Postgres primary reads; local cache (30s TTL)  |
| **Inventory**     | Strong            | Yes              | Yes             | `SELECT FOR UPDATE` on pick; eventual for stock |
| **Cart**          | Strong            | Yes              | Yes             | Redis primary — single node                     |
| **Logistics**     | Eventual          | No               | No              | Firestore-based, no tx support                  |
| **Analytics**     | Eventual          | No               | No              | Read from replicated DB or OLAP store           |
| **Fraud**         | Eventual          | No               | No              | Risk scores are advisory, not transactional     |
| **Search**        | Eventual          | No               | No              | Typesense near-real-time index (CDC lag < 1s)   |
| **Pricing**       | Eventual          | No               | No              | Surge readings are advisory                     |
| **Payout**        | Strong            | Yes              | Yes             | Single Postgres primary, tx-protected           |

### Client Guidance

| Endpoint Type         | Cache Safely? | Re-fetch After Mutate? | Notes                                    |
| --------------------- | ------------- | ---------------------- | ---------------------------------------- |
| Order GET / PATCH     | No cache      | Yes                    | Always hit the server for latest status  |
| Catalog GET           | 60s cache     | No                     | Product data changes infrequently        |
| Cart GET              | 30s cache     | Yes                    | Re-fetch after add/remove for fresh view |
| Inventory stock check | No cache      | Yes                    | Real-time accuracy required              |

Markers in endpoint tables: 🔄 = eventual consistency. Absence of 🔄 = strong consistency for that endpoint.

---

## Module Reference

All modules listed below served by the monolith at `:3000` in Stage 1. Each module will be extracted to its own service
in Stage 2+ when extraction triggers are hit (see ADR-043).

## Catalog Service (`/v1/catalog`)

Served by the monolith (`:3000`) in Stage 1. Manages stores, products, and the master-local product hierarchy.

### `GET /v1/catalog/stores`

List all active stores.

**Response:**

```json
{
  "data": [{ "id": "store_abc", "name": "WerOne Sector 29", "type": "dark_store", "status": "active" }]
}
```

### `POST /v1/catalog/stores`

Create a new store.

**Body:**

```json
{
  "ownerId": "user_xyz",
  "name": "WerOne Sector 29",
  "type": "dark_store",
  "location": "Gurgaon",
  "latitude": 28.4595,
  "longitude": 77.0266
}
```

### `GET /v1/catalog/my-stores?ownerId=<id>`

List stores owned by a partner. Returns product counts per store.

### `GET /v1/catalog/products?storeId=<id>` ⚠️

List products for a specific store.

> **⚠️ INVARIANT:** `storeId` is **mandatory**. Requests without it return `400 HYPERLOCAL_CONSTRAINT_VIOLATION`. There
> is no global product catalog.

**Response:**

```json
{
  "data": [
    { "id": "prod_123", "name": "Amul Butter", "price": 56, "unit": "500g", "category": "dairy", "inStock": true }
  ]
}
```

### `POST /v1/catalog/master`

Create a master product (admin/partner). Master products propagate to store-level mirror copies.

**Body:**

```json
{
  "ownerId": "user_xyz",
  "name": "Amul Butter",
  "price": 56,
  "image": "https://...",
  "unit": "500g",
  "category": "dairy",
  "description": "Salted butter"
}
```

### `POST /v1/catalog/master/:id/sync`

Sync a master product to specified stores.

**Body:** `{ "storeIds": ["store_abc", "store_def"] }`

### `PATCH /v1/catalog/master/:id`

Update master product. Auto-propagates changes to all mirror copies.

### `POST /v1/catalog/inventory/pick` 🔒

Transactional inventory pick with row-level locking.

**Body:** `{ "productId": "prod_123", "orderId": "ord_456", "quantity": 2 }`

Uses `SELECT FOR UPDATE` to prevent race conditions. Returns `400 PICK_FAILED` on insufficient stock.

### `GET /v1/catalog/stores/:vendorId/products`

Products by Partner ID (PACT contract: `catalog-products-store`).

---

## Order Service (`/v1/orders`)

Served by the monolith (`:3000`) in Stage 1. Order lifecycle: create, transition state, query.

### `POST /v1/orders` 🔑

Create a new order. **Idempotent** via fingerprint (`userId + vendorId + totalAmount`).

**Body:**

```json
{
  "userId": "user_abc",
  "vendorId": "store_xyz",
  "items": [{ "productId": "prod_123", "name": "Amul Butter", "quantity": 2, "price": 56 }],
  "totalAmount": 112,
  "deliveryAddress": "Sector 29, Gurgaon",
  "latitude": 28.4595,
  "longitude": 77.0266
}
```

**Response:**

```json
{
  "data": {
    "id": "ord_456",
    "displayId": "ORD-A1B2-C3D4",
    "status": "PENDING_PAYMENT",
    "items": [...]
  }
}
```

**Side effects:**

- Creates append-only history row
- Syncs order to Firestore

### `GET /v1/orders`

List orders. Supports filters:

| Param       | Type     | Description                         |
| ----------- | -------- | ----------------------------------- |
| `status`    | string   | Filter by order status              |
| `storeId`   | string   | Filter by store                     |
| `userId`    | string   | Filter by user                      |
| `startDate` | ISO date | Range start                         |
| `endDate`   | ISO date | Range end                           |
| `limit`     | integer  | Max results (default: 50, max: 200) |

### `GET /v1/orders/:id`

Get order by ID. Includes items and full state history.

### `PATCH /v1/orders/:id/status` 🔑

Transition order state. **Idempotent** via key `order-transition:{id}:{nextStatus}`.

**Body:**

```json
{ "nextStatus": "STORE_ACCEPTED", "actorId": "user_xyz", "actorRole": "partner", "reason": "Accepted in time" }
```

**State machine validation:** Invalid transitions return `409 INVALID_STATE_TRANSITION`. See
[ORDER_STATE_MACHINE.md](ORDER_STATE_MACHINE.md).

**Side effects:**

- Appends history row (append-only)
- Syncs to Firestore
- On `DELIVERED`: triggers payout processing (async, fire-and-forget)
- On state change: triggers push notification to buyer (async)

### `GET /v1/orders/:id/history`

Full state transition history for an order.

### `GET /v1/orders/stats`

Order statistics (aggregated). PACT contract: `analytics-order.json`.

---

## Payment Service (`/v1/payments`)

Served by the monolith (`:3000`) in Stage 1. Razorpay checkout, webhook processing, transaction history.

### `POST /v1/payments/checkout` 🔑

Initiate Razorpay checkout session. **Idempotent** via fingerprint (`orderId`).

**Body:** `{ "orderId": "ord_456" }` **Response:** Razorpay session object with `{ id, amount, currency, key_id }`.

### `POST /v1/payments/webhook` ⚠️

Process Razorpay payment webhook. **Idempotent** via `processed_webhooks` table.

**Headers:** `x-razorpay-signature` (verified via HMAC-SHA256)

**Body:**

```json
{ "orderId": "ord_456", "status": "captured", "gatewayTxId": "txn_789", "eventId": "evt_012" }
```

**Deduplication:** `INSERT ON CONFLICT DO NOTHING` on `processed_webhooks`. Duplicate returns
`200 { "data": { "success": true, "message": "Already processed" } }`.

**On SUCCESS:** Patches order status to `PAYMENT_CONFIRMED` via REST call to Order service.

### `GET /v1/payments/transactions`

List all successful transactions. Used by Payout service for GMV calculation.

### `GET /v1/payments/status`

Payment status check (PACT: `order-payment.json`).

---

## Logistics Service (`/v1/logistics`)

Served by the monolith (`:3000`) in Stage 1. Rider matching, ETA calculation, GPS ingestion, geofencing.

### `POST /v1/logistics/auto-match`

Auto-match an order to the nearest available rider.

**Body:** `{ "orderId": "ord_456" }`

Fetches order -> fetches store location -> runs matching engine -> assigns rider via Order service REST call.

### `GET /v1/logistics/eta`

Calculate ETA between two points. **This is the authoritative ETA source.** Never compute ETA in the client.

**Body:**

```json
{ "from": { "lat": 28.4595, "lng": 77.0266 }, "to": { "lat": 28.49, "lng": 77.05 } }
```

**Response:**

```json
{ "data": { "etaMinutes": 8, "distanceKm": 3.2 } }
```

### `POST /v1/logistics/geofence`

Check if rider is within geofence threshold of target.

**Body:**

```json
{
  "riderLocation": { "lat": 28.4595, "lng": 77.0266 },
  "targetLocation": { "lat": 28.49, "lng": 77.05 },
  "thresholdMeters": 100,
  "orderId": "ord_456"
}
```

### `GET /v1/logistics/nearest-rider?lat=<n>&lng=<n>`

Find nearest available rider to coordinates. Used by dispatch orchestrator.

### `PATCH /v1/location/ingest` ⚠️

Update rider GPS location. Owned by Location Ingestion Service (`:3013`), not Logistics. Writes to Redis + Redpanda (not PostgreSQL).

> **⚠️ ROUTING NOTE:** The API Gateway rewrites the external route — `/v1/location/ingest` maps to Location Ingestion
> at `:3013`. Legacy clients may use `/v1/logistics/location`, which the gateway internally redirects.

**Body:**
`{ "riderId": "rider_123", "latitude": 28.4595, "longitude": 77.0266, "speed": 12.5, "heading": 180, "accuracy": 8, "batteryLevel": 85 }`

> **⚠️ INVARIANT:** Rate-limited at source (delivery app): max 1 write / 5 seconds per rider. H3 encoded at resolution
> 12 server-side.

### `POST /v1/logistics/batch-match`

Batch rider matching (multi-order batch). Used by Dispatch Orchestrator.

---

## Dispatch Service (`/v1/dispatch`)

Port `:3007`. Fleet management, force-assign, surge zones.

### `GET /v1/dispatch/eagle-eye`

Real-time fleet telemetry snapshot. Used by admin dashboard.

### `POST /v1/dispatch/force-assign` 🔑

Manual rider assignment override. **Idempotent** via key `assign:{orderId}:{riderId}`.

**Body:** `{ "orderId": "ord_456", "riderId": "rider_789", "reason": "Nearest rider not responding" }`

### `POST /v1/dispatch/override-zone`

Override auto-dispatch for a zone.

**Body:** `{ "zoneId": "gurgaon_sector_29", "mode": "manual", "reason": "Rider shortage" }`

### `POST /v1/dispatch/surge-flag`

Manual surge activation for a zone.

**Body:** `{ "zoneId": "gurgaon_sector_29", "intensity": "high" }`

### `PATCH /v1/dispatch/accept`

Rider accepts a dispatch offer. PACT: `delivery-dispatch.json`.

**Body:** `{ "orderId": "ord_456", "riderId": "rider_789" }`

### `PATCH /v1/dispatch/reject`

Rider rejects a dispatch offer. PACT: `delivery-dispatch-reject.json`.

**Body:** `{ "orderId": "ord_456", "riderId": "rider_789", "reason": "too_far" }`

---

## Notification Service (`/v1/notifications`)

Served by the monolith (`:3000`) in Stage 1. Push notifications, broadcast, SMS.

### `POST /v1/notifications/trigger`

Send push notification to a user.

**Body:**

```json
{
  "userId": "user_abc",
  "templateKey": "ORD_CONFIRMED",
  "params": { "orderId": "ord_456", "displayId": "ORD-A1B2-C3D4", "vendorName": "Store X" }
}
```

**Template keys:** `ORD_CONFIRMED`, `ORD_PICKED_UP`, `ORD_DELIVERED`, `RIDER_ASSIGNED`, `SLA_BREACH`,
`SUBSTITUTION_OFFER`.

### `POST /v1/notifications/broadcast`

Emergency broadcast to all riders in a zone.

**Body:** `{ "zoneId": "gurgaon_sector_29", "title": "Weather alert", "body": "Heavy rain expected" }`

---

## Analytics Service (`/v1/analytics`)

Served by the monolith (`:3000`) in Stage 1. Dashboards, projections, cost analytics.

### `GET /v1/analytics/dashboard?ownerId=<id>` ⚠️

Aggregated dashboard statistics for a partner or manager.

> **⚠️ INVARIANT:** Requires `ownerId` for tenant isolation. Returns store-scoped data only for authorized owner.

### `GET /v1/analytics/projections`

Demand projections and forecasting data.

> **⚠️ INVARIANT:** Analytics is async and never on the hot path. Never blocks an order.

### `GET /v1/analytics/cost-dashboard`

Network-wide cost analytics per store per hour. PACT: `admin-cost.json`.

---

## Payout Service (`/v1/payouts`)

Served by the monolith (`:3000`) in Stage 1. Earnings processing, settlement, wallet.

### `POST /v1/payouts/process-delivered/:orderId` 🔑

Process earnings for a delivered order. **Idempotent** via key `payout:{orderId}`.

Called automatically by Order service on delivery. Calculates and upserts rider + Partner earnings.

### `GET /v1/payouts/wallet/:riderId`

Rider wallet with pending and settled balances + history.

### `GET /v1/payouts/admin/stats`

Admin financial overview: GMV, commission, pending/settled payouts.

### `GET /v1/payouts/forecast`

Payout forecast data.

### `POST /v1/payouts/sync` 🔑

Weekly settlement sync. **Idempotent** via deterministic key `sync:YYYY-WW`.

### `POST /v1/payouts/settle-vendors` 🔑

Transactional Partner settlement. **Idempotent** via key `settle-partner:{partnerId}:{batchKey}`.

**Body:** `{ "vendorId": "store_abc", "batchKey": "2026-W29" }`

Uses Prisma `$transaction` — aggregates pending earnings, creates settlement, marks as settled atomically.

### `POST /v1/payouts/settle-riders` 🔑

Transactional rider settlement. Same pattern as Partner settlement.

**Body:** `{ "riderId": "rider_123", "batchKey": "2026-W29" }`

### `GET /v1/payout/rider/:id`

Rider payout detail. PACT: `delivery-payout.json`.

### `GET /v1/payout/partner/:id`

Partner payout detail. PACT: `partner-payout.json`.

---

## Support Service (`/v1/support`, `/v1/system`)

Served by the monolith (`:3000`) in Stage 1. Tickets, audit logs, system config, health.

### `GET /v1/support/tickets`

List all support tickets with associated orders. PACT: `support-tickets.json`.

**Query params:** `?status=open&priority=P0&limit=50`

### `POST /v1/support/tickets`

Create a support ticket.

**Body:**
`{ "orderId": "ord_456", "userId": "user_abc", "subject": "Wrong item", "description": "Received butter instead of cheese", "priority": "P1" }`

### `POST /v1/support/intervene/cancel-order`

Force-cancel an order with optional refund.

**Body:** `{ "orderId": "ord_456", "reason": "Customer request", "refundAmount": 112 }`

### `GET /v1/system/audit?limit=<n>`

Fetch audit logs from Firestore (default: 20).

### `POST /v1/system/audit`

Record an audit log entry.

**Body:**
`{ "userId": "user_abc", "action": "config.update", "details": { "setting": "autoDispatch", "oldValue": true, "newValue": false } }`

### `GET /v1/system/config`

Fetch system configuration (maintenance mode, feature flags).

**Response:**

```json
{
  "data": {
    "MAINTENANCE_MODE": false,
    "autoDispatch": true,
    "surgePricing": true,
    "storeAcceptSLASweepMs": 15000,
    "maxRidersPerZone": 20
  }
}
```

### `PATCH /v1/system/config`

Update system configuration. Syncs to Firestore.

**Body:** `{ "autoDispatch": false }` **Response:**
`{ "data": { "diff": { "autoDispatch": { "from": true, "to": false } } } }`

### `GET /v1/system/health`

System health pulse + fleet instabilities.

### `GET /v1/system/safety-alerts`

Recent safety alerts (last 20).

### `PATCH /v1/config`

System configuration update (admin). PACT: `admin-config.json`.

---

## Search Service (`/v1/search`)

Served by the monolith (`:3000`) in Stage 1. Hybrid search (Typesense BM25 + Qwen2 semantic + RRF fusion).

### `GET /v1/search`

Full-text search across products + stores.

**Query params:**

| Param      | Type    | Required | Description               |
| ---------- | ------- | -------- | ------------------------- |
| `q`        | string  | Yes      | Search query              |
| `storeId`  | string  | Yes      | Hyperlocal scope          |
| `category` | string  | No       | Category filter           |
| `limit`    | integer | No       | Max results (default: 20) |

**Response:**

```json
{
  "data": [{ "id": "prod_123", "name": "Amul Butter", "score": 0.95, "source": "fulltext" }]
}
```

---

## Picker Service (`/v1/picker`)

Served by the monolith (`:3000`) in Stage 1. Picklist generation, assignment.

### `POST /v1/picker/assign`

Assign picker to an order.

**Body:** `{ "orderId": "ord_456", "pickerId": "picker_789" }`

### `GET /v1/picker/picklist/:orderId`

Get zone-sorted picklist for an order. PACT: `picker-picklist.json`.

**Response:** Items sorted by zone with temperature routing (frozen -> chilled -> ambient).

### `GET /v1/picker/:id/active-picklist`

Resume picklist mid-pick (device drop recovery). Session persists on server.

---

## Inventory Service (`/v1/inventory`)

Served by the monolith (`:3000`) in Stage 1. Stock levels, adjustments, reorder triggers.

### `POST /v1/inventory/pick` 🔒

Atomic inventory decrement with row-level locking.

**Body:** `{ "storeId": "store_abc", "skuId": "sku_123", "quantity": 2, "orderId": "ord_456" }`

> **⚠️ INVARIANT:** Every query MUST carry a `storeId`. Global inventory checks forbidden.

### `GET /v1/inventory/stock`

Get stock level for a SKU. PACT: `order-inventory.json`.

**Query params:** `?storeId=<id>&skuId=<id>`

### `PATCH /v1/inventory/adjust`

Adjust inventory (picker discrepancy or cycle count). PACT: `picker-inventory.json`.

**Body:**
`{ "storeId": "store_abc", "skuId": "sku_123", "systemQty": 10, "physicalQty": 8, "reason": "picker_shortage" }`

### `GET /v1/inventory/stores/:id`

Store-level inventory overview. PACT: `manager-inventory.json`.

---

## User Service (`/v1/users`)

Served by the monolith (`:3000`) in Stage 1. User profiles, data portability, right to deletion.

### `GET /v1/users/:id`

Get user profile. PACT: `support-user.json`.

### `DELETE /v1/user/:id/data`

Right to deletion — removes all PII within 72h (DPDP Act, GDPR compliance).

### `GET /v1/user/:id/export`

Data portability — returns all user data as JSON within 48h.

---

## Dynamic Pricing Service (`/v1/pricing`)

Served by the monolith (`:3000`) in Stage 1. Surge pricing, delivery fee estimation.

### `GET /v1/pricing/surge?zoneId=<id>`

Get surge multiplier for a zone.

**Response:**

```json
{ "data": { "multiplier": 1.5, "validUntil": "2026-07-18T14:30:00Z", "driversAvailable": 3, "openOrders": 12 } }
```

### `GET /v1/pricing/estimate?storeId=<id>&lat=<n>&lng=<n>`

Get delivery fee estimate.

**Response:**

```json
{
  "data": {
    "deliveryFee": 28,
    "breakdown": { "base": 20, "surge": 0, "platform": 6, "peak": 2 },
    "eta": { "minutes": 12 }
  }
}
```

---

## Serviceability Service (`/v1/serviceability`)

Served by the monolith (`:3000`) in Stage 1. O(1) GeoHash-based service area checks — never queries DB at runtime.

### `GET /v1/serviceability/stores?lat=<n>&lng=<n>`

Get stores with serviceability coverage for a location.

**Response:** `{ "data": { "storeIds": ["store_abc"], "coverageTiles": ["tkn123"] } }`

> **⚠️ INVARIANT:** Uses pre-computed GeoHash grid. Returns from memory, not DB.

### `GET /v1/serviceability/check?storeId=<id>&lat=<n>&lng=<n>`

Check if store can serve a location. PACT: `buyer-serviceability.json`.

**Response:** `{ "data": { "serviceable": true, "distanceKm": 1.2, "etaMinutes": 8 } }`

### `POST /v1/serviceability/reload`

Trigger full index rebuild from PostgreSQL. Returns immediately — indexer runs async.

---

## Cart Service (`/v1/cart`)

Served by the monolith (`:3000`) in Stage 1. Cross-device cart state (Redis + PostgreSQL). TTL: 24h.

### `POST /v1/cart/items`

Add item to cart. PACT: `buyer-cart.json`.

**Body:** `{ "userId": "user_abc", "storeId": "store_xyz", "productId": "prod_123", "quantity": 2 }`

### `DELETE /v1/cart/items/:itemId`

Remove item from cart.

### `GET /v1/cart/:userId`

Get current cart state. Returns items with stock validation status.

### `PATCH /v1/cart/items/:itemId`

Update item quantity.

**Body:** `{ "quantity": 3 }`

---

## Recommendations Service (`/v1/recommendations`)

Served by the monolith (`:3000`) in Stage 1. Personalized SKU recommendations (hybrid: CF + content-based + popularity).

### `GET /v1/recommendations`

Get personalized recommendations. Refreshed every 15 min.

**Query params:** `?userId=<id>&storeId=<id>&limit=20`

### `GET /v1/recommend`

Alternate path used by buyer-app. PACT: `buyer-recommendations.json`.

---

## Fraud Detection Service (`/v1/fraud`)

Served by the monolith (`:3000`) in Stage 1. Suspicious order flagging, review queue.

### `GET /v1/fraud/flags`

Get fraud flags for review. PACT: `admin-fraud.json`.

**Query params:** `?status=pending&type=GPS_SPOOFING`

**Response:**

```json
{
  "data": [
    { "id": "flag_123", "orderId": "ord_456", "type": "GPS_SPOOFING", "score": 95, "reason": "Speed > 250 km/h" }
  ]
}
```

### `POST /v1/fraud/flags/:id/resolve`

Resolve a fraud flag.

**Body:** `{ "action": "ban_rider", "note": "Confirmed GPS spoofing" }`

---

## Additional Services

### Delivery Matching Service (`/v1/delivery-matching`)

Served by the monolith (`:3000`) in Stage 1. Stage 2+ port: `:3017`.

#### `GET /v1/matching/score?orderId=<id>&riderId=<id>`

Rider-order matching score. Returns composite score from proximity, ETA, rating, surge factors.

**PACT:** `dispatch-matching.json`.

### B2B Supply Chain (`/v1/b2b`)

Served by the monolith (`:3000`) in Stage 1. Stage 2+ port: `:3021`.

#### `POST /v1/b2b/orders`

Create a B2B supply order for restaurant ingredient procurement.

**Body:**
```json
{ "restaurantId": "rest_123", "sku": "SKU-001", "quantity": 50, "deliveryDate": "2026-07-25" }
```

#### `GET /v1/b2b/orders/:id`

Get B2B order status.

#### `GET /v1/b2b/forecast?sku=<sku>&storeId=<id>`

ML demand forecast for a SKU at a facility.

### Quick Commerce (`/v1/quick-commerce`)

Served by the monolith (`:3000`) in Stage 1. Stage 2+ port: `:3022`.

#### `POST /v1/qcom/orders`

Create a quick-commerce order (separate picker pool, dark-store fleet, shared rider network).

**Body:**
```json
{ "storeId": "ds_789", "items": [{ "productId": "prod_456", "quantity": 2 }] }
```

#### `GET /v1/qcom/products?storeId=<id>`

Dark-store specific product catalog.

### State Machine Service (`/v1/state-machine`)

Served by the monolith (`:3000`) in Stage 1. Stage 2+ port: `:3024`.

Service-to-service validation endpoint. Non-Rust services call this to validate state transitions. Rust services consume the `faltu-order-state-machine` crate directly (no network hop).

#### `POST /v1/state-machine/validate`

Validate a state transition. **Idempotent** — same `(entityType, entityId, fromState, toState)` returns the same result.

**Body:**
```json
{ "entityType": "order", "entityId": "ord_456", "fromState": "PICKING", "toState": "PACKED" }
```

**Response:**
```json
{ "valid": true, "reason": null }
```

**Errors:**
| Status | Code | Condition |
|--------|------|-----------|
| 409 | `INVALID_STATE_TRANSITION` | Transition not allowed by the directed graph |
| 400 | `VALIDATION_ERROR` | Missing or malformed fields |

#### `GET /v1/state-machine/graph`

Return the directed state graph definition: vertices, edges, valid transitions.

### Content Moderation (`/v1/moderation`)

Served by the monolith (`:3000`) in Stage 1. Stage 2+ port: `:3025`. JWT (Admin) required.

#### `POST /v1/moderation/text`

Profanity filter, spam detection, PII redaction.

**Body:** `{ "content": "...", "contentType": "review" }`

**Response:** `{ "flagged": true, "categories": ["profanity"], "confidence": 0.95 }`

#### `POST /v1/moderation/image`

NSFW classifier, near-duplicate perceptual hash.

**Body:** `{ "imageUrl": "...", "contentId": "img_789" }`

#### `POST /v1/moderation/policy-check`

Category rule enforcement: medical claims, alcohol, region-restricted items.

**Body:** `{ "productId": "prod_123", "category": "supplement" }`

### Ratings & Reviews (`/v1/ratings`)

Served by the monolith (`:3000`) in Stage 1. Stage 2+ port: `:3016`.

#### `GET /v1/ratings/:entityType/:entityId`

Get aggregated rating for store or rider.

**Response:**
```json
{ "averageRating": 4.3, "totalCount": 152, "decayWeighted": 4.25 }
```

#### `POST /v1/ratings`

Submit a rating or review.

**Body:**
```json
{ "entityId": "store_789", "entityType": "store", "rating": 5, "text": "Great service!" }
```

### Promotion Service (`/v1/promotions`)

Served by the monolith (`:3000`) in Stage 1. Stage 2+ port: `:3026`.

#### `POST /v1/promotions`

Create a promotion. Admin only.

**Body:**
```json
{ "type": "percent", "value": 20, "conditions": { "minOrderValue": 20000 }, "startDate": "2026-08-01", "endDate": "2026-08-31", "maxRedemptions": 1000 }
```

#### `GET /v1/promotions/:id`

Get promotion details.

#### `GET /v1/promotions?storeId=<id>&active=true`

List active promotions for a store. Cached in Redis with 60s TTL.

## PACT Contract Reference

All consumer-driven contracts verified at PR time via `pnpm eco test:pact <app>`.

| Contract File                   | Consumer           | Provider          | Endpoint                                             |
| ------------------------------- | ------------------ | ----------------- | ---------------------------------------------------- |
| `buyer-catalog.json`            | buyer-app          | Catalog           | `GET /v1/catalog/products`                           |
| `buyer-order.json`              | buyer-app          | Order             | `POST /v1/orders`                                    |
| `buyer-payment.json`            | buyer-app          | Payment           | `POST /v1/payments/checkout`                         |
| `buyer-serviceability.json`     | buyer-app          | Serviceability    | `GET /v1/serviceability/stores`                      |
| `buyer-cart.json`               | buyer-app          | Cart              | `POST /v1/cart/items`                                |
| `buyer-recommendations.json`    | buyer-app          | Recommendations   | `GET /v1/recommend`                                  |
| `delivery-logistics.json`       | delivery-app       | Logistics         | `PATCH /v1/logistics/location`                       |
| `delivery-dispatch.json`        | delivery-app       | Dispatch          | `PATCH /v1/dispatch/accept`                          |
| `delivery-dispatch-reject.json` | delivery-app       | Dispatch          | `PATCH /v1/dispatch/reject`                          |
| `delivery-payout.json`          | delivery-app       | Payout            | `GET /v1/payout/rider/{id}`                          |
| `partner-order.json`            | partner        | Order             | `PATCH /v1/orders/{id}/status`                       |
| `partner-catalog.json`          | partner        | Catalog           | `GET /v1/catalog/products`                           |
| `partner-catalog-create.json`   | partner        | Catalog           | `POST /v1/catalog/products`                          |
| `partner-payout.json`           | partner        | Payout            | `GET /v1/payout/partner/{id}`                        |
| `partner-analytics.json`        | partner        | Analytics         | `GET /v1/analytics/dashboard`                        |
| `picker-order.json`             | picker-packer      | Order             | `PATCH /v1/orders/{id}/status`                       |
| `picker-inventory.json`         | picker-packer      | Inventory         | `PATCH /v1/inventory/adjust`                         |
| `picker-picklist.json`          | picker-packer      | Picker            | `GET /v1/picker/picklist/{orderId}`                  |
| `kitchen-order.json`            | kitchen-app        | Order             | `PATCH /v1/orders/{id}/status`                       |
| `kitchen-aggregator.json`       | kitchen-app        | Aggregator        | `POST /v1/aggregator/status`                         |
| `admin-dispatch.json`           | admin-app          | Dispatch          | `POST /v1/dispatch/force-assign`                     |
| `admin-fraud.json`              | admin-app          | Fraud             | `GET /v1/fraud/flags`                                |
| `admin-cost.json`               | admin-app          | Analytics         | `GET /v1/analytics/cost-dashboard`                   |
| `admin-config.json`             | admin-app          | Config            | `PATCH /v1/config`                                   |
| `support-tickets.json`          | support-agent      | Support           | `GET /v1/support/tickets`                            |
| `support-refund.json`           | support-agent      | Finance           | `POST /v1/finance/refund`                            |
| `support-user.json`             | support-agent      | User              | `GET /v1/users/{id}`                                 |
| `manager-analytics.json`        | manager-app        | Analytics         | `GET /v1/analytics/dashboard`                        |
| `manager-inventory.json`        | manager-app        | Inventory         | `GET /v1/inventory/stores/{id}`                      |
| `manager-schedule.json`         | manager-app        | Schedule          | `POST /v1/schedule/publish`                          |
| `manager-finance.json`          | manager-app        | Finance           | `GET /v1/finance/report`                             |
| `order-inventory.json`          | Order Service      | Inventory         | `POST /v1/inventory/pick`, `GET /v1/inventory/stock` |
| `order-payment.json`            | Order Service      | Payment           | `GET /v1/payments/status`                            |
| `dispatch-logistics.json`       | Dispatch Engine    | Logistics         | `GET /v1/logistics/eta`                              |
| `dispatch-matching.json`        | Dispatch Engine    | Delivery Matching | `GET /v1/matching/score`                             |
| `notification-order.json`       | Notification       | Order             | `GET /v1/orders/{id}`                                |
| `payment-razorpay.json`         | Payment Service    | Razorpay          | `POST /v1/payments/webhook`                          |
| `support-order.json`            | Support            | Order             | `GET /v1/orders/{id}`                                |
| `analytics-order.json`          | Analytics          | Order             | `GET /v1/orders/stats`                               |

---

## Rate Limiting

> Full per-endpoint rate limits: [`RATE_LIMITING.md`](RATE_LIMITING.md). Mobile-specific limits (burst allowance, offline
> queue flush) are documented there.

Rate limits are enforced at the API Gateway. Every response includes the current limit state via standard headers:

| Header               | Example              | Description                                    |
| -------------------- | -------------------- | ---------------------------------------------- |
| `X-RateLimit-Limit`  | `10`                 | Max requests allowed in the current window      |
| `X-RateLimit-Remaining` | `3`               | Requests remaining in the current window        |
| `X-RateLimit-Reset`  | `1721385000`         | Unix timestamp when the window resets           |

When the limit is exceeded, the gateway returns `429 RATE_LIMIT_EXCEEDED` with a `Retry-After` header indicating seconds
to wait.

### Per-Scope Limits

| Scope                | Default Limit | Burst Window | Enforced At                | Notes                              |
| -------------------- | ------------- | ------------ | -------------------------- | ---------------------------------- |
| Buyer (per user)     | 10 req/s      | 20 req       | API Gateway                | Identified by JWT sub              |
| Partner              | 30 req/s      | 60 req       | API Gateway                |                                    |
| Rider GPS writes     | 1 / 5s        | 2 req        | App + Gateway              | Client-side rate-limited           |
| Admin                | 50 req/s      | 100 req      | API Gateway                |                                    |
| Picker               | 20 req/s      | 40 req       | API Gateway                |                                    |
| Store bulk ops       | 5 req/s       | 10 req       | Catalog Service            | Per-store                          |
| Deep link invocation | 5 / s         | 10 req       | Buyer app                  | Silent drop — no network error     |
| Webhook (Razorpay)   | Unlimited     | —            | Payment Service            | Idempotent dedup protects handlers |

### Burst & Waiting Room

- **Burst allowance:** Each scope can exceed its sustained limit by up to `Burst Window` requests within a 2-second
  window. After the burst is consumed, requests return 429 until the window resets.
- **Waiting room:** On 429, clients MUST respect `Retry-After`. The gateway may queue a limited number of requests in a
  "waiting room" during extreme load spikes (e.g. flash sale) and process them when capacity frees up.
- **Headers exist:** Always check `X-RateLimit-Remaining` and pre-emptively back off when it approaches zero. Do not
  wait for 429.

---

## Load Test Baselines

From [LOAD_TESTING.md](LOAD_TESTING.md) — target p95 latency at max sustained RPS:

| Endpoint                       | p50     | p95     | p99     | Max RPS |
| ------------------------------ | ------- | ------- | ------- | ------- |
| `GET /v1/serviceability/stores` | < 5ms   | < 15ms  | < 30ms  | 5,000   |
| `POST /v1/inventory/pick`      | < 10ms  | < 30ms  | < 50ms  | 2,000   |
| `GET /v1/search`               | < 20ms  | < 50ms  | < 100ms | 2,500   |
| `GET /v1/catalog/products`     | < 20ms  | < 80ms  | < 150ms | 2,500   |
| `GET /v1/logistics/eta`        | < 30ms  | < 100ms | < 150ms | 1,000   |
| `POST /v1/picker/assign`       | < 30ms  | < 100ms | < 150ms | 100     |
| `POST /v1/orders`              | < 50ms  | < 150ms | < 200ms | 500     |
| `PATCH /v1/dispatch/accept`    | < 50ms  | < 150ms | < 200ms | 200     |
| `GET /v1/recommendations`      | < 50ms  | < 150ms | < 200ms | 500     |
| `POST /v1/cart/items`          | < 20ms  | < 50ms  | < 100ms | 500     |
| `POST /v1/payments/checkout`   | < 200ms | < 500ms | < 1s    | 250     |
| `POST /v1/payments/webhook`    | < 100ms | < 300ms | < 500ms | 500     |
| `POST /v1/notifications/send`  | < 200ms | < 500ms | < 1s    | 500     |
| API Gateway (global)           | < 5ms   | < 15ms  | < 30ms  | 15,000  |

---

## Keeping This Document Current

This document is manually maintained. The canonical source of truth is the **OpenAPI 3.1 spec** at `/openapi.json`.

When adding a new endpoint:

1. **Write the OpenAPI 3.1 spec first** — define the endpoint, request/response shapes, and error codes
2. Generate types with `openapi-typescript` (run `pnpm gen:types`)
3. Implement in the service `routes.ts`
4. Validate with Zod schemas in `validators.ts`
5. Add RTK Query definition in `@faltu/api` with correct cache tags
6. Add PACT contract in `packages/api/__tests__/pacts/`
7. Update this document
8. Register in API Gateway routing config
9. Verify `/openapi.json` reflects the new endpoint
10. Update `llms.txt` if the endpoint is agent-facing

### Auto-Generated Contract Matrix

```bash
pnpm eco contract-matrix
# or
node scripts/api-contract-matrix.js
```
