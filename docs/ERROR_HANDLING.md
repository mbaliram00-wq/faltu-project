# Error Handling Standard

**Last Updated:** 2026-07-25
**Status: Implemented (Stage 1 envelope)** — code: `packages/utils/src/error.ts` + monolith error middleware.

> **Related:** [API.md](./API.md) · [OBSERVABILITY.md](./OBSERVABILITY.md) · [AUTHENTICATION.md](./AUTHENTICATION.md)

---

## 1. Error envelope

All handled application errors return:

```json
{
  "error": {
    "code": "STRING_CODE",
    "message": "Human-readable message",
    "details": {}
  }
}
```

`details` is optional (e.g. Zod validation issues).

## 2. `AppError` class

```typescript
new AppError(statusCode, code, message, details?)
```

Helpers: `notFound`, `badRequest`, `unauthorized`, `forbidden` in `@faltu/utils/error`.

## 3. HTTP mapping (Stage 1)

| HTTP | Code (typical) | When |
| --- | --- | --- |
| 400 | `BAD_REQUEST` / `VALIDATION_ERROR` | Validation / bad input |
| 401 | `UNAUTHORIZED` | Missing auth |
| 403 | `FORBIDDEN` | Role failure |
| 404 | `NOT_FOUND` | Missing resource **or** unauthorized ownership (orders) |
| 409 | `CONFLICT` | State-transition rejected, stock shortfall, duplicate registration, idempotency-key body mismatch (domain codes: `NOT_SERVICEABLE`, `STORE_CLOSED`, `INSUFFICIENT_STOCK`, `ALREADY_REGISTERED`, `IDEMPOTENCY_KEY_CONFLICT`, …) |
| 429 | `RATE_LIMITED` | Token bucket exhausted — response carries `Retry-After` |
| 500 | `INTERNAL_ERROR` | Unhandled — generic message only |

Unhandled errors: log full error server-side; client gets generic `INTERNAL_ERROR` (no stack traces).

## 4. Middleware

Monolith:

1. Domain handlers throw `AppError` or use `asyncHandler`.
2. Error middleware: `AppError` → `warn` + `toJson()`; else → `error` + 500.

## 5. Validation

Zod via `@faltu/utils/validate` — invalid bodies become 400 with details (see API.md validation section).

## 6. Logging levels

| Class | Level |
| --- | --- |
| Expected client errors (4xx AppError) | `warn` |
| Unhandled / 5xx | `error` / `fatal` |
| Access log | `info` with status + duration |

## 7. Client guidelines

- Branch on `error.code`, not only HTTP status.
- Treat 404 on order get as “not visible”, not always “never existed”.
- Retry only idempotent GETs, payment confirm with same `gatewayTxId`, and checkout with the same `Idempotency-Key` (replay returns the existing payment).

## 8. Adding a new error code

1. Use stable `SCREAMING_SNAKE` code.
2. Document in API.md if public.
3. Prefer existing helpers.
4. Add tests for the route.

## 9. References

- `packages/utils/src/error.test.ts`
- [TROUBLESHOOTING.md](./TROUBLESHOOTING.md)
