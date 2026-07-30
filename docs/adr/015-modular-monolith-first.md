# ADR-015: Modular Monolith First — Extract on Measured Thresholds

**Status:** Accepted **Date:** 2026-07-17

## Context

The architecture's target state defines ~30 microservices across 3 domains. Implementing all from day one creates: operational overhead (25+ Docker images, deployment pipelines, monitoring dashboards), debugging complexity (distributed tracing across 25+ hops), and development friction (every cross-service change requires coordinated deploys).

## Decision

Ship Stage 1 as a **modular monolith** at `apps/backend/monolith/` with 8 domain modules in `packages/modules/*/`. Each module maintains the 5-file layering pattern (`types.ts`, `validators.ts`, `repository.ts`, `service.ts`, `routes.ts`) and runs in a single Express process. Extract a module into its own service only when measured thresholds are hit:

| Threshold        | Metric                                                         | Action                                 |
| ---------------- | -------------------------------------------------------------- | -------------------------------------- |
| Latency          | Module causes p99 > 200ms for unrelated paths                  | Extract to isolate resource contention |
| Cache pressure   | Module's cache invalidation rate > 100/s affects other modules | Extract to separate cache pool         |
| Queue depth      | Module's event backlog > 100K messages                         | Extract to scale independently         |
| Team autonomy    | Two teams need independent deploys for same module             | Extract to separate deploy pipeline    |
| Resource profile | Module needs different CPU/memory scaling                      | Extract to independent resource pool   |

## Consequences

- **Gain:** Faster development velocity in early stages. Single-process debugging. No distributed tracing overhead until extraction is actually needed. All ~30 target services remain in the extraction backlog — extraction is planned, not accidental.
- **Lose:** Deployment isolation requires extra engineering when extraction triggers are hit. Monolith scaling is binary (scale all or nothing) until first extraction.
- **Pattern sources:** Swiggy's evolution (monolith → 130+ services), DoorDash's monolith decomposition, 2026 CNCF survey showing 42% of orgs consolidating microservices back into modular monoliths.
