# ADR-036: API Gateway Architecture

**Status:** Proposed **Date:** 2026-07-18 **Last Updated:** 2026-07-18 **Cross-reference:**
[ARCHITECTURE.md](../ARCHITECTURE.md#api-gateway), [SECURITY.md](../SECURITY.md)

## Context

We need a single entry point for all client requests — mobile apps, web, third-party integrations — with consistent auth
verification, routing to backend services, CORS management, rate limiting, and idempotency handling. The gateway must be
simple to deploy, easy to extend with custom middleware, and aligned with the TypeScript/Express ecosystem used across
the backend.

## Decision

Build a custom Express-based API Gateway. The gateway consists of a thin middleware chain: auth verification,
correlation ID injection, CORS headers, rate limiting (token bucket per client), idempotency key deduplication, and
request routing to downstream services.

- **Framework:** Express.js with TypeScript
- **Middleware stack:** Auth (JWT/DPoP verification) → Correlation ID → CORS → Rate Limiter → Idempotency → Router →
  Service proxy
- **Auth:** Delegates to Identity Service for token validation; caches public keys via JWKS endpoint
- **Rate limiting:** Redis-backed token bucket — per client ID (authenticated) or IP (unauthenticated)
- **Idempotency:** Redis-backed idempotency key store — 24h TTL, returns cached response on duplicate key
- **Service discovery:** Environment-variable-based (Kubernetes service DNS or static mapping for MVP)
- **Routing:** Path-prefix-based routing (`/v1/orders/*` → Order Service, `/v1/catalog/*` → Catalog Service)

## Consequences

- **Gain:** Full control over middleware — auth, rate limiting, idempotency, and observability are implemented as
  Express middleware, easy to debug, test, and extend.
- **Gain:** Simple deployment — a single Node.js process, deployable via Docker + Kubernetes without additional
  infrastructure.
- **Lose:** No built-in service discovery — must manage routing tables manually (env vars, config maps, or a lightweight
  registry) and update on service topology changes.

## Alternatives Considered

- **Kong:** Operational overhead (Cassandra/PostgreSQL, control plane vs data plane), Lua plugin model is a different
  language from the team's TypeScript stack.
- **Envoy:** Steep learning curve, configured via static config or xDS protocol (C++ core, JSON/YAML/Proto config),
  overkill for current routing needs.
- **AWS API Gateway:** Cloud lock-in, cost scales with request volume, limited middleware customization compared to a
  custom implementation.
