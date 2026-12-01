# ADR-042: TypeScript/Express as Foundational Runtime

**Status:** Accepted (Updated 2026-07-22) **Date:** 2026-07-20 **Author:** Architecture Team
**Cross-reference:** [ADR-034](034-microservice-decomposition.md), [ADR-015](015-modular-monolith-first.md), [BACKEND_CANONICAL.md](../BACKEND_CANONICAL.md)

## Context

The architecture defines ~30 target services across 3 domains, with target languages spanning TypeScript, Go, and Rust. Stage 1 ships all domain modules in a single TypeScript monolith (see ADR-043). While every other major technology choice has an ADR (PostgreSQL: ADR-031, Redpanda: ADR-030, ScyllaDB: ADR-022), the foundational decision of which language/runtime to start with was never formally documented. This creates two problems:

1. **No documented rationale** for why TypeScript/Express is the default — new team members don't know whether this was a deliberate choice or a default.
2. **No extraction criteria** for migrating services to Go or Rust — each service's migration is decided ad-hoc rather than against measured thresholds.

**Constraints:**
- Frontend is already TypeScript (Expo/React Native) — sharing types and utilities reduces overhead.
- MVP needs fast iteration: the team needs to ship working code, not optimize for theoretical peak throughput.
- Financial integrity (Payment, Payout) and latency-sensitive paths (Dispatch, Location) genuinely benefit from Go/Rust.
- A 3-person SRE team cannot operate 4 runtimes in production at launch.

## Decision

**TypeScript 7 (strict mode; TS 6 API via `@typescript/typescript6` for tooling compat) on Node.js 26 LTS with Express is the default runtime for all services at Stage 1 (MVP).**

```typescript
// Canonical service bootstrap pattern
import express from 'express';
import { createServer } from './server';

const app = createServer(); // Express app with middleware chain
app.listen(process.env.PORT ?? 3000);
```

Services migrate to Go or Rust **only** when measured thresholds are crossed:

| Language | When to Migrate | Candidates | Earliest Stage |
|---|---|---|---|
| **Go** | Service requires > 500 concurrent goroutine-like operations, or p99 latency < 50ms on CPU-bound path | Dispatch (:3007), Logistics (:3003), Delivery Matching (:3017), Location Ingestion (:3013) | Stage 2 |
| **Rust** | Service is on the financial-critical path AND requires zero-cost abstraction, or needs FFI for safety-critical state machine | Payment (:3004), Payout (:3008), State Machine (:3024), Fraud Detection (:3023) | Stage 3 |
| **Python** | ML inference serving (ONNX runtime) | Recommendations (:3020), ML model serving | Stage 3 |

The service interface (routes, validators, service layer) is stable across languages — the 5-file layering pattern from ADR-013 abstracts the implementation language.

## Consequences

### Positive
- Fastest path to working code — frontend developers can contribute to backend services without context-switching.
- Shared types (`@faltu/types`), validation (`Zod`), and utilities work across the entire stack.
- Single Node.js runtime for the entire MVP reduces CI/CD complexity, build tooling, and SRE cognitive load.
- Express is the most well-understood Node.js framework — no team training needed.

### Negative
- Node.js single-threaded event loop means CPU-bound paths (ETA computation, scoring) can block the event loop and cause p99 latency spikes.
- TypeScript type system cannot enforce the same compile-time guarantees as Rust's ownership model — the Rust state machine (:3024) exists precisely because TypeScript cannot prove transition correctness at compile time.
- Go/Rust migration is a non-trivial rewrite — the extraction thresholds must be monitored, not assumed.

### Neutral
- Services that remain in TypeScript long-term (Catalog, Cart, Notification, User) are read-heavy or I/O-bound — Node.js is well-suited for these.
- The `@faltu/event-bus` and `@faltu/resilience` packages abstract Redpanda and circuit-breaker concerns — language migration is isolated to the service itself.

## Alternatives Considered

| Alternative | Reason for Rejection |
|---|---|
| **Go for everything** | Smallest ecosystem for rapid prototyping. Slower iteration cycle. Team must learn Go before shipping. |
| **Rust for everything** | Slowest iteration. Compile times kill the fast-feedback loop critical for a greenfield project. |
| **Java/Spring Boot** | JVM overhead (memory, startup time) is unnecessary for I/O-bound services. Not aligned with frontend. |
| **Python for everything** | GIL limits concurrency. ASGI (FastAPI) ecosystem is less mature than Express for the patterns we need. |

## Migration Plan

1. **Stage 1 — MVP:** All 12 core services in TypeScript/Express. No polyglot deployment.
2. **Stage 2 — Growth:** Extract Dispatch, Logistics, Delivery Matching, Location Ingestion to Go **if** the latency threshold (p99 > 200ms on CPU-bound path) is crossed. Otherwise, stay on TypeScript.
3. **Stage 3 — Scale:** Extract Payment, Payout, State Machine, Fraud Detection to Rust **if** the financial-integrity benefit justifies the rewrite cost. Otherwise, add Rust only for the state machine via FFI.
4. **Stage 4 — Next Gen:** Python for ML inference serving (ONNX). All other services remain in their migrated language.

## Reference

- [ADR-013: Service Layering Pattern](013-service-layering-pattern.md)
- [ADR-015: Modular Monolith First](015-modular-monolith-first.md)
- [ADR-034: 25-Service Microservice Decomposition](034-microservice-decomposition.md)
- [BACKEND_CANONICAL.md: Canonical backend layout](../BACKEND_CANONICAL.md)
