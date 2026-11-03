# Architecture Decision Records

**Last Updated:** 2026-10-22
**Status: Implemented** (index of decisions)

> **Supersessions (2026-07-25):** [ADR-003](./adr/003-pnpm-turborepo-monorepo.md) → [ADR-033](./adr/033-pnpm-workspaces-monorepo.md);
> [ADR-016](./adr/016-redpanda-event-bus.md) → [ADR-030](./adr/030-redpanda-event-bus.md);
> [ADR-017](./adr/017-typesense-search.md) → [ADR-029](./adr/029-typesense-product-search.md).
> Prefer canonical write-ups in `docs/adr/` over older index sections when they diverge.

> Every important decision logged. When you forget why you chose X over Y, this is where you look.
> ADR text may describe future systems; check [IMPLEMENTATION_STATUS.md](./IMPLEMENTATION_STATUS.md) for live code.

## Template

A formal ADR template is available at [`adr/TEMPLATE.md`](adr/TEMPLATE.md). It includes sections for Context, Decision,
Consequences, Alternatives Considered, and Migration Plan. Copy it for new records:

```bash
cp docs/adr/TEMPLATE.md docs/adr/NNN-your-title.md
```

Quick reference format:

```markdown
## ADR-XXX: Title

**Status:** Accepted | Superseded | Deprecated **Date:** YYYY-MM-DD **Last Updated:** YYYY-MM-DD **Author:** Name

### Context

What is the problem? What are the constraints?

### Decision

What did we decide?

### Consequences

What are the tradeoffs? What do we gain? What do we lose?

### Alternatives Considered

| Option | Reason for Rejection |
| ------ | -------------------- |
| ...    | ...                  |

### Migration Plan (if applicable)

1. Shadow → 2. Feature flag rollout → 3. Cleanup
```

## ADR-001: Firebase over Custom WebSocket Infrastructure

**Status:** Superseded by ADR-020 **Date:** 2026-03-15 (superseded 2026-07-17) **Canonical write-up:** [`docs/adr/001-firebase-websocket.md`](./adr/001-firebase-websocket.md)

### Context

Faltu requires real-time state propagation to 5 mobile apps simultaneously — order state, rider location, stock
updates. Building a custom WebSocket layer requires:

- Connection management across unstable mobile networks
- Reconnection logic with state reconciliation
- Horizontal scaling of WebSocket servers
- Client-side SDK for all 5 apps

### Decision

Use Firebase Firestore listeners for real-time sync. Firebase Auth for authentication across all app surfaces.

### Consequences

- **Gain:** Zero infrastructure for real-time. Sub-second updates out of the box. Auth with phone OTP built in.
- **Lose:** Cost scales with read/write volume (not connections). At ~10k concurrent sessions, Firestore becomes
  expensive.
- **Migration path:** Stage 2 replaces Firestore listeners with WebSocket push layer (Pub/Sub). Firebase Auth stays.

## ADR-002: Append-Only Order Events over Direct State Mutation

**Status:** Accepted **Date:** 2026-03-15

### Context

Order state transitions are the most critical data in the system. Direct `UPDATE orders SET status = X` destroys the
OrderEvent audit trail. Financial settlement requires knowing exactly when each transition happened and who triggered it.

### Decision

State transitions append a new row to `order_events` (called `history` in Prisma). The `orders.status` column is updated
as a cache but the OrderEvent log is the source of truth.

### Consequences

- **Gain:** Full OrderEvent audit trail. Support can replay any order's history. Payout reconciliation has timestamps. Compliance
  is provable.
- **Lose:** Slightly more complex query pattern (join with history). Extra DB writes per transition.
- **Invariant:** This is enforced by the AGENTS.md auditor (check #9). Direct UPDATE on order status fails CI.

## ADR-003: pnpm Monorepo with Turborepo

**Status:** Superseded by ADR-033 **Date:** 2026-03-15 **Canonical write-up:** [`docs/adr/033-pnpm-workspaces-monorepo.md`](./adr/033-pnpm-workspaces-monorepo.md) · historical: [`docs/adr/003-pnpm-turborepo-monorepo.md`](./adr/003-pnpm-turborepo-monorepo.md)

### Context

5 mobile apps + 10 services + 10 shared packages. Code sharing is mandatory (types, API layer, utils). Options: polyrepo
with published packages, Nx monorepo, Turborepo + pnpm.

### Decision

Turborepo for task orchestration + pnpm workspaces for dependency management. Single lockfile. `pnpm@10.33.0` pinned.

### Consequences

- **Gain:** Single `pnpm install`. Shared packages linked without publishing. Turborepo caches builds across workspaces.
  CI caching is trivial.
- **Lose:** Large repo. IDE indexing is slower. Every shared package change has blast radius across all consumers.
- **Enforcement:** `npm` and `yarn` are treated as production incidents. Auditor check #1 enforces toolchain.

## ADR-004: RTK Query as Sole Data Fetching Layer

**Status:** Accepted **Date:** 2026-03-20 **Canonical write-up:** [`docs/adr/004-rtk-query-data-fetching.md`](./adr/004-rtk-query-data-fetching.md)

### Context

Multiple data fetching approaches were being used: raw `fetch`, Firestore direct reads from UI components, custom hooks
with `useState`. This created cache incoherence — the buyer app would show stale order data because one component used
Firestore and another used REST.

### Decision

All data fetching goes through RTK Query in `@faltu/api`. No raw `fetch`. No raw Firestore reads in UI components. RTK
Query manages cache invalidation via a tag system.

### Consequences

- **Gain:** Single cache. Optimistic updates work correctly. Error normalization is centralized. Retry logic is
  consistent.
- **Lose:** More boilerplate per endpoint. Firestore real-time listeners need to be bridged into RTK Query (streaming
  queries).
- **Enforcement:** Auditor checks #4 (Firestore in UI) and #5 (raw fetch) fail CI on violations.

## ADR-005: Paisa Arithmetic for Financial Calculations

**Status:** Accepted **Date:** 2026-03-25 **Canonical write-up:** [`docs/adr/005-paisa-arithmetic.md`](./adr/005-paisa-arithmetic.md)

### Context

JavaScript floating-point arithmetic produces `0.1 + 0.2 = 0.30000000000000004`. In financial calculations, this leads
to settlement discrepancies. Razorpay uses paisa (1 INR = 100 paisa) internally.

### Decision

All monetary values stored and computed as integers in paisa. Display conversion to rupees happens only at the UI layer.
The auditor checks for float arithmetic on financial paths.

### Consequences

- **Gain:** Zero rounding errors. Settlement math is exact. Razorpay amounts align without conversion.
- **Lose:** Every monetary display needs `amount / 100` conversion. Confusion risk for new developers.
- **Enforcement:** Auditor check #8 (financial floats) flags float operations near monetary variables.

## ADR-006: Razorpay over Stripe for Indian Market

**Status:** Accepted **Date:** 2026-03-15 **Canonical write-up:** [`docs/adr/006-razorpay-payments.md`](./adr/006-razorpay-payments.md)

### Context

Indian q-commerce requires UPI (dominant payment method), RuPay cards, and net banking. Stripe's India coverage was
limited at the time of decision. Razorpay is the market leader for Indian payment processing.

### Decision

Razorpay as the PaymentProvider. Webhook-driven payment confirmation. At-least-once delivery from Razorpay requires
idempotent handlers.

### Consequences

- **Gain:** Full UPI support. Strong Indian market coverage. Well-documented webhook system.
- **Lose:** Vendor lock-in to Razorpay API. International expansion requires adding Stripe as a second gateway.
- **Architecture:** Payment service uses a gateway abstraction (`getGateway()`) to allow future multi-gateway support.

## ADR-007: Structured Logging over console.log

**Status:** Accepted **Date:** 2026-04-01 **Canonical write-up:** [`docs/adr/007-structured-logging.md`](./adr/007-structured-logging.md)

### Context

`console.log` in production bundles: (a) leaks PII (order details, phone numbers), (b) bypasses structured log pipeline,
(c) breaks log-based alerting, (d) is invisible to observability tools.

### Decision

All logging through `@faltu/resilience` `StructuredLogger`. Required fields: `correlationId`, `service`, `level`,
`event`. `console.log` is banned outside dev.

### Consequences

- **Gain:** Structured JSON logs. Correlation ID tracing across services. PII scrubbing. Alert-compatible format.
- **Lose:** More verbose logging calls. Developer friction during debugging (can't just `console.log`).
- **Enforcement:** Auditor check #7 (console calls) flags violations at CRITICAL/HIGH severity.

## ADR-008: Inclusion of Restaurant Partners (Aggregator Model)

**Status:** Accepted **Date:** 2026-05-02 **Author:** Antigravity **Canonical write-up:** [`docs/adr/008-restaurant-partners.md`](./adr/008-restaurant-partners.md)

### Context

Faltu's initial model was focused on 10-minute grocery delivery via company-owned dark stores. To expand selection and
GMV, we are pivoting to a hybrid model that includes third-party Partners. This introduces two major challenges:

1. **Loss of Control:** Unlike dark stores, restaurant prep time is variable and not under Faltu's direct operational
   control.
2. **State Machine Complexity:** The order flow must now accommodate "cooking" (PREPARING) as well as "picking"
   (PICKING).

### Decision

Expand the `partner-app` to support restaurant fulfillment. Update the `Catalog` service to handle menu
management and the `Order` service state machine to be inclusive of preparation steps.

### Consequences

- **Gain:** Rapidly expanded product selection (food). Increased order frequency. Higher GMV potential.
- **Lose:** 10-minute SLA is harder to defend with 3rd-party kitchens. Increased logistics complexity (prep-time
  estimation needed in Logistics service).
- **Risk:** Brand dilution if food delivery times exceed the "10-minute promise". Mitigation: strict geofencing (1-2km)
  for restaurant orders.

## ADR-009: Buyer-App Upgrade Sprint — Performance, Security & Real-Time Improvements

**Status:** Accepted **Date:** 2026-07-05 **Canonical write-up:** [`docs/adr/009-buyer-app-upgrade.md`](./adr/009-buyer-app-upgrade.md)

### Context

The buyer-app had accumulated technical debt across four dimensions:

1. **Performance:** `FlatList` (no view recycling), `react-native` `Image` (no caching/priority loading), legacy
   `Animated` (JS thread animations causing jank).
2. **Security:** Missing API timeout, hardcoded rider/order mock data, PAN/CVV collected in-app (PCI violation), string
   comparison for webhook signatures (timing attack), missing Razorpay webhook middleware, no crash monitoring.
3. **Real-time:** Mock WebSocket using `setInterval` instead of actual Firestore listeners — location/order tracking was
   fake in production builds.
4. **Dead code:** 28 orphaned `.js`/`.ts` dual files from partial migration, unused selectors, stale imports.

### Decisions

1. **FlashList v2 over FlatList** — Replace all 11 FlatList instances with `@shopify/flash-list` v2.0.2. FlashList
   provides native view recycling (5× FPS). v2 removes `estimatedItemSize` in favor of native auto-measurement.
2. **expo-image over RN Image** — Replace all 17 `react-native` `Image` instances with `expo-image`. Gains: disk
   caching, priority loading, reduced memory pressure.
3. **Reanimated 4.x over Legacy Animated** — Replace 5 legacy `Animated` usages with `react-native-reanimated` 4.x
   UI-thread animations. 13 unused animation helpers purged.
4. **Firestore onSnapshot over Mock WebSocket** — Replace simulated `setInterval` socket with real Firestore
   `onSnapshot` listener. Maintains same `.on()`/`.off()` API surface.
5. **Zero card data in-app** — Remove all PAN/CVV/expiry form state from `AddPaymentMethodModal`. Card entry delegated
   entirely to Razorpay SDK. PCI DSS 4.0 compliance requires no raw card data in the app bundle.
6. **expo-secure-store for tokens** — Auth tokens persisted via `expo-secure-store` (hardware-backed keystore). Web
   fallback to `sessionStorage`.
7. **crypto.timingSafeEqual for signatures** — Replace string comparison in `WebhookOrchestrator` with
   `crypto.timingSafeEqual`. Prevents timing side-channel attacks on Razorpay webhook signatures.
8. **Sentry for crash monitoring** — `@sentry/react-native@^6.5.0` (not deprecated `sentry-expo`). Conditional init
   based on `EXPO_PUBLIC_SENTRY_DSN` env var.
9. **Dead code deletion** — 28 `.js`/`.ts` dual files and unused `orderSelectors.ts` deleted. Metro/TS resolver handles
   `.ts` resolution; explicit `.js` imports were already purged.

### Consequences

- **Gain:** List rendering performance improved ~5×. Image memory usage reduced. Animations run on UI thread (no JS
  thread jank). Real-time order/rider tracking now works in production. PCI compliance for card data (no PAN/CVV in app
  bundle). Production crash visibility via Sentry. Timing-safe webhook validation in backend.
- **Lose:** FlashList v2 native auto-measurement may cause brief initial layout shifts on complex list items. Removing
  card form means cards can only be saved during Razorpay checkout flow, not from settings. Sentry DSN must be
  configured per environment. 28 deleted `.js` files may break local branches that still reference them.
- **Out of scope:** PrivacySecurityScreen stubs (account deletion, 2FA, etc.), Android SMS Retriever API, EtaCalculator
  test refactoring — remain as feature TODOs.

## ADR-010: Order Status Codec (sole map across SM / Prisma / types)

**Status:** Accepted **Date:** 2026-07-09 **Canonical write-up:**
[`docs/adr/010-order-status-codec.md`](./adr/010-order-status-codec.md)

### Context

Order status exists in three dialects (state machine SCREAMING_SNAKE, Prisma PascalCase, `@faltu/types` enums). Soft
defaults to `Created` hide corruption. Kitchen substeps (Picking/Packing) must not explode the state machine.

### Decision

1. Status Codec lives in `@faltu/db` (deepen `orderStatusMaps.ts`; do not move package).
2. Public interface: `toDbStatus`, `fromDbStatus`, `toTypesOrderStatus`, `OrderStatusCodecError` only — no raw map
   exports.
3. Unknown status throws (hard-fail).
4. Read-collapse: DB Picking|Packing → SM `PREPARING`. Write-collapse: SM `PREPARING` → DB `Preparing` only.
5. API types preserve kitchen detail via `toTypesOrderStatus`.

### Consequences

- **Gain:** Locality of mapping policy; safe OrderEvent audit trail; one seam for Order Port and HTTP.
- **Lose:** Callers must not pass unvalidated free-text statuses into the codec.
- **Do not re-suggest:** Moving codec into OSM package, or adding SM PICKING/PACKING, without product need (see ADR file
  alternatives).

## ADR-011: Payment Webhook Idempotency (apps/backend/payment runtime)

**Status:** Accepted **Date:** 2026-07-09 **Canonical write-up:**
[`docs/adr/011-payment-webhook-idempotency.md`](./adr/011-payment-webhook-idempotency.md)

### Context

Compose runs `apps/backend/payment`, which used `Payment.upsert` without event-level dedup. `ProcessedWebhook` existed
in schema but was unused on the runtime path. Razorpay is at-least-once.

### Decision

1. Home: `apps/backend/payment` only (Compose runtime).
2. Webhook proof: `IdempotencyService.executeOperation` + `ProcessedWebhook` + atomic `$transaction` with `Payment`.
3. Client intake (`/checkout`, `/initiate`, `POST /`): `initiatePayment` + IdempotencyService +
   `Payment.idempotencyKey` + P2002 race recovery.
4. Stay on `Payment` dialect with create-on-miss; block CONFIRMED regression.
5. No Order notify this PR.

### Consequences

- **Gain:** Money-safe webhook on the path that actually runs; lights up ProcessedWebhook; shared idempotency seam.
- **Lose / follow-ups:** Client intake race, Order reconciliation, dual-home kill remain separate PRs.

## ADR-012: Delete root `services/` dual-home tree

**Status:** Accepted **Date:** 2026-07-09 **Canonical write-up:** [`docs/adr/012-delete-services-dual-home.md`](./adr/012-delete-services-dual-home.md) **Inventory:**
`docs/archive/services-legacy-inventory-2026-07-09.md` (archive removed 2026-10)

### Context

Root `services/**` was deprecated and not in workspace/Compose/gate, but still held ~116 TS files. Agents and audits
often edited or greenticked that tree while Compose ran `apps/backend/*`.

### Decision

1. Delete root `services/` from the working tree (git history retains all files).
2. Document unique modules in the archive inventory for on-demand re-port.
3. Never re-add `services/` to pnpm workspace or Compose.

### Consequences

- **Gain:** Single backend home for agents; dual-home trap closed; audits only see `apps/backend`.
- **Lose:** Some engines existed only under `services/` (batch dispatch, settlement, etc.) — re-port from git when
  needed; thin `apps/backend` shells may lack that logic until ported.

---

## ADR-015: Modular Monolith First — Extract on Measured Thresholds

**Status:** Accepted **Date:** 2026-07-17 **Canonical write-up:** [`docs/adr/015-modular-monolith-first.md`](./adr/015-modular-monolith-first.md)

### Context

The architecture's target state defines ~30 microservices across 3 domains. Implementing all from day one creates:
operational overhead (25+ Docker images, deployment pipelines, monitoring dashboards), debugging complexity
(distributed tracing across 25+ hops), and development friction (every cross-service change requires coordinated deploys).

### Decision

Ship Stage 1 as a **modular monolith** at `apps/backend/monolith/` with domain modules in `packages/modules/*/`.
**As of 2026-07-24 three modules are mounted:** order, payment, inventory (see [IMPLEMENTATION_STATUS.md](./IMPLEMENTATION_STATUS.md)).
Each module maintains the 5-file layering pattern (`types.ts`, `validators.ts`, `repository.ts`, `service.ts`,
`routes.ts`) and runs in a single Express process. Extract a module into its own service only when measured thresholds
are hit (see [ADR-043](adr/043-single-language-mvp.md)):

| Threshold        | Metric                                                         | Action                                 |
| ---------------- | -------------------------------------------------------------- | -------------------------------------- |
| Latency          | Module causes p99 > 200ms for unrelated paths                  | Extract to isolate resource contention |
| Cache pressure   | Module's cache invalidation rate > 100/s affects other modules | Extract to separate cache pool         |
| Queue depth      | Module's event backlog > 100K messages                         | Extract to scale independently         |
| Team autonomy    | Two teams need independent deploys for same module             | Extract to separate deploy pipeline    |
| Resource profile | Module needs different CPU/memory scaling                      | Extract to independent resource pool   |

### Consequences

- **Gain:** Faster development velocity in early stages. Single-process debugging. No distributed tracing overhead until
  extraction is actually needed. All ~30 target services remain in the **extraction backlog** — extraction is planned, not
  accidental.
- **Lose:** Deployment isolation requires extra engineering when extraction triggers are hit. Monolith scaling is binary
  (scale all or nothing) until first extraction.
- **Pattern sources:** Swiggy's evolution (monolith → 130+ services), DoorDash's monolith decomposition, 2026 CNCF
  survey showing 42% of orgs consolidating microservices back into modular monoliths.

---

## ADR-016: Redpanda over Apache Kafka for Event Bus

**Status:** Superseded by ADR-030 **Date:** 2026-07-17 **Canonical write-up:** [`docs/adr/030-redpanda-event-bus.md`](./adr/030-redpanda-event-bus.md) · historical: [`docs/adr/016-redpanda-event-bus.md`](./adr/016-redpanda-event-bus.md)

### Context

Event bus is the backbone of async communication. Requirements: at-least-once delivery, partition-based scaling, Kafka
API compatibility, tiered storage to S3, low operations overhead.

### Decision

Use **Redpanda** (C++ Kafka-compatible event streaming platform) as the primary event bus for Stages 1-2. Migrate to
Apache Kafka in Stage 3 only if Kafka Streams or the connector ecosystem becomes a hard requirement.

### Consequences

- **Gain:** No JVM dependency (single C++ binary). 2-5x throughput per node vs Kafka. No ZooKeeper/KRaft to manage.
  Sub-3ms p99 latency. Same Kafka API — producers and consumers use standard Kafka clients. Tiered storage to S3
  built-in.
- **Lose:** No Kafka Streams support. Smaller connector ecosystem. Less community and tooling compared to Apache Kafka.
- **Decision rule:** Redpanda for event bus and CDC consumption. Apache Kafka only if Kafka Streams topology processing
  is needed.

---

## ADR-017: Typesense over Elasticsearch for Product Search

**Status:** Superseded by ADR-029 **Date:** 2026-07-17 **Canonical write-up:** [`docs/adr/029-typesense-product-search.md`](./adr/029-typesense-product-search.md) · historical: [`docs/adr/017-typesense-search.md`](./adr/017-typesense-search.md)

### Context

Product catalog search requires: full-text search with typo tolerance, geo-distance filtering, relevance scoring,
sub-100ms p95 latency, and minimal operational overhead.

### Decision

Use **Typesense** (Rust-based search engine) for product and store search. Use **OpenSearch** (Apache 2.0 licensed) for
log analytics and support ticket search. Elasticsearch is not used — its Java overhead, complex operations, and BSL/SSPL
licensing are not justified for product search.

### Consequences

- **Gain:** Typesense delivers ~20ms p99 query latency, built-in typo tolerance (best-in-class), minimal ops (single
  binary, no JVM), and 256MB minimum RAM. OpenSearch provides ELK-compatible log analytics with Apache 2.0 licensing (no
  licensing concerns).
- **Lose:** Typesense has weaker clustering than Elasticsearch. OpenSearch lacks some Elasticsearch premium features.
  Migration from the documented Elasticsearch path requires updating CDC pipelines and query patterns.
- **Hybrid search architecture:** BM25 lexical search + Qwen2 semantic embeddings fused via RRF(k=60). Typesense handles
  lexical retrieval; a separate HNSW ANN index handles semantic retrieval.

---

## ADR-018: App-Layer Patterns First; Defer Service Mesh to Stage 3

**Status:** Accepted — Deferred **Date:** 2026-07-17 (amended 2026-07-20) **Canonical write-up:** [`docs/adr/018-app-layer-patterns-defer-service-mesh.md`](./adr/018-app-layer-patterns-defer-service-mesh.md)

### Context

As the service footprint grows, the platform needs traffic management, observability, fault injection (chaos
engineering), and multi-domain isolation. A service mesh (Kuma/Istio/Linkerd) adds significant operational complexity
suitable only when scaling past ~20 services.

### Decision

**Do not adopt a service mesh in Stage 1-2.** Use app-layer patterns instead:

| Concern | App-Layer Pattern | Mesh Alternative (Stage 3+) |
|---|---|---|
| Traffic management | Express reverse proxy + round-robin DNS | Kuma multi-mesh |
| Fault injection | opossum circuit breaker + nock mock layer in tests | Kuma HTTP 503 injection |
| mTLS | GCP VPC firewall + service account tokens (Stage 2) | Kuma built-in mTLS |
| Observability | OpenTelemetry + Prometheus client per service | Kuma + Prometheus |

If the team grows past 20 services and multi-domain isolation becomes necessary, evaluate Kuma vs Istio at that point.

### Consequences

- **Gain:** No mesh operational overhead in MVP. Same reliability guarantees from app-layer patterns. Faster debugging
  (no sidecar to trace through).
- **Lose:** No built-in fault injection for chaos engineering (must inject at the HTTP client layer). No automatic
  mTLS between services until Stage 2+.
- **Avoided:** Premature infrastructure complexity. Team can focus on product logic, not mesh configuration.

---

## ADR-019: LLM-Powered Features Across Search, Fraud, and Recommendations

**Status:** Accepted **Date:** 2026-07-17 **Canonical write-up:** [`docs/adr/019-llm-features-search-fraud-recs.md`](./adr/019-llm-features-search-fraud-recs.md)

### Context

Q-commerce search, fraud detection, and recommendations have traditionally used separate ML models and rule-based
systems. LLMs now enable a unified semantic understanding layer that improves all three domains simultaneously.

### Decision

Incorporate LLMs (self-hosted via vLLM/TGI) across three tiers:

1. **Search & Discovery:** Qwen2 two-tower model for query-document embeddings. Query classification via Llama 3-8B
   (Zepto QCL pattern). Hybrid search fusion (BM25 + vector ANN via RRF).
2. **Fraud & Safety:** LLM-augmented anomaly detection over transaction sequences. GPS spoofing detection combining
   rule-based filters + LLM reasoning.
3. **Recommendations:** Transformer-centered GenRec model (PyTorch v2, Uber Eats pattern). Mixture of Experts ranking
   with learned gating per user cohort.

### Consequences

- **Gain:** Single semantic model serves multi-vertical search (food, groceries, B2B). LLM reasoning improves fraud
  detection accuracy beyond rule-based systems. Generative recommendations capture nuance that CF misses.
- **Lose:** LLM inference adds latency (mitigated by pre-computation + caching). Self-hosting requires GPU
  infrastructure. Model update frequency requires MLOps pipeline.
- **Infrastructure:** Self-hosted vLLM/TGI for inference. Feast feature store for training data. Biweekly model
  retraining with automated quality gates.

---

## ADR-020: 5-Layer Real-Time Sync Stack over Firestore Listeners

**Status:** Accepted **Date:** 2026-07-17 **Canonical write-up:** [`docs/adr/020-5-layer-realtime-sync.md`](./adr/020-5-layer-realtime-sync.md)

### Context

Firestore `onSnapshot` listeners work for MVP but don't scale beyond ~10K concurrent sessions. Read costs dominate at
scale, and Firestore has no service-side streaming support.

### Decision

Replace Firestore listeners with the 5-layer sync stack proven by DoorDash, Swiggy, and Blinkit:

```
Layer 1: Distributed State Machine — OCC with version/condition expressions per entity
Layer 2: Transactional Outbox — same-DB-tx write → CDC via Debezium → Redpanda
Layer 3: WebSocket Fan-Out — cross-node pub/sub via Redis Pub/Sub
Layer 4: Client-Side Resilience — sequence numbers + delta sync on reconnect
Layer 5: Protocol Choice — WebSocket for GPS, SSE for status, gRPC for internal
```

### Consequences

- **Gain:** Predictable cost (WebSocket connections vs Firestore read ops). Sub-100ms end-to-end latency. Service-side
  streaming (services can consume events directly). Connection lifecycle management (reconnect, resync, heartbeat, stale
  detection).
- **Lose:** Operational complexity of managing WebSocket gateway nodes. Connection state management (50K
  connections/node → 10-20 gateway nodes at peak). Client SDK changes across all 5 apps.
- **Protocol decision matrix:** WebSocket for bidirectional (rider tracking + order cancellation), SSE for
  unidirectional (Buyer status updates), gRPC streams for internal service communication.

---

## ADR-021: AI Shopping Assistant — Multi-Prompt State Graph

**Status:** Accepted **Date:** 2026-07-18 **Canonical write-up:**
[`docs/adr/021-ai-shopping-assistant.md`](./adr/021-ai-shopping-assistant.md)

### Context

Faltu needs an AI-native shopping assistant that converts free-text intent ("quick dinner for two under ₹500") into a
purchasable cart in under 5 seconds. Single-shot LLM calls hallucinate items and prices; rule-based bundles cannot
handle novel queries.

### Decision

7-stage state graph alternating LLM (Qwen2) and deterministic stages: Plan → Retrieve → Judge → Constrain → Select →
Assemble → Refine. Per-stage timeouts, graceful cold-start degradation to keyword-only search, probabilistic
substitution engine (60% semantic + 30% price + 10% brand).

### Consequences

- **Gain:** LLM handles ambiguity without hallucinating prices/inventory. Deterministic guardrails guarantee real prices
  and stock. Cold start safe — no single point of failure.
- **Lose:** 7-stage graph complexity. Hard budget limits may truncate complex queries. Substitution engine requires
  embedding index.
- **Risk:** Bad plan → garbage downstream. Mitigation: schema validation + range checks on plan output.

---

## ADR-022: ScyllaDB over Apache Cassandra for Time-Series Data

**Status:** Accepted **Date:** 2026-07-18 **Canonical write-up:**
[`docs/adr/022-scylladb-over-cassandra.md`](./adr/022-scylladb-over-cassandra.md)

### Context

Faltu needs a time-series database for rider location (50M writes/day), analytics events (5M writes/day), and dispatch
logs (1M writes/day). Cassandra was the incumbent choice, but JVM overhead, GC pauses, and tuning complexity are
concerns for a 3-person SRE team.

### Decision

Use ScyllaDB (C++, Cassandra-compatible). No JVM/GC, sub-5ms p99 writes, linear scaling without tuning, built-in tiered
storage to S3. Three-node cluster per city region, RF=3.

### Consequences

- **Gain:** Sub-5ms p99 writes. Linear scaling with node count. No GC tuning. Tiered storage to S3.
- **Lose:** Smaller ecosystem vs Cassandra. DataStax enterprise tools are Cassandra-only. NUMA-aware deployment
  required.
- **Cassandra migration is safe:** Same CQL API — only a connection string change. ScyllaDB holds only append-only
  time-series data (no updates/deletes), matching its strengths.

---

## ADR Numbering Map

New ADRs are filed as individual files in `docs/adr/`. This table maps between the legacy `DECISIONS.md` numbering and
the file-based system:

| DECISIONS.md | File | Title |
| --- | --- | --- |
| ADR-001 | `docs/adr/001-firebase-websocket.md` | Firebase over Custom WebSocket Infrastructure |
| ADR-002 | `docs/adr/002-order-state-machine.md` | Append-Only Order Events over Direct State Mutation |
| ADR-003 | `docs/adr/003-pnpm-turborepo-monorepo.md` | pnpm Monorepo with Turborepo |
| ADR-004 | `docs/adr/004-rtk-query-data-fetching.md` | RTK Query as Sole Data Fetching Layer |
| ADR-005 | `docs/adr/005-paisa-arithmetic.md` | Paisa Arithmetic for Financial Calculations |
| ADR-006 | `docs/adr/006-razorpay-payments.md` | Razorpay over Stripe for Indian Market |
| ADR-007 | `docs/adr/007-structured-logging.md` | Structured Logging over console.log |
| ADR-008 | `docs/adr/008-restaurant-partners.md` | Inclusion of Restaurant Partners (Aggregator Model) |
| ADR-009 | `docs/adr/009-buyer-app-upgrade.md` | Buyer-App Upgrade Sprint — Performance, Security & Real-Time Improvements |
| ADR-010 | `docs/adr/010-order-status-codec.md` | Order Status Codec (sole map across SM / Prisma / types) |
| ADR-011 | `docs/adr/011-payment-webhook-idempotency.md` | Payment Webhook Idempotency (apps/backend/payment runtime) |
| ADR-012 | `docs/adr/012-delete-services-dual-home.md` | Delete root `services/` dual-home tree |
| ADR-013 | `docs/adr/013-service-layering-pattern.md` | Service Layering Pattern |
| ADR-014 | `docs/adr/014-deterministic-eta.md` | ETA Engine — Weighted Ensemble |
| ADR-015 | `docs/adr/015-modular-monolith-first.md` | Modular Monolith First — Extract on Measured Thresholds |
| ADR-016 | `docs/adr/016-redpanda-event-bus.md` | Redpanda over Apache Kafka for Event Bus |
| ADR-017 | `docs/adr/017-typesense-search.md` | Typesense over Elasticsearch for Product Search |
| ADR-018 | `docs/adr/018-app-layer-patterns-defer-service-mesh.md` | App-Layer Patterns First; Defer Service Mesh to Stage 3 |
| ADR-019 | `docs/adr/019-llm-features-search-fraud-recs.md` | LLM-Powered Features Across Search, Fraud, and Recommendations |
| ADR-020 | `docs/adr/020-5-layer-realtime-sync.md` | 5-Layer Real-Time Sync Stack over Firestore Listeners |
| ADR-021 | `docs/adr/021-ai-shopping-assistant.md` | AI Shopping Assistant — Multi-Prompt State Graph |
| ADR-022 | `docs/adr/022-scylladb-over-cassandra.md` | ScyllaDB over Apache Cassandra for Time-Series Data |
| ADR-023 | `docs/adr/023-passkey-first-authentication.md` | Passkey-First Authentication |
| ADR-024 | `docs/adr/024-bff-token-management.md` | BFF Pattern for Token Management |
| ADR-025 | `docs/adr/025-dpop-sender-constrained-tokens.md` | DPoP for Sender-Constrained Tokens |
| ADR-026 | `docs/adr/026-authorization-rbac-abac-rebac.md` | Three-Layer Authorization (RBAC + ABAC + ReBAC) |
| ADR-027 | `docs/adr/027-session-manager.md` | Dedicated Session Manager Service |
| ADR-028 | `docs/adr/028-scim-enterprise-provisioning.md` | SCIM 2.0 Enterprise Provisioning |
| ADR-029 | `docs/adr/029-typesense-product-search.md` | Typesense for Product Search |
| ADR-030 | `docs/adr/030-redpanda-event-bus.md` | Redpanda as Event Bus |
| ADR-031 | `docs/adr/031-postgresql-primary-oltp.md` | PostgreSQL as Primary OLTP |
| ADR-032 | `docs/adr/032-react-native-expo-mobile.md` | Platform Split — Mobile (Expo/React Native) + Web (React) |
| ADR-033 | `docs/adr/033-pnpm-workspaces-monorepo.md` | pnpm Workspaces Monorepo |
| ADR-034 | `docs/adr/034-microservice-decomposition.md` | 25-Service Microservice Decomposition |
| ADR-035 | `docs/adr/035-temporal-saga-orchestration.md` | Temporal for Saga Orchestration |
| ADR-036 | `docs/adr/036-api-gateway-architecture.md` | API Gateway Architecture |
| ADR-037 | `docs/adr/037-redis-session-cache.md` | Redis as Session/Cache Layer |
| ADR-038 | `docs/adr/038-firebase-auth-identity.md` | Firebase Auth as Identity Foundation |
| ADR-039 | `docs/adr/039-geospatial-index-strategy.md` | Geospatial Index Strategy — H3 + GeoHash |
| ADR-040 | `docs/adr/040-map-matching-strategy.md` | Map Matching Strategy — Valhalla + OSRM Fallback |
| ADR-041 | `docs/adr/041-location-ingestion-pipeline.md` | Location Ingestion Pipeline |
| ADR-042 | `docs/adr/042-typescript-express-foundation.md` | TypeScript/Express as Foundational Runtime |
| ADR-043 | `docs/adr/043-single-language-mvp.md` | Single-Language MVP (TypeScript) |
| ADR-044 | `docs/adr/044-prisma-migrate-database-first.md` | Prisma Migrate with Database-First Strategy |
| ADR-045 | `docs/adr/045-refund-ledger.md` | Refund ledger (`Refund` rows) as the money-out audit trail |

| ADR-046 | `docs/adr/046-restaurant-partner-operations-parity.md` | Restaurant Partner Operations and Growth Parity |

**Note:** New ADRs are filed as individual files in `docs/adr/`. The `DECISIONS.md` file serves as the index and
contains legacy ADRs that predate the file-based system.

1. Copy the template above
2. Assign the next ADR number
3. Fill in Context, Decision, Consequences
4. Submit as part of the PR that implements the decision
5. Reference the ADR number in code comments where relevant
