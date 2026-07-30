# ADR-018: App-Layer Patterns First; Defer Service Mesh to Stage 3

**Status:** Accepted — Deferred **Date:** 2026-07-17 (amended 2026-07-20)

## Context

As the service footprint grows, the platform needs traffic management, observability, fault injection (chaos engineering), and multi-domain isolation. A service mesh (Kuma/Istio/Linkerd) adds significant operational complexity suitable only when scaling past ~20 services.

## Decision

**Do not adopt a service mesh in Stage 1-2.** Use app-layer patterns instead:

| Concern | App-Layer Pattern | Mesh Alternative (Stage 3+) |
|---|---|---|
| Traffic management | Express reverse proxy + round-robin DNS | Kuma multi-mesh |
| Fault injection | opossum circuit breaker + nock mock layer in tests | Kuma HTTP 503 injection |
| mTLS | GCP VPC firewall + service account tokens (Stage 2) | Kuma built-in mTLS |
| Observability | OpenTelemetry + Prometheus client per service | Kuma + Prometheus |

If the team grows past 20 services and multi-domain isolation becomes necessary, evaluate Kuma vs Istio at that point.

## Consequences

- **Gain:** No mesh operational overhead in MVP. Same reliability guarantees from app-layer patterns. Faster debugging (no sidecar to trace through).
- **Lose:** No built-in fault injection for chaos engineering (must inject at the HTTP client layer). No automatic mTLS between services until Stage 2+.
- **Avoided:** Premature infrastructure complexity. Team can focus on product logic, not mesh configuration.
