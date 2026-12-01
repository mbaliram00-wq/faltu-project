# ADR-043: Single-Language MVP (TypeScript)

**Status:** Accepted **Date:** 2026-07-21 **Author:** Architecture Team

## Context

The pre-existing architecture (ADRs 013, 034, 042) specifies four languages across 25 services: TypeScript (most services), Go (dispatch, logistics, delivery-matching, dynamic-pricing, location-ingestion), Rust (payment, state-machine, fraud, moderation, payout), and Python/ONNX (recommendations, ML inference).

For a greenfield project with zero application code and a small team, this creates:
- **4 language runtimes** in CI/CD (Node, Go, Rust, Python) — each with distinct build caching, test frameworks, and lint setups
- **4 hiring pipelines** — each language requires separate expertise
- **4 deployment strategies** — Go static binary, Rust binary, Python with ONNX runtime, Node.js — different container images, health checks, and debugging tools
- **Cross-language FFI complexity** — the State Machine crate needs FFI bindings for non-Rust services; the PaymentProvider trait needs a type-erased bridge

The delivery equation (`Max(Assignment + First Mile, Prep Time) + Last Mile`) and state machine design are language-independent — they work identically in TypeScript.

## Decision

All Stage 1 (MVP) services ship in **TypeScript on Node.js 26 LTS**. Language migration to Go, Rust, or Python is deferred to Stage 2+ and gated behind measured extraction thresholds:

| Target Language | Service | Extraction Trigger | Current TypeScript Package |
|---|---|---|---|
| Go | Dispatch, Logistics, Delivery Matching, Dynamic Pricing, Location Ingestion | p99 latency > 200ms AND GC pause > 5% of wall time | `@faltu/modules/dispatch`, `@faltu/modules/logistics` etc. |
| Rust | Payment, State Machine, Fraud, Moderation, Payout | p99 latency > 200ms OR CPU-bound loop > 100ms/p99 | `@faltu/modules/payment`, `@faltu/modules/state-machine` etc. |
| Python/ONNX | Recommendations, Embedding Service | Model inference latency > 200ms OR memory > 512MB | Sidecar process called via gRPC |

The extraction pathway is preserved: each service is already a separate npm package (`packages/modules/{service}/`) with the standard 5-file layering pattern. Extraction to a new language means creating `apps/backend/{service}/` with the target language, implementing the same interface. The TypeScript module is archived, not deleted — it serves as the reference implementation.

```typescript
// The PaymentProvider interface that exists today — works in TS, translates to Rust trait
interface PaymentProvider {
  createCheckout(amount: Paisa, metadata: Record<string, string>): Promise<CheckoutSession>;
  verifyWebhook(payload: Buffer, signature: string): Promise<WebhookEvent>;
  processRefund(transactionId: string, amount: Paisa): Promise<RefundResult>;
  health(): Promise<ProviderHealth>;
}
```

## Consequences

### Positive
- Single CI pipeline (Node.js 26), single test framework (Vitest), single build tool (pnpm + esbuild)
- Team can move between any service without language context-switch
- Faster iteration — no cross-language compilation during development
- The modular monolith layout means extraction cost is minimal: move a package directory, add an Express server.ts

### Negative
- TypeScript has higher per-request overhead than Rust/Go for CPU-bound work — accept this for Stage 1 volume (10K concurrent users)
- Payment service in TS cannot use the Rust `PaymentProvider` trait — use a TS interface with Zod schemas instead (equivalent type safety)
- State machine validation in TS lacks the formal verification a Rust crate would provide — compensate with exhaustive Vitest test suites covering all 306 transition paths

### Neutral
- Service extraction becomes a deliberate investment decision backed by metrics, not an architectural bet
- The ADR-013 layering pattern (validators/repository/service/routes/server) is unchanged — only the implementation language changes post-extraction
- Multi-language CI infrastructure is deferred, not eliminated

## Alternatives Considered

| Alternative | Reason for Rejection |
|---|---|
| Go for all high-throughput services | Team efficiency loss — most engineers are TS-capable; Go requires dedicated hiring |
| Rust for all financial services | Overkill for Stage 1 volume; TS with Zod + exhaustive tests provides equivalent correctness at this scale |
| Python for ML services as separate deployment | Accepted in modified form: ML runs as a sidecar process (not a service), called via gRPC from the monolith |
| Ship all 4 languages from day 1 | 4× CI complexity, 4× hiring burden, cross-language debugging overhead — unjustified for 0 orders/day |
