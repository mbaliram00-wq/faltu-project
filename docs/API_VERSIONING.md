# API Versioning & Deprecation Policy

**Last Updated:** 2026-11-14  
**Status: Partial** — header negotiation is live in the monolith; the only explicit response-shape fork currently implemented is `GET /orders`.

> **Contract authority:** `apps/backend/monolith/src/versioning.ts` and `versioned-handlers.ts`. This document explains the current implementation and the change policy around it. It does not describe a separate API gateway or per-microservice version registry.

## 1. Current contract

- Public paths remain unversioned: use `GET /orders`, not `GET /v1/orders`.
- Clients request a date-based API version using `Accept-Version: YYYY-MM-DD`.
- If the header is omitted, the monolith selects the **oldest active registry entry**. At this revision that is `2026-07-01`; clients should send an explicit version rather than inherit the legacy default.
- Successful negotiation returns `Faltu-Version` and `Faltu-Latest-Version`.
- A deprecated version also returns `Deprecation`, `Sunset` and `Faltu-Deprecation-At`.
- An unreleased/unknown version returns `400 UNKNOWN_VERSION`. A valid but no-longer-supported older version returns `410 VERSION_SUNSET`.

## 2. Versions currently registered

The registry in `versioning.ts` is the source of truth:

| Version | Released | Deprecation begins | Sunset | State on 2026-11-14 |
| --- | --- | --- | --- | --- |
| `2026-07-01` | 2026-07-01 | 2026-08-01 | 2027-08-01 | Deprecated; still served |
| `2026-08-01` | 2026-08-01 | 2027-02-01 | 2028-08-01 | Current |

Do not copy these dates into another service or client matrix. Update this table whenever the source registry changes. The registry's explicit dates take precedence over generic lifecycle examples in older planning material.

## 3. Negotiation example

Request a current response shape:

```http
GET /orders
Accept-Version: 2026-08-01
Authorization: Bearer <session-token>
```

The response includes version headers, for example:

```http
Faltu-Version: 2026-08-01
Faltu-Latest-Version: 2026-08-01
```

The version middleware is applied in the HTTP monolith. It does not rewrite URL paths or route requests to independently deployed service versions.

## 4. Implemented response-shape fork

The only explicit per-version handler fork in `versioned-handlers.ts` is `GET /orders`:

| Requested version | Current behavior |
| --- | --- |
| `2026-07-01` | Falls through to the canonical order module route and retains its legacy bare-array response |
| `2026-08-01` | Returns `{ orders, meta }`; `meta` includes the result count and selected version |

The fork uses the canonical role/store authorization helpers. Do not infer that every other endpoint has a distinct response shape merely because the version middleware attaches headers.

## 5. Client requirements

1. Send an explicit supported `Accept-Version` value on API requests.
2. Read `Faltu-Version` and `Faltu-Latest-Version` for diagnostics.
3. Treat `400 UNKNOWN_VERSION` as a client configuration/release error.
4. Treat `410 VERSION_SUNSET` as a migration requirement. Do not blindly retry a request using the latest version: response and authorization semantics may differ.
5. Keep version selection centralized in the shared API transport where practical. Do not implement independent version fallback logic in individual screens.

The repository's current client workspaces and app releases are not certified by a maintained API-version compatibility matrix. Add a client row only when an exact shipped app build and its requested version are evidenced by source or release records.

## 6. Compatibility policy for future changes

Within an API version, prefer additive changes: optional response fields and new routes that do not alter existing consumers' interpretation.

A breaking change requires a new date-based version and a documented migration path. Examples include removing/renaming fields, changing field types, changing authentication requirements, changing authorization scope, or changing an existing response envelope.

A new version that changes behavior needs:

- a registry entry with explicit release, deprecation and sunset dates;
- a version-specific handler only for routes whose contract actually changes;
- tests for both old and new behavior, including auth/ownership and error paths;
- synchronized API reference, OpenAPI and contract-matrix documentation;
- client compatibility and rollout notes based on tested consumers.

## 7. Release checklist

- [ ] Update `API_VERSION_REGISTRY` in `apps/backend/monolith/src/versioning.ts`.
- [ ] Add or update a route fork in `versioned-handlers.ts` only where response semantics change.
- [ ] Test omitted, supported, deprecated, sunset and unknown version requests.
- [ ] Assert the exact response headers and response shape for each supported version.
- [ ] Update [API.md](./API.md), [openapi.yml](./openapi.yml) and [API_CONTRACT_MATRIX.md](./API_CONTRACT_MATRIX.md).
- [ ] Verify real client consumers before changing the default or retiring a version.
- [ ] Retain successful exact-commit CI evidence before release.

## 8. Explicit non-goals

- No `/v1/*` URL routing is implemented.
- No independent version registry per microservice is implemented.
- No automatic client retry from `410` to the latest version is documented as implemented.
- No app-version compatibility table is asserted without release evidence.
