# Language Stack Strategy — Future-Proofing WerOne (2026–2029)

**Last Updated:** 2026-07-18 **Status:** Final

---

## Executive Summary

WerOne's current stack (Node 20 + Express + TypeScript, Expo/React Native) is well-positioned for 2026 but must evolve
across five axes over the next 3 years:

| Axis                                                                       | Impact                                                             | Urgency   |
| -------------------------------------------------------------------------- | ------------------------------------------------------------------ | --------- |
| **Runtime: Node 20 → Node 24 LTS + TypeScript 7**                          | 10x type-check speed, no build step, lower CI costs                | Immediate |
| **Type system: TS 7 branded types, `using` declarations, subpath imports** | Safer resource management, nominal typing, structured concurrency  | Immediate |
| **Hot-path: TypeScript → Go for latency-critical services**                | Sub-millisecond assignment, deterministic GC pause, 10x throughput | Stage 2   |
| **Safety-critical: TypeScript → Rust for regulated services**              | Memory safety compliance (NSA/CISA), zero-cost abstractions        | Stage 3   |
| **Polyglot interop: WASM Component Model (WASI 0.3+)**                     | Isolate polyglot execution, edge compute, plugin sandbox           | Stage 3   |

---

## 1. Runtime: Node.js 24 LTS + TypeScript 7

### Why Now

**Node.js 24** (current LTS as of March 2026) ships stable native TypeScript type stripping via the `amaro` module.
`.ts` files execute directly — no `ts-node`, no `tsc` build step, no `SWC`. TypeScript 7.0 (codename "Project Corsa")
shipped stable on July 8, 2026 — a Go-native compiler delivering 10x faster type-checking on large codebases.

### Benchmarks (Microsoft-published, production codebases)

| Codebase                 | TS 6 tsc | TS 7 tsgo | Speedup   |
| ------------------------ | -------- | --------- | --------- |
| VS Code (1.5M LOC)       | 77.8 s   | 7.5 s     | 10.4×     |
| Sentry                   | 133 s    | 16 s      | 8.3×      |
| Editor startup (VS Code) | 9.6 s    | 1.2 s     | 8×        |
| Memory usage (Typical)   | 68 MB    | 23 MB     | 2.9× less |

### What This Means for WerOne

- **CI costs drop dramatically**: `pnpm eco gate` (typecheck + lint + test + build) time reduced from ~3 min to ~30 s
- **No build step for development**: `node server.ts` directly, native `.ts` execution
- **Keep `tsc`/`tsgo` for CI type-checking only** — not for transpilation
- **Migration cost is near-zero**: TS 7 is a port, not a rewrite — 99.6% test suite parity, same semantics, same
  diagnostics

### Migration Path

| Step | Action                                            | Risk                                             |
| ---- | ------------------------------------------------- | ------------------------------------------------ |
| 1    | Upgrade Node 20 → Node 24 LTS                     | Low — semver API compatible                      |
| 2    | Enable `--experimental-strip-types` per service   | Low — removes need for ts-node                   |
| 3    | Replace enum → `as const` unions                  | Medium — enum emit is unsupported by strip-types |
| 4    | Add `type` keyword to type-only imports           | Low — `verbatimModuleSyntax` enforces this       |
| 5    | Install `typescript@rc` (TS 7) for CI typecheck   | Low — parallel with existing tsc                 |
| 6    | Replace `tsc --noEmit` with `tsgo --noEmit` in CI | Low — same exit codes, 10× faster                |

### Risks

- **JSX unsupported** by Node's type stripper — keep tsc for the mobile apps (Expo/React Native)
- **`path` aliases** unsupported — migrate to Node subpath imports (`#imports` in package.json)
- **`enum` migration** is mechanical but touches all 25 services

---

## 2. Type System Evolution

### Branded Types (Nominal Typing)

TypeScript uses structural typing — any object with matching shape is assignable. For q-commerce this creates risk:

```typescript
// BEFORE — structural: both are just strings, easily confused
function assignRider(orderId: string, riderId: string): void;

// AFTER — branded: compiler prevents argument swapping
type OrderId = string & { readonly __brand: 'OrderId' };
type RiderId = string & { readonly __brand: 'RiderId' };
function assignRider(orderId: OrderId, riderId: RiderId): void;
```

**Apply to**: `OrderId`, `RiderId`, `StoreId`, `ProductId`, `TransactionId`, `PayoutId` — all 20+ ID types across the
system. Catches argument-ordering bugs at compile time.

### Subpath Imports

Node.js `package.json` `#imports` give aliased, encapsulated internal modules without bundler path mapping:

```json
{
  "imports": {
    "#services/*": "./src/services/*.ts",
    "#repositories/*": "./src/repositories/*.ts",
    "#types/*": "./src/types/*.ts"
  }
}
```

Replace current `tsconfig paths` + tsc resolution with native Node subpath imports. Works with Node 24's native type
stripper — no build step needed.

### `using` Declarations (Explicit Resource Management)

Stabilized in TS 5.2, now supported natively in Node 24. Critical for WerOne's resource-heavy services:

```typescript
// Database connections — auto-release
async function processOrder(orderId: OrderId) {
  await using db = await pool.connect();
  await using redis = await redisPool.getClient();
  // ... work ...
} // db.release() and redisPool.release() called automatically, even on throw

// Redis locks — auto-release on scope exit
async function slotContention(slotId: string) {
  await using lock = await redis.acquireLock(`slot:${slotId}`, { ttl: 5000 });
  if (!lock) throw new Error('Slot locked');
  // CRITICAL SECTION — lock auto-released when scope exits
}

// File handles, HTTP connections, Temporal activity context cleanup
```

**Apply to**: Redis lock acquisition, DB connection pools, file I/O in services, Temporal activity cleanup, HTTP client
connection lifecycle.

### Parallel Execution Control (TS 7)

```bash
npx tsgo --checkers 8   # 8 parallel type-checker goroutines
npx tsgo --builders 4    # 4 parallel emit workers
```

WerOne's 25-service monorepo benefits from configurable parallelism in CI.

---

## 3. Hot-Path Tier: Go for Latency-Critical Services

### Why Go

The Delivery Time Equation drives this decision:

```
Delivery Time = Max(Assignment Delay + First Mile, Prep Time) + Last Mile
```

Three services directly impact the SLA equation at sub-second scale:

| Service                        | Current           | Go Potential    | Why                                                                         |
| ------------------------------ | ----------------- | --------------- | --------------------------------------------------------------------------- |
| **Delivery Matching** (:3017)  | Node 20 + Express | 3-5× throughput | Assignment loop iterates 10K+ riders per order, multiple scoring dimensions |
| **Location Ingestion** (:3013) | Node 20           | 10× throughput  | 10,000 writes/5s = 2,000 req/s — Go's goroutine-per-connection model excels |
| **Dispatch** (:3007)           | Node 20 + Express | 3-5× throughput | Real-time fleet telemetry, demand clustering, surge detection               |

### Go Advantages for Hot-Path

- **Goroutines**: 2,000 req/s rider location ingestion maps to exactly 2,000 goroutines — 4 KB stack each, ~8 MB total
- **GC predictability**: Go's concurrent GC guarantees sub-500µs pause times — critical for assignment latency
- **Single binary deployment**: No Node image, no JVM, no interpreter — ~15 MB binary
- **Compile-time checks**: No runtime type errors — catches nil pointer at build, not at 10 PM Saturday

### Migration Pattern (Delivery Matching Example)

```go
// New: delivery-matching/*.go in apps/backend/delivery-matching-go/
// Old: apps/backend/delivery-matching/src/*.ts (deleted after migration)

// Delivery Matching Service — Go rewrite
package main

type RiderScore struct {
    RiderID   string  `json:"rider_id"`
    Score     float64 `json:"score"`
    Proximity float64 `json:"proximity"`
    ETA       int     `json:"eta_s"`
}

func (s *Service) ScoreRiders(ctx context.Context, order Order, candidates []Rider) []RiderScore {
    g, ctx := errgroup.WithContext(ctx)
    scores := make([]RiderScore, len(candidates))
    for i, rider := range candidates {
        i, rider := i, rider // goroutine-safe capture
        g.Go(func() error {
            scores[i] = s.scoreOne(ctx, order, rider)
            return nil
        })
    }
    g.Wait()
    sort.Slice(scores, func(i, j int) bool {
        return scores[i].Score > scores[j].Score
    })
    return scores
}
```

### Communication Pattern

Go services communicate with the TS ecosystem via:

- **HTTP/gRPC** through API Gateway — no change to other services
- **Redpanda** events — Go SDK for Kafka/Redpanda is production-grade
- **Shared Redis** — Go `redis.Client` reads/writes same keys as TS services

### Selection Criteria

A service is a candidate for Go migration when it meets **any** of:

1. Hot-path throughput > 1,000 req/s
2. Latency SLA < 50 ms p99
3. CPU-bound computation (scoring, clustering, ML inference pre-processing)
4. Per-request fan-out > 100 downstream checks

---

## 4. Safety-Critical Tier: Rust for Regulated Services

### Why Rust

The NSA/CISA joint guidance "Memory Safe Languages" (June 2025) and the White House "Back to the Building Blocks" report
(2024) mandate memory-safe languages for critical infrastructure. 66-75% of all CVEs stem from memory safety bugs.
Regulated services (payment, fraud, identity) face increasing compliance pressure.

| Service                     | Risk Category                | Memory Safety Required | Timeline |
| --------------------------- | ---------------------------- | ---------------------- | -------- |
| **Payment** (:3004)         | Financial integrity, PCI DSS | Yes                    | Stage 3  |
| **Fraud Detection** (:3023) | Financial loss prevention    | Yes                    | Stage 3  |
| **Payout** (:3008)          | Financial settlement         | Yes                    | Stage 4  |
| **State Machine** (:3024)   | Order integrity              | Moderate               | Stage 4  |

### Rust Advantages for Safety-Critical

- **Zero-cost abstractions**: No GC pause — deterministic latency for payment transactions
- **Borrow checker**: Prevents data races at compile time — critical for concurrent financial operations
- **No null/undefined**: `Option<T>` and `Result<T, E>` replace `null` — eliminates entire class of production bugs
- **FFI-ready**: Direct C ABI interop for cryptographic operations, hardware security modules
- **Memory safety**: Eliminates 66-75% of CVE vectors at the language level

### Migration Pattern (Payment Validation Example)

```rust
// New: apps/backend/payment-rs/src/validator.rs
// Old: apps/backend/payment/src/validators.ts (deleted after migration)

#[derive(Debug)]
pub struct PaymentValidation {
    pub amount: Paisa,         // Wrapper type — can't confuse ₹ and ₿
    pub merchant_id: MerchantId,
    pub idempotency_key: IdempotencyKey,
}

impl PaymentValidation {
    pub fn validate(&self) -> Result<ValidatedPayment, PaymentError> {
        // Compiler guarantees no null pointer, no use-after-free
        // Every error path is explicit via Result
        if self.amount.is_zero() {
            return Err(PaymentError::InvalidAmount);
        }
        Ok(ValidatedPayment {
            inner: self.clone(),
            validated_at: Utc::now(),
        })
    }
}
```

### When NOT to Use Rust

- Rapid-iteration discovery services (Catalog, Recommendations)
- CRUD-heavy services (User, Cart, Ratings & Reviews)
- Services with high churn in business logic (Dynamic Pricing, Promotions)
- Mobile app code (Expo/React Native is the right choice)

---

## 5. Polyglot Interop: WASM Component Model

### Why WASM

WASI 0.3.0 (released June 11, 2026) brings native async I/O with `future<T>` and `stream<T>` to the WebAssembly
Component Model. The Component Model enables language-agnostic module composition with near-zero overhead.

| Property         | Docker Container | WASM Component           |
| ---------------- | ---------------- | ------------------------ |
| Image size       | 150-500 MB       | 1-5 MB                   |
| Cold start       | 1-3 s            | 10-50 ms                 |
| Memory overhead  | 50-200 MB        | 5-20 MB                  |
| Instance density | ~100/core        | ~5,000/core              |
| Isolation        | cgroups/seccomp  | Capability-based sandbox |

### WerOne Use Cases

| Use Case                                    | Language     | Why WASM                               |
| ------------------------------------------- | ------------ | -------------------------------------- |
| **ML inference** (Fraud Scoring)            | Rust → WASM  | Hot-path, sandboxed, no cold start hit |
| **Pricing engine** (Dynamic Pricing)        | Go → WASM    | CPU-bound, deterministic, composable   |
| **Content moderation**                      | Rust → WASM  | Sandboxed text/image processing        |
| **Plugin system** (Partner apps)            | Any → WASM   | Third-party code execution sandbox     |
| **Edge functions** (API Gateway middleware) | JS/TS → WASM | 330+ edge locations, sub-ms cold start |

### Timeline

| Phase       | WASI Version                      | What                                 | When    |
| ----------- | --------------------------------- | ------------------------------------ | ------- |
| Evaluate    | 0.2                               | Prototype one non-critical component | Stage 2 |
| Adopt       | 0.3                               | Edge functions, plugin sandbox       | Stage 3 |
| Standardize | 1.0 (target late 2026/early 2027) | Production hot-path components       | Stage 4 |

---

## 6. AI-Native DX Impact

### 2026 Landscape

| Tool           | Users/Revenue         | Best For                                             |
| -------------- | --------------------- | ---------------------------------------------------- |
| GitHub Copilot | 1.8M paid subscribers | Inline completions, broad language support           |
| Cursor         | $500M ARR             | AI-first IDE, multi-file refactoring, codebase-aware |
| Claude Code    | Terminal-first        | Autonomous task execution, architectural changes     |

### Impact on WerOne's Language Decisions

- **TypeScript benefits most** from AI assistants — richer type annotations give AI more context for accurate generation
- **Cursor's codebase-aware diff** reduces migration risk for TS 7 upgrade — can automate enum → `as const`
  transformation
- **Claude Code** for architectural refactoring (Go service extraction, Rust module scaffolding)
- **AI-assisted migration** reduces the risk of Go/Rust migrations — AI generates idiomatic translations from existing
  TS code

### Productivity Data

- GitHub research: developers using AI assistants complete tasks **55% faster**
- Teams using Cursor report **20% more PRs merged weekly** with maintained code quality
- 50% of Fortune 500 companies now use AI coding tools (2026)

---

## 7. Phased Migration Roadmap

### Stage 1 — TS Modernization (Immediate, 2026 Q3)

**Theme**: Extract maximum value from the existing stack before introducing new runtimes.

| Task                                           | Effort    | Impact                               | Verification                           |
| ---------------------------------------------- | --------- | ------------------------------------ | -------------------------------------- |
| Node 20 → Node 24 LTS                          | 1 sprint  | 0% (infrastructure)                  | All tests pass                         |
| TS 7 RC → Stable for CI type-checking          | 2 days    | 10× faster typecheck                 | `pnpm eco gate` time                   |
| Enable `--experimental-strip-types`            | 1 sprint  | No build step for dev                | Dev startup time                       |
| Migrate enum → `as const` unions               | 2 sprints | Runtime compatibility                | No `ERR_UNSUPPORTED_TYPESCRIPT_SYNTAX` |
| Subpath imports → replace tsconfig paths       | 1 sprint  | Decouple from bundler                | `node server.ts` works                 |
| Branded types for all entity IDs               | 1 sprint  | Compile-time safety for ID arguments | TypeScript compile check               |
| `using` declarations for DB/Redis/lock cleanup | Ongoing   | Structured concurrency               | No resource leaks                      |

### Stage 2 — Go Hot-Path Extraction (2026 Q4)

**Theme**: Extract latency-critical services to Go for sub-50ms p99 SLA targets.

| Task                                      | Effort    | Impact                             |
| ----------------------------------------- | --------- | ---------------------------------- |
| Delivery Matching Go rewrite              | 3 sprints | Assignment < 30 s p99 (was < 60 s) |
| Location Ingestion Go rewrite             | 2 sprints | 10K writes/s at < 10 ms p99        |
| Dispatch (fleet telemetry) Go rewrite     | 3 sprints | Real-time clustering at scale      |
| Go SDK for shared Redis/Redpanda patterns | 1 sprint  | Cross-language consistency         |
| CI/CD for Go services                     | 1 sprint  | Build, test, deploy pipeline       |

### Stage 3 — Rust for Safety-Critical + WASM Pilot (2027 H1)

**Theme**: Address memory safety compliance and evaluate polyglot execution.

| Task                                            | Effort    | Impact                                        |
| ----------------------------------------------- | --------- | --------------------------------------------- |
| Payment validation Rust rewrite                 | 3 sprints | PCI DSS compliance, zero memory safety CVEs   |
| Fraud Detection scoring module Rust             | 3 sprints | Deterministic latency, sandboxed ML inference |
| WASI 0.3 prototype (one non-critical component) | 2 sprints | Cold start data for production decision       |
| Go + Rust shared library patterns               | 1 sprint  | Cross-language FFI conventions                |

### Stage 4 — WASM Production + Payout Rust (2027 H2)

**Theme**: Productionize polyglot architecture.

| Task                                           | Effort    | Impact                             |
| ---------------------------------------------- | --------- | ---------------------------------- |
| WASM edge functions for API Gateway middleware | 2 sprints | Sub-ms cold start for auth/routing |
| Payout settlement Rust rewrite                 | 2 sprints | Financial integrity guarantee      |
| WASM plugin sandbox for partner apps           | 3 sprints | Safe third-party code execution    |
| Retire Node.js from all hot-path services      | 1 sprint  | Uniform Go/Rust on hot path        |

### Stage 5 — Full Maturity (2028+)

**Theme**: All new services choose the optimal language by profile. TS remains dominant for Discovery domain and mobile
apps. Go owns all hot-path fulfilment services. Rust owns financial and safety-critical services. WASM provides the
polyglot glue layer.

---

## 8. Language Selection Decision Tree

```
Is the service on the hot path (>1000 req/s)?
├── YES → Is CPU-bound or fan-out >100?
│   ├── YES → Go
│   └── NO → TypeScript (Node 24 + TS 7)
└── NO → Is it safety-critical (payment, fraud, identity)?
    ├── YES → Rust (memory safety mandate compliance)
    └── NO → Is it a Discovery domain (CRUD-heavy, high change churn)?
        ├── YES → TypeScript (fast iteration, AI-optimized)
        └── NO → TypeScript (default, migrate if profiling shows need)
```

---

## 9. Service Classification (All 25 Services)

Updated with cross-referenced SLA tiers, throughput estimates, CPU-bound classification, and data stores from
`ARCHITECTURE.md` and `SLA_SLO.md`. Decision tree applied per service (see §8).

### Legend

| Column        | Source                                                                                 |
| ------------- | -------------------------------------------------------------------------------------- |
| req/s         | Capacity Planning table (ARCHITECTURE.md §Capacity Planning)                           |
| SLA Tier      | 1 = on hot path, <200ms p99 API; 2 = discovery / moderate; 3 = async / batch           |
| CPU-bound?    | Does the service do per-request scoring, clustering, ML inference, or fan-out >100?    |
| Decision Path | Walk of the §8 decision tree: hot-path? → CPU/fan-out? → safety-critical? → discovery? |

### Core Order Fulfilment (12 services)

| Service            | Port | Data Stores               | Est. req/s          | SLA Tier | CPU-bound?            | Safety-critical?      | Decision Path                                | Language   | Stage   | Justification                                                                                                                                                                     |
| ------------------ | ---- | ------------------------- | ------------------- | -------- | --------------------- | --------------------- | -------------------------------------------- | ---------- | ------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Order              | 3002 | PostgreSQL, Redpanda      | 500                 | 1        | No                    | No                    | Hot → Not CPU/fan-out → TS                   | TypeScript | Current | I/O-bound state machine. 500 req/s well within Node 24 + TS 7 capacity. No per-request computation.                                                                               |
| Payment            | 3004 | PostgreSQL                | 250                 | 1        | No                    | Yes (PCI DSS)         | Not hot → Safety-critical → Rust             | Rust       | Stage 3 | PCI DSS scope. NSA/CISA memory safety mandate for financial infrastructure. Multi-PSP idempotency logic benefits from borrow checker.                                             |
| Dispatch           | 3007 | PostgreSQL, Redis         | Moderate (30s tick) | 1        | Yes (clustering)      | No                    | Hot → CPU-bound → Go                         | Go         | Stage 2 | Demand clustering, surge detection, Eagle Eye aggregation. CPU-bound per tick: iterates orders × zones. Go goroutines for concurrent clustering.                                  |
| Logistics          | 3003 | ScyllaDB, Redis           | 300                 | 1        | Yes (ETA ensemble)    | No                    | Hot → CPU-bound → Go                         | Go         | Stage 2 | ETA via WeightedEnsemble: historical + live traffic + ML. Fan-out to 3 model backends per request. Go goroutines match the fan-out pattern perfectly.                             |
| Picker             | 3011 | PostgreSQL, Redis         | 100                 | 1        | No                    | No                    | Hot → Not CPU/fan-out → TS                   | TypeScript | Current | Slot contention (Redis lock), picklist generation (sorted walk). I/O dominated. No CPU-bound computation.                                                                         |
| Inventory          | 3012 | PostgreSQL, Redis         | 200                 | 1        | No                    | No                    | Hot → Not CPU/fan-out → TS                   | TypeScript | Current | Redis DECR hot-path is network I/O, not CPU. Soft reservation TTL management is event-driven.                                                                                     |
| Payout             | 3008 | PostgreSQL                | 50 (batch)          | 2        | No                    | Yes (financial)       | Not hot → Safety-critical → Rust             | Rust       | Stage 4 | Weekly batch settlement. Financial integrity. Idempotent job processing. Rust prevents data races in concurrent batch processing.                                                 |
| Notification       | 3005 | PostgreSQL, Redpanda      | 1,000 (async)       | 1        | No                    | No                    | Hot → Not CPU/fan-out → TS                   | TypeScript | Current | Fire-and-forget from event bus. I/O-bound push provider calls. High throughput but async — Node's event loop excels.                                                              |
| Delivery Matching  | 3017 | Redis, PostgreSQL         | 300                 | 1        | Yes (scoring fan-out) | No                    | Hot → CPU-bound → Go                         | Go         | Stage 2 | Multi-factor scoring across 10K+ riders per assignment. Fan-out = rider count. Go errgroup parallel scoring directly maps to §3 migration pattern.                                |
| Location Ingestion | 3013 | Redis, Redpanda, ScyllaDB | 2,000 writes/s      | 1        | No                    | No                    | Hot (2,000 req/s) → Not CPU-bound → Go       | Go         | Stage 2 | 2,000 req/s exceeds ">1,000 req/s" threshold. Goroutine-per-connection model at 4 KB each = ~8 MB total. Go's GC handles write-heavy load.                                        |
| Fraud Detection    | 3023 | PostgreSQL, Redis, ML     | 100                 | 1        | Yes (ML scoring)      | Yes (financial loss)  | Not hot (100 req/s) → Safety-critical → Rust | Rust       | Stage 3 | 3-tier detection (rules→ML→LLM) within 200ms. Rust zero-cost abstractions guarantee deterministic latency. Memory safety for financial fraud data. WASM sandbox for ML inference. |
| State Machine      | 3024 | PostgreSQL                | Moderate            | 1        | No                    | Yes (order integrity) | Not hot → Safety-critical → Rust             | Rust       | Stage 4 | Formal directed graph for order/saga transitions. Every transition audited. Rust's `enum` + pattern matching models state machines naturally. No runtime state errors.            |

### Discovery Domain (11 services)

| Service           | Port | Data Stores            | Est. req/s  | SLA Tier | CPU-bound?         | Safety-critical? | Decision Path                                 | Language             | Stage   | Justification                                                                                                                                                |
| ----------------- | ---- | ---------------------- | ----------- | -------- | ------------------ | ---------------- | --------------------------------------------- | -------------------- | ------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Catalog           | 3001 | PostgreSQL, Redis      | 500 (reads) | 2        | No                 | No               | Not hot → Not safety → Discovery/CRUD → TS    | TypeScript           | Current | Read-heavy, write-light CRUD. High change churn (Partner menu updates). Fast iteration matters more than raw throughput.                                     |
| Search            | 3010 | Typesense (external)   | 2,500       | 2        | —                  | No               | External service (Typesense Rust binary)      | External (Typesense) | Current | No service code to write. Typesense single Rust binary delivers <50ms p95 natively. WerOne only writes search orchestration (thin TS layer).                 |
| Serviceability    | 3018 | Redis (GeoHash)        | 100         | 1        | No                 | No               | Hot (on checkout path) → Not CPU/fan-out → TS | TypeScript           | Current | O(1) in-memory GeoHash lookup. Zero CPU per request. Hot reloaded on topology changes. Node's I/O is sufficient for this trivial operation.                  |
| User              | 3014 | PostgreSQL, Redis      | 500         | 2        | No                 | No               | Not hot → Not safety → Discovery/CRUD → TS    | TypeScript           | Current | CRUD-heavy: profiles, addresses, preferences. OAuth 2.0 auth. High business logic churn. TS ecosystem has best auth library support.                         |
| Cart              | 3019 | Redis, PostgreSQL      | 100         | 2        | No                 | No               | Not hot → Not safety → Discovery/CRUD → TS    | TypeScript           | Current | TTL-bound CRUD. Stock validation at checkout (I/O call to Inventory). No per-request computation.                                                            |
| Recommendations   | 3020 | PostgreSQL, ML model   | 50          | 2        | Yes (ML inference) | No               | Not hot → Not safety → Not Discovery → Python | Python (ONNX)        | Current | ML inference service. Dual-Sequence ReRanker, MoE. Python ecosystem is best for ML models. ONNX runtime for inference. Pre-computed, refreshed every 15 min. |
| Dynamic Pricing   | 3015 | PostgreSQL, Redis, ML  | 50          | 2        | Yes (ML + scoring) | No               | Not hot → Not safety → CPU-bound → Go         | Go                   | Stage 2 | CPU-bound: demand forecast + competitor pricing + inventory. XGBoost regressor. Go goroutines for parallel feature fetch. Inspired by DoorDash DeepRed.      |
| Ratings & Reviews | 3016 | PostgreSQL             | 50          | 2        | No                 | No               | Not hot → Not safety → Discovery/CRUD → TS    | TypeScript           | Current | Append-only CRUD. Low throughput. Rating aggregation with decay weights is lightweight.                                                                      |
| Analytics         | 3006 | ScyllaDB, PostgreSQL   | 50 (async)  | 3        | No                 | No               | Not hot → Not safety → Discovery/CRUD → TS    | TypeScript           | Current | Async only via Redpanda consumer. Never on hot path. Time-series writes, no CPU-bound work.                                                                  |
| Support           | 3009 | PostgreSQL, OpenSearch | 30 (agent)  | 2        | No                 | No               | Not hot → Not safety → Discovery/CRUD → TS    | TypeScript           | Current | Ticket CRUD + OpenSearch queries. Reads order/payment state but never mutates. Admin endpoints.                                                              |
| Experiment        | 3030 | PostgreSQL, Redis      | Low         | 2        | No                 | No               | Not hot → Not safety → Discovery/CRUD → TS    | TypeScript           | Current | A/B assignment via Statsig SDK. No experiment metadata touches hot path. CRUD for experiment config.                                                         |

### Ecosystem Domain (3 services)

| Service            | Port | Data Stores          | Est. req/s | SLA Tier | CPU-bound?         | Safety-critical? | Decision Path                                 | Language   | Stage   | Justification                                                                                                                                                         |
| ------------------ | ---- | -------------------- | ---------- | -------- | ------------------ | ---------------- | --------------------------------------------- | ---------- | ------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| B2B Supply Chain   | 3021 | PostgreSQL           | Low        | 3        | No                 | No               | Not hot → Not safety → Ecosystem/CRUD → TS    | TypeScript | Current | Order-to-delivery for restaurant supplies. Inventory forecasting shared ML. Low-traffic B2B domain.                                                                   |
| Quick Commerce     | 3022 | PostgreSQL, Redis    | Moderate   | 2        | No                 | No               | Not hot → Not safety → Ecosystem/CRUD → TS    | TypeScript | Current | Shared delivery matching + rider network with core domain. Mostly CRUD for separate dark-store fleet.                                                                 |
| Content Moderation | 3025 | PostgreSQL, ML model | Low        | 2        | Yes (ML inference) | Yes (regulatory) | Not hot → Not safety → Safety-critical → Rust | Rust       | Stage 3 | Auto-flagging: profanity, spam, violent content. CIPA/IT Act compliance. Rust's sandboxed execution for ML inference via WASM. Image hashing for duplicate detection. |

### Non-Domain Services

| Service                 | Language        | Note                                                                                                             |
| ----------------------- | --------------- | ---------------------------------------------------------------------------------------------------------------- |
| API Gateway (:3000)     | TypeScript      | Kong + custom middleware. Thin reverse proxy. Same-language as all downstream TS services simplifies middleware. |
| Temporal Server (:7233) | Go (upstream)   | Runs as-is. WerOne writes workflow activities in service-native language per service.                            |
| Redpanda / Kafka        | —               | Infrastructure. No service code.                                                                                 |
| Typesense (:8108)       | Rust (upstream) | Single Rust binary. No WerOne code.                                                                              |
| OpenSearch (:9200)      | Java (upstream) | Runs as-is.                                                                                                      |

---

## 10. Risk Register

| Risk                                                       | Likelihood | Impact | Mitigation                                                                       |
| ---------------------------------------------------------- | ---------- | ------ | -------------------------------------------------------------------------------- |
| Bun ecosystem fragmentation                                | Medium     | Medium | Stay on Node 24 LTS until Anthropic roadmap clarifies                            |
| WASI 1.0 delay past 2027                                   | Medium     | Low    | WASM is Stage 4 — no dependency on it for core SLA                               |
| Go migration misses hot-path latency target                | Low        | Medium | Profile-first approach; canary deploy; rollback to TS                            |
| Rust hiring difficulty                                     | High       | High   | Start hiring Rust engineers now (4-6 month ramp-up); train existing TS engineers |
| TS 7 compatibility gap                                     | Low        | Low    | Parallel run TS 6 + TS 7 in CI; fix 74 known edge cases                          |
| CISA memory safety mandate becomes procurement requirement | Medium     | High   | Rust migration for payment/fraud/payout by Stage 3                               |
| AI coding assistant quality for Go/Rust behind TS          | Medium     | Low    | Cursor + Claude Code both support Go/Rust; quality gap closes monthly            |
