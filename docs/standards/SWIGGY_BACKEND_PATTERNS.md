**Status:** Partial

# Swiggy Backend Patterns — Public Evidence and Faltu Adaptation

**Research date:** 2026-11-07  
**Faltu source inventory reconciled:** 2026-11-13
**Scope:** Publicly documented backend architecture, commerce, fulfilment, event reliability, search and AI patterns relevant to Faltu's restaurant delivery and grocery / quick-commerce platform.

> This is a pattern translation, not a reverse-engineering claim about Swiggy's private systems. Public engineering articles are dated snapshots written for particular systems and scales. Do not infer current internal topology, exact technology choices or undocumented guarantees.

## Evidence standard

- **Publicly documented fact:** a dated claim or design described by Swiggy in a public engineering article.
- **Faltu source fact:** directly supported by the current repository source or an authoritative implementation document.
- **Faltu adaptation:** a design principle worth applying at Faltu's scale and within its accepted architecture.
- **Hypothesis:** a proposed improvement requiring measurements or tests.
- **Not established:** information the public evidence does not support.

## Public Swiggy backend patterns

### 1. Hyperlocal serviceability is a composite decision, not a radius check

**Publicly documented fact — Swiggy Bytes, 15 March 2021:** Swiggy described the home-page backend as computing an orderable set of serviceable restaurants using customer/restaurant proximity, road accessibility, traffic, delivery capacity around the restaurant, ETA, promotions and ranking. The article explicitly says the decision is more complex than radial distance and describes high per-customer/per-restaurant computation at Swiggy's then scale.

**Faltu adaptation:**
- Keep pre-order eligibility distinct from post-order rider assignment.
- Consider address quality, store coordinates/service area, store open/intake state, catalogue/menu visibility, grocery stock, travel-time evidence and local rider capacity where those signals are actually available.
- Revalidate critical eligibility and prices at checkout; discovery-time results can become stale.
- Keep restaurant menu availability distinct from grocery inventory-backed stock.
- Show uncertainty or inability to check when a dependency fails; do not turn an unknown serviceability result into either a false acceptance or a definitive out-of-zone verdict.

Do not copy Swiggy's historical scale numbers or build a separate service for every input. Faltu's actual catalog, config, eta, dispatch and cart contracts must be traced before changing this flow.

Source: https://medium.com/swiggy-bytes/engineering-challenges-at-swiggy-430dea6c86a3

### 2. Parallelism needs a failure budget

**Publicly documented fact — Swiggy Bytes, 24 November 2021:** Swiggy discussed high fan-out and parallel dependency calls in its microservice environment, blackouts and brownouts, circuit-breaker-based fault detection, dependency latency budgets and graceful degradation. It reported more than 400 production microservices and 130+ on the order-fulfilment path at that time; these are historical counts, not a target architecture for Faltu.

**Faltu adaptation:**
- Parallelize independent reads only when it reduces critical-path latency and the dependencies can absorb the extra concurrency.
- Put explicit deadlines and bounded concurrency around provider/DB/network work. Avoid unbounded fan-out or large Promise.all batches.
- Identify which dependencies are optional and which define correctness.
- Degrade recommendations, personalization or non-essential presentation when safe.
- Fail closed or return a clear retryable error for authorization, price, stock, order state, payment/refund truth and serviceability when their authoritative source is unavailable.
- Measure p50/p95/p99 and failure rates before adding circuit breakers or adaptive timeout complexity; test recovery as well as failure detection.

Source: https://medium.com/swiggy-bytes/designing-resilient-microservices-part-1-6a72fe964759

### 3. Logistics abstractions should model work explicitly

**Publicly documented fact — Swiggy Bytes, 15 February 2021:** Swiggy described moving from an order-centric delivery monolith to a logistics platform built around Task, Job, Job Leg and Trip concepts. A task represents work such as pickup, drop or photo capture; a job is a requested sequence of work; a job leg is a component executed by one delivery executive; a trip is an assigned task sequence. The article also describes multi-tenant, multi-service-line logistics as the motivation.

**Faltu adaptation:**
- Keep the commercial Order, physical fulfilment work, and rider assignment conceptually distinct.
- Preserve explicit pickup/drop/proof/exception steps and actor ownership instead of overloading one order status with every operational substate.
- The canonical order state machine remains the commercial source of truth. Dispatch and fulfilment may own their own local assignment/task data, but must coordinate transitions through approved interfaces.
- Do not build a generalized job/trip engine until Faltu has a measured use case such as multi-order batching, split legs or hub-and-spoke delivery. A simple pickup/drop workflow does not justify an abstraction framework.

Source: https://medium.com/swiggy-bytes/re-architecting-swiggys-logistics-systems-ddf301a29fa0

### 4. Event migrations can break consumers that were not part of the change

**Publicly documented fact — Swiggy Bytes, 30 October 2023:** Swiggy described a 95-minute outage originating in an Order Data Service event-topic migration. A feature flag intended to disable one Kafka topic's processing instead disabled all Kafka topic processing in that service. Delivery, CRM and vendor consumers stopped receiving order events. The postmortem says the regression was missed because testing concentrated on the migrated SQS/Kafka path and did not exercise other Kafka flows; rollback restored publishing.

**Faltu adaptation:**
- Before changing an event, enumerate every producer, channel/topic, consumer group and downstream workflow—not just the consumer being migrated.
- Scope feature flags narrowly; test enabled and disabled paths plus unaffected topics/consumers.
- Run system-level lifecycle regression before rollout and verify downstream event counts, not only producer logs.
- Use canary/shadow rollout only with explicit stop thresholds, observability and a tested rollback.
- Treat event publishing, replay and consumer health as operational concerns. A healthy broker or successful publish call does not prove partner, dispatch or support workflows received and processed the event.
- Keep synchronous order/payment truth in its owning transactional store. Do not make Redis Pub/Sub or an optional broker the only record that an order/payment transition occurred.

Source: https://medium.com/swiggy-bytes/behindthebug-breaking-the-event-pipeline-a-migration-gone-wrong-23ed215d6754

### 5. Search ranking should fit the request's latency and traffic shape

**Publicly documented fact — Swiggy Bytes, 10 April 2026:** Swiggy described autocomplete ranking inside OpenSearch using a fast first-stage retrieval followed by Learning-to-Rank rescoring of the top candidates. The article says autocomplete runs on every keystroke, has high throughput and targets sub-10ms ranking latency in its environment; the team avoided an external inference round-trip on that hot path.

**Faltu adaptation:**
- Keep exact product, restaurant, dish, brand, pack-size and filter retrieval deterministic and grounded in the current catalogue.
- Begin with the existing PostgreSQL path and optional Typesense adapter/fallback. Measure search latency, zero-result rate, relevance and query volume before adding a separate ranking service.
- If ranking complexity becomes justified, retrieve a bounded candidate set first and rescore only that set.
- Do not add remote LLM calls to every keystroke. Keep expensive query understanding behind a deliberate route and budget.

Source: https://medium.com/swiggy-bytes/real-time-ml-ranking-in-autocomplete-part-1-3cdbbd44f85a

### 6. AI search output is a proposal that must be verified

**Publicly documented fact — Swiggy Bytes, 28 October 2026:** Swiggy described Instamart's LLM-powered search pipeline: an understanding call interprets query intent, parallel verification checks proposed terms/attributes against catalogue and inventory data, deterministic mappings rebuild category hierarchy, and guarded semantic caching rejects risky matches involving script, length, negation and numeric differences. It describes graceful partial results for non-critical failures while failing explicitly when core understanding fails.

**Faltu adaptation:**
- Treat the LLM as an intent parser, never as the catalogue, inventory or pricing authority.
- Validate every proposed product term, attribute, category and store against Faltu's actual catalogue, current store eligibility and stock.
- Use deterministic category mappings; do not let a model invent or rearrange canonical category hierarchies.
- Cache semantic interpretations only after strict checks for numbers, pack sizes, negation, script/language and query constraints.
- If a verified deterministic search fallback exists, use it when AI is unavailable. If the system cannot establish relevant results, return a truthful failure or no-result state.
- Faltu should defer this complexity until there is meaningful search volume, labelled relevance feedback and measured evidence that simpler search is inadequate.

Source: https://medium.com/swiggy-bytes/search-that-gets-you-inside-instamarts-llm-powered-search-b95b6a93ed60

### 7. AI may explain financial truth, not compute it

**Publicly documented fact — Swiggy Bytes, 29 May 2026:** Swiggy described delivery-partner support bots where deterministic code evaluates payout/incentive conditions, the LLM explains the result, and a validator checks generated amounts against authoritative tool output. The article describes multilingual presentation and human escalation for uncertain cases.

**Faltu adaptation:**
- Payment, refund, COD, tip, settlement, incentive and eligibility calculations remain deterministic domain logic.
- An assistant may explain a confirmed result using grounded data, with a validator and human escalation where appropriate.
- Do not allow a model to write money, change order state, determine refund eligibility or infer a financial amount from conversation.
- Keep LLM calls outside database transactions and behind explicit latency/cost budgets.

Source: https://medium.com/swiggy-bytes/explaining-every-rupee-how-we-built-reliable-llm-support-bots-for-delivery-partners-066c4f23e875

## Faltu backend facts and implications

The following points were inspected in the current feature branch. They describe repository evidence, not production deployment verification.

### Runtime and ownership

- ADR-015 and ADR-043 accept a TypeScript Express modular monolith for Stage 1. Separate services or language runtimes are deferred to measured extraction thresholds.
- apps/backend/monolith/src/server.ts is the HTTP composition root. It imports domain packages, constructs shared Redis/Prisma/provider dependencies, configures middleware and injects cross-domain operations.
- apps/backend/ws-gateway is a separate realtime fan-out process using the existing Redis pub/sub path.
- docs/modules/README.md records 24 package directories under `packages/modules/*`, of which 22 package namespaces are imported by the monolith. `rider-onboarding` is an unwired state-machine scaffold and `web-tokens` is a frontend package. Package presence/import does not prove a route is mounted or a feature is complete.
- Domain packages must not import sibling domain packages. Composition-root injection preserves the accepted boundary.

### Data and mutation semantics

- Prisma/PostgreSQL is the durable store for business records. Redis is used for specific TTL, cache, coordination, rate-limit and realtime contracts.
- The monolith defines a shared Redis idempotency adapter with a 24-hour TTL for selected mutation paths. The cart checkout documentation also describes a durable OrderCreationIdempotency record and quote fingerprint. Do not assume one idempotency mechanism is sufficient for all operations; inspect the exact path.
- The order module owns its canonical state machine and OrderEvent records. Payment and inventory side effects are injected from the composition root; the order module must not import their packages directly.
- The payment module documents a Payment/ProcessedWebhook/Refund ledger path, verified provider callbacks and idempotent refund reconciliation. Do not bypass that owner for payment effects.
- The cart module documents a buyer-bound, expiring checkout quote, price/fee/promo/stock revalidation and durable order-creation idempotency. Checkout must use server-derived totals, not client totals.
- The inventory module documentation describes a partial StockSlot implementation and reservation helpers; it explicitly does not establish a complete Redis hot path, FEFO picking engine or fully version-checked inventory ledger.
- Catalog search currently documents PostgreSQL search with optional Typesense when configured/healthy. That is not evidence that a large-scale ML ranking stack exists.

### Event and realtime caution

- docs/modules/event-bus.md describes Redis Pub/Sub, an optional Kafka/Redpanda mirror and event/analytics legs.
- The current monolith source creates the Kafka producer only when KAFKA_BROKER is configured. It publishes WebSocket broadcast messages to Redis and then mirrors them to the optional broker; analytics emission catches/logs failures as best effort.
- The code comments state that PostgreSQL/Redis remain authoritative when the optional broker is absent. Verify each specific event producer/consumer and any outbox worker before relying on it.
- Redis Pub/Sub is not a durable event log. Do not equate a publish return with confirmed downstream processing.

### API, security and operations

- Public HTTP contracts are maintained in docs/openapi.yml, docs/API.md and docs/API_CONTRACT_MATRIX.md; mounted handlers and validators remain the implementation authority when prose is stale.
- The repository uses authenticated server principals, role and store-scope checks, Zod validation, a shared AppError envelope, Pino logging and request identifiers. Verify each route's exact authorization rather than assuming a global middleware is sufficient.
- The monolith includes health/readiness, rate-limit, metrics, Redis and provider seams. These do not prove production SLOs or resilience under load.
- Schema work follows database-first Prisma migrations and additive expand/contract guidance in docs/DATA_MIGRATION.md. Tests must use the guarded disposable database.

## Faltu engineering decisions

| Area | Default for Faltu | Evidence required before increasing complexity |
|---|---|---|
| Service decomposition | Modular monolith + bounded domain packages | p99/resource isolation, queue/cache pressure or independent deploy need meeting ADR thresholds |
| Cross-domain calls | Composition-root injection | Real module boundary/resource reason for a separate process |
| Durable business state | PostgreSQL/Prisma | Measured evidence that another store is needed for a specific workload |
| Redis | Existing keyspace/TTL/cache/realtime contracts | Profiling and explicit consistency/expiry semantics |
| Events | Optional broker seam; synchronous correctness in domain transaction | Verified consumer fan-out, durable delivery/replay requirement, backlog and ops ownership |
| Search | PostgreSQL + optional Typesense adapter | Query-volume, latency, relevance and conversion evidence |
| Ranking/ML | Deterministic rules first | Sufficient labelled data, stable evaluation and measurable lift after serving cost |
| LLM search/support | Optional and bounded | Validated retrieval, safety checks, budget, fallback, human escalation and positive task outcome |
| Extraction/languages | TypeScript Stage 1 | ADR-015/043 thresholds and an operational owner |

## Backend implementation checklist

Before changing a backend path, the engineer should be able to answer:

1. Which domain owns the business fact, and where is that fact committed?
2. Which user/role/tenant is authorized, and what data is allowed to cross that boundary?
3. What are the transaction, concurrency and idempotency rules?
4. Which downstream APIs, consumers, workers and apps depend on this contract?
5. What happens if Postgres, Redis, broker, PSP, search provider or external routing provider is slow or unavailable?
6. Can the request be safely retried after an ambiguous timeout or process restart?
7. Are errors, metrics, request IDs and PII handling safe and actionable?
8. What API/schema/event compatibility and rollback path exists?
9. Which tests prove success, failure, race, replay and recovery?
10. What p50/p95/p99, throughput, cost or business metric would justify an optimization?

## What not to copy or assume

- Swiggy's hundreds of microservices, its broker choices or its historical scale numbers.
- A Kafka dependency for every event or an assumption of exactly-once delivery.
- A generalized logistics Job/Trip engine before Faltu needs multi-leg or batching behavior.
- Machine learning, vector search or LLM calls in request hot paths without data, budgets and measurable gains.
- A shared database/cache pattern across all domains without explicit ownership and consistency rules.
- An outbox, saga, dead-letter queue, replay service, circuit breaker or distributed tracing guarantee just because a document or package mentions it. Verify the actual producer/consumer/worker and runtime configuration first.

## Public sources

1. **Swiggy Bytes — Engineering challenges at Swiggy (15 March 2021).** Hyperlocal serviceability and home-feed computation at Swiggy's then scale.
   https://medium.com/swiggy-bytes/engineering-challenges-at-swiggy-430dea6c86a3
2. **Swiggy Bytes — Designing Resilient Microservices — Part 1 (24 November 2021).** Dependency blackouts/brownouts, circuit breakers, latency and graceful degradation.
   https://medium.com/swiggy-bytes/designing-resilient-microservices-part-1-6a72fe964759
3. **Swiggy Bytes — Re-Architecting Swiggy’s logistics systems (15 February 2021).** Task/job/job-leg/trip logistics model and multi-service-line motivation.
   https://medium.com/swiggy-bytes/re-architecting-swiggys-logistics-systems-ddf301a29fa0
4. **Swiggy Bytes — BehindTheBug: Kafka Under The Water (23 August 2022).** Kafka client metadata failure, retries and client recovery lessons.
   https://medium.com/swiggy-bytes/behindthebug-kafka-under-the-water-288c3d05b202
5. **Swiggy Bytes — Breaking the Event Pipeline: A Migration Gone Wrong (30 October 2023).** Event-topic migration, feature-flag blast radius and regression-test gaps.
   https://medium.com/swiggy-bytes/behindthebug-breaking-the-event-pipeline-a-migration-gone-wrong-23ed215d6754
6. **Swiggy Bytes — Real-time ML Ranking for Autocomplete: Deploying Learning-to-Rank inside OpenSearch (Part 1) (10 April 2026).** Latency-sensitive autocomplete, two-stage retrieval/rescoring and serving constraints.
   https://medium.com/swiggy-bytes/real-time-ml-ranking-in-autocomplete-part-1-3cdbbd44f85a
7. **Swiggy Bytes — Explaining Every Rupee: How We Built Reliable LLM Support Bots for Delivery Partners (29 May 2026).** Deterministic financial resolution, validated LLM explanation and escalation.
   https://medium.com/swiggy-bytes/explaining-every-rupee-how-we-built-reliable-llm-support-bots-for-delivery-partners-066c4f23e875
8. **Swiggy Bytes — Search That Gets You: Inside Instamart’s LLM-Powered Search (28 October 2026).** Intent understanding, catalogue/inventory validation, deterministic category mapping and bounded graceful degradation.
   https://medium.com/swiggy-bytes/search-that-gets-you-inside-instamarts-llm-powered-search-b95b6a93ed60

All Swiggy implementation details are attributed to the specific article/date above. They are not proof of Swiggy's complete or current private backend internals. Faltu decisions remain governed by its code, accepted ADRs, measurements and tests.
