**Status:** Partial

# Swiggy Architecture Patterns — Evidence and Faltu Adaptation

## Purpose and limits

This document records publicly documented Swiggy engineering patterns that are relevant to Faltu's grocery/quick-commerce and restaurant-delivery workflows. It is not a reverse-engineered Swiggy system design, a claim about current private internals, or a mandate to copy Swiggy's stack.

Evidence is dated. Older Swiggy Bytes posts describe selected systems at the time they were written; the 2026 articles describe particular current initiatives, not the complete platform architecture. Swiggy's full service graph, private API contracts, schemas, cloud topology, source code, current dispatch algorithms and operational thresholds remain unknown unless published directly.

## 1. Publicly documented facts

### 1.1 Pre-order serviceability is part of delivery operations

Swiggy's December 16, 2020 serviceability article states that the delivery system participates before checkout. It describes filtering pickup outlets by geography, computing route distance, balancing incoming demand against available delivery partners, predicting fulfilment time and deciding whether the outlet should be orderable. The serviceability check is used in home/listing/search/menu/cart/checkout experiences. [Source](https://medium.com/swiggy-bytes/what-serviceability-means-at-swiggy-c94c1aad352a).

Swiggy's June 28, 2021 high-scale serviceability article describes a component flow including geo-filtering, distance calculation, leg-time predictions, locality stress, graceful degradation, serviceability decision and surge calculation. It notes that this evaluation must run at multiple pre-order touchpoints. [Source](https://medium.com/swiggy-bytes/designing-the-serviceability-platform-at-swiggy-for-high-scale-part-1-751a631f0379).

**Implication:** discovery cannot promise outlets that the delivery network cannot reasonably fulfil. Eligibility and promise should be revalidated as the user moves toward order creation.

### 1.2 Locality stress and graceful degradation

Swiggy's September 5, 2021 serviceability article describes locality stress states implemented as finite-state machines, state changes propagated to dependent systems through webhooks with retry behavior, and a more granular hyperlocal stress calculation based on delivery-partner distribution around pickup locations. It also describes prediction fallback using lighter statistical models when its prediction platform is unavailable. [Source](https://medium.com/swiggy-bytes/designing-the-serviceability-platform-at-swiggy-for-high-scale-part-2-ab20365fbc23).

**Implication:** do not switch a whole city or zone from fully available to fully unavailable at one threshold. Capacity-aware degradation can preserve reliable nearby orders while avoiding new promises that will probably be missed.

### 1.3 Fault isolation, bounded latency and retry discipline

Swiggy's November 24, 2021 resilience article describes more than 400 microservices in production at that time, with more than 130 in the order-fulfilment path. It discusses blackouts versus brownouts, circuit breakers, graceful degradation and the risk of retry storms when retry frequency and counts are not bounded. It explicitly frames service-level availability and P99 latency as design constraints. [Source](https://medium.com/swiggy-bytes/designing-resilient-microservices-part-1-6a72fe964759).

A related March 15, 2021 engineering overview describes high-fanout serviceability computations, per-customer/outlet latency pressure and peak/off-peak demand variation. [Source](https://medium.com/swiggy-bytes/engineering-challenges-at-swiggy-430dea6c86a3).

**Implication:** dependency failure policy, cache behavior, timeout budgets and retry budgets are product concerns when they sit on checkout, tracking or partner workflows.

### 1.4 Picker batching is an operations optimisation, not a default

Swiggy's July 10, 2024 Instamart article describes batching similar orders when picker capacity is constrained. Its illustrated model uses item category/location similarity, order item count, weight, bill value, predicted ready time, picker availability and delay cost. The article reports a batch cap of two in that model to control operational confusion and packing errors. [Source](https://medium.com/swiggy-bytes/optimizing-the-picking-process-to-enable-faster-deliveries-for-instamart-93de0fe9d819).

**Implication:** batch picking may reduce repeated aisle travel, but only when the staffing and item-similarity conditions support it. Do not copy the cap or algorithm without Faltu-specific data and operational testing.

### 1.5 ETA is stage-aware, regional and continually evaluated

Swiggy's May 22, 2023 ETA article describes four distinct ETA stages: order-to-assignment, first mile, pickup wait and last mile, with refreshed predictions using stage-specific operational signals. [Source](https://medium.com/swiggy-bytes/how-ml-powers-when-is-my-order-coming-part-i-4ef24eae70da).

Its October 7, 2026 article describes probabilistic ETA predictions, regional/cohort calibration, compliance and bias metrics, shadow-mode evaluation and counterfactual comparison. It explains that customer-level A/B tests can contaminate one another when treatment and control users share a finite delivery-partner pool. [Source](https://medium.com/swiggy-bytes/solving-regional-consistency-of-delivery-eta-with-a-deep-probabilistic-framework-8d82d6abdf41).

**Implication:** a single static ETA or citywide buffer can hide local bias. Begin with leg-level timestamps and transparent baseline estimates; advance to probabilistic models only when data volume, calibration and operational ownership justify them.

### 1.6 Search intent can be model-assisted, but model output needs validation

Swiggy's October 28, 2026 Instamart search article describes routing exact product queries to traditional search and situational/natural-language queries to an LLM query-understanding layer. It distinguishes broad queries, narrow queries and unshoppable questions. It describes validating model-generated attributes/expansion against catalog metadata and inventory, deterministic category reconstruction, semantic-cache prefilters for negation and numeric differences, diversity-aware result interleaving, bounded latency and graceful partial results. [Source](https://medium.com/swiggy-bytes/search-that-gets-you-inside-instamarts-llm-powered-search-b95b6a93ed60).

**Implication:** a model should interpret shopper intent, not invent catalog structure, stock, price or product facts. Exact search should remain fast and deterministic; ambiguous AI-assisted search needs catalog-grounded verification and fallback.

### 1.7 Role-app architecture and poor-network operation

Swiggy's November 13, 2019 Delivery Partner app article documents a client design that separated UI rendering from long-running background/location/storage work, used a server → native storage → Redux/UI data flow, and discussed state-machine/pub-sub behavior, lazy sync, bounded retries and poor-network continuity. This is a dated design write-up and must not be treated as proof of Swiggy's current app implementation. [Source](https://medium.com/swiggy-bytes/architecture-and-design-principles-behind-the-swiggys-delivery-partners-app-4db1d87a048a).

**Implication:** role apps are operational clients, not thin forms. For Faltu, local storage can support continuity, but the server remains authoritative for order state, money, stock and permissions. Offline commands need durable pending state, idempotency, server acknowledgement, bounded retry, conflict handling and explicit recovery UI. Rider/picker flows also need design for process death, background location, permission revocation, battery/network limits, stale GPS and duplicate/out-of-order events. Do not copy Swiggy's historical native/Redux stack; solve the same class of problem using Faltu's current Expo/React Native architecture and measured device constraints.

### 1.8 Publicly observable commerce journeys and operating actors (2026 review)

Swiggy's official business description separates two relevant delivery journeys:

- **Food Delivery:** customer searches and discovers restaurants, browses menus, places and pays for an order, then tracks delivery. Restaurant partners receive and prepare the order; delivery partners deliver it. This is a public product-level description, not an internal service map. [Swiggy — Our Businesses](https://www.swiggy.com/corporate/our-business/).
- **Instamart:** customers browse grocery/household assortment; merchant partners' orders are processed through dark stores and delivered by delivery partners. The FY2024–25 annual report describes a broadening assortment and dark-store network; its numbers are a dated historical snapshot, not current Faltu targets. [Swiggy Annual Report FY2024–25](https://www.swiggy.com/corporate/wp-content/uploads/2025/07/Swiggy-Annual-Report-FY-2024-25.pdf).
- **Public transactional surfaces:** Swiggy's 2024 prospectus describes food discovery/listing, restaurant partner page, billing/payment, live tracking and support; its food transactional flow also distinguishes customer charges, restaurant settlement components and delivery-partner fees. [Swiggy RHP, October 28, 2024](https://www.swiggy.com/corporate/wp-content/uploads/2024/10/Swiggy-Limited-RHP-Final-Filing-Version-October-28-2024.pdf).
- **Public developer workflow:** Swiggy's developer portal documents Food search → menu → cart → place order → track and Instamart product search → cart → checkout → track. This confirms the externally exposed commerce sequence, not Swiggy's private implementation or every in-app edge case. [Swiggy Builders Club developer docs](https://mcp.swiggy.com/builders/developers/).
- **Dark-store operating scale:** Swiggy's Q3 FY2026 shareholder letter describes 1,136 active dark stores across 131 cities and 4.8 million sq. ft. at Q3 FY2026. Treat this as a dated company-reported operating snapshot, not a benchmark for Faltu's Bihar-first launch density. [Q3 FY2026 Shareholder Letter](https://www.swiggy.com/corporate/wp-content/uploads/2026/01/Q3-FY2026-Shareholder-letter.pdf).

#### Workflow map for Faltu learning

| Actor / surface | Observable or publicly documented journey | Faltu engineering owner(s) |
|---|---|---|
| Buyer — restaurant delivery | Address/serviceability → restaurant discovery/search → menu/item availability → cart/quote → payment → partner acceptance/preparation → rider assignment → pickup/drop → support | Mobile UX or Web Frontend; Serviceability & Marketplace; Order Lifecycle; Payments & Ledger; Dispatch & Routing; Support Resolution |
| Buyer — grocery/quick commerce | Address/serviceability → product/category/search → stock-aware cart/quote → payment → store auto-accept → pick/shortage/substitution → pack → rider handoff → delivery → support | Mobile UX or Web Frontend; Serviceability & Marketplace; Order Lifecycle; Payments & Ledger; Commerce Fulfilment; Dispatch & Routing; Support Resolution |
| Restaurant partner / kitchen | Store hours and item availability → receive order → accept/reject → preparation progress → ready for pickup → handoff → operational issue/payout follow-up | Web Frontend or Mobile UX; Serviceability & Marketplace for menu eligibility; Order Lifecycle for canonical acceptance/status; Commerce Fulfilment for operational readiness; Payments & Ledger for settlement |
| Brand / merchant / dark-store team | Assortment representation/sellability → stock counts/reservation → replenishment/receiving → picklist → item scan/pick → shortage/substitution → pack → rider handoff → stock reconciliation | Commerce Fulfilment; Serviceability & Marketplace for sellability; Order Lifecycle for commercial transitions |
| Delivery partner | Eligibility/onboarding (Faltu implementation status must be verified; rider-onboarding package is not mounted in the current monolith) → availability/online state → order offer/acceptance → pickup navigation → pickup confirmation → drop navigation/proof → COD/earnings/payout → support | Dispatch & Routing; Order Lifecycle; Payments & Ledger; Support Resolution; Mobile Platform; Product Architect + Backend & Data for any unimplemented onboarding workflow |
| Support / admin / operations | Case triage → buyer/order context → authoritative timeline → resolution or escalation → refund request through controlled authorization → audit/closure; operational controls for serviceability/store/dispatch | Support Resolution; Order Lifecycle; Payments & Ledger; Serviceability & Marketplace; Dispatch & Routing; Security; Web Frontend/Mobile UX |
| Platform / reliability | Event and state consistency → queue/provider failure → bounded retries/fallback → monitoring → reconciliation and incident recovery | Backend & Data; DevOps; QA; Security; relevant domain owner |

#### Facts, inferences and unknowns

**Faltu repository gap (not a Swiggy claim):** the partner-parity audit describes a merchant-onboarding portal as absent; the module inventory lists `rider-onboarding` as not imported by the current monolith composition. Do not imply production-ready onboarding/KYC from package names or target documents. Use Product Architecture and bounded Backend & Data ownership only after approval policy, identity, document retention, tenant scope and data ownership are designed.

- **Fact:** Swiggy publicly describes the Food and Instamart participants and the buyer-level transaction sequences cited above.
- **Fact:** its public filings describe separate financial flows to restaurant partners and delivery partners, and its public developer docs expose search/cart/order/track capabilities for Food and Instamart.
- **Inference for Faltu:** role-based apps need distinct operational states and permissions. Restaurant human acceptance/preparation is not the same workflow as dark-store auto-accept/picking; rider assignment and payment/refund truth remain separate domains.
- **Inference for Faltu:** support is a separate domain because Faltu already has a mounted support module, durable case/message records, order-event timeline composition and a support-case refund authorization gate. Support must not own refund execution.
- **Unknown:** Swiggy's current private service graph, database schemas, dispatch/assignment algorithms, staff tooling, partner acceptance timers, refund rules, fraud thresholds, exact operational SLAs and internal admin console implementation are not established by these public pages. Do not invent or attribute such internals to Swiggy.

Faltu must not copy Swiggy's unrelated verticals (Dineout, table reservations, events, Genie, or other services). The relevant reference boundary is restaurant delivery plus grocery/quick commerce.

## 2. What is verified in Faltu's current repository

Repository facts below are based on the branch source/docs inspected for this change; they describe Faltu, not Swiggy.

- **Architecture:** Faltu composes an Express modular monolith through `apps/backend/monolith/src/server.ts`, with domain packages under `packages/modules/*`. Cross-domain effects are injected through the composition root; sibling domain modules must not import one another.
- **Catalog/search:** `packages/modules/catalog` has PostgreSQL search and an optional Typesense path, store-scoped and global catalog search, category/brand/price filters, in-stock handling and simple co-purchase/popularity recommendations. The documentation does not establish an LLM search pipeline.
- **Dispatch:** `packages/modules/dispatch` documents H3 resolution-9 nearest-rider lookup, availability/location freshness, a weighted rider score, offers/assignment, surge, stuck-order reoffers and offline-rider sweeps. Verify current runtime wiring and test coverage before claiming a specific matching feature is live.
- **ETA and map matching:** `packages/modules/eta` has a Valhalla seam with haversine fallback. `packages/modules/map-match` has a Valhalla trace-route seam and fail-open behavior when no provider/tiles are available. The dispatch module documentation and map-match documentation differ on which pieces are integrated; this must be reconciled against `server.ts` and tests before implementation.
- **Inventory/fulfilment:** the inventory documentation describes a partial StockSlot model and exported reserve/release/consume helpers; order creation injects stock operations through the monolith composition root. Do not infer full FEFO, picker batching or a complete warehouse-management system from package presence.
- **Order lifecycle:** `packages/modules/order` owns the canonical state machine, order service/repository and append-only order events; payment, inventory and dispatch effects are composed around it. Preserve that ownership and do not add a parallel order status graph.
- **Risk and analytics:** a rule-based `risk-engine`, analytics validation and event-bus packages exist. Their presence does not establish a production ML training/serving platform.

The module inventory and implementation-status documents are navigation aids; current code, mounted routes, tests and runtime wiring are the authority.

## 3. Faltu architecture decisions

| Swiggy pattern | Faltu decision | Adoption |
|---|---|---|
| Serviceability before order placement | Add a bounded serviceability decision across existing catalog/store/geo/capacity seams; revalidate at checkout/order creation | **Adopt as design principle; implement incrementally** |
| Locality/hyperlocal stress degradation | Start with transparent deterministic thresholds and manual override; add hysteresis and recovery to prevent flapping | **Test after measuring capacity and delays** |
| Stage-aware ETA | Instrument order-to-assignment, first mile, prep/pick wait and last mile separately; expose confidence/fallback behavior internally first | **Adopt baseline now; test customer-facing refinements** |
| Circuit breakers, retry budgets, graceful fallback | Apply to external Typesense/Valhalla/PSP/webhook dependencies with operation-specific fallback rules | **Adopt where dependency exists** |
| Picker batching | Use item/rack similarity, picker availability, order size/weight and promised-ready time; begin with a small controlled experiment | **Test; do not copy Swiggy's k=2 as a fixed rule** |
| LLM intent search | Retain exact search; add AI interpretation only after local query taxonomy and catalog metadata are ready; validate outputs deterministically | **Defer/test behind a bounded feature flag** |
| Probabilistic ETA/online ML platform | Requires reliable event capture, sufficient history, calibration and operational support | **Defer; do not build an ML platform yet** |
| Microservices at Swiggy scale | Keep Faltu's modular monolith and domain boundaries | **Do not copy** |

## 4. Agent ownership derived from these patterns

- `serviceability-marketplace-engineer`: pre-order catalog/search, outlet eligibility, location/travel promise, stock-aware discovery and demand/supply-aware serviceability.
- `dispatch-routing-engineer`: rider candidate pool, location freshness, assignment/offers, route/ETA legs and stuck/offline delivery recovery.
- `order-lifecycle-engineer`: canonical order state machine, events/timeline, acceptance SLA, idempotency, cancellation and cross-domain orchestration.
- `commerce-fulfillment-engineer`: grocery stock reservation, picking/substitution, packing, dark-store, supplier receiving and physical returns/restock; coordinate restaurant preparation/readiness through Order Lifecycle rather than creating a second order graph.
- `payments-ledger-engineer`: payment intents, tender, webhooks, refund execution, partner/rider payout and reconciliation.
- `analytics-experimentation-engineer`: regional serviceability/ETA/dispatch metrics, picker productivity, funnel/retention and marketplace-safe experiment design.
- `support-resolution-engineer`: buyer support-case lifecycle, case timeline, triage, escalation boundaries and case-scoped refund authorization; never owns order/payment/return truth.
- `qa-reliability`: independent cross-stage lifecycle, capacity, concurrency, fallback and failure testing.
- `devops-observability`: latency budgets, dependency health, retry/circuit-breaker/caching safety, CI/CD and cost.
- `rea-researcher`: authorized observation and source-led comparison; facts/inferences/unknowns kept separate.

These are role boundaries for one modular monolith, not separate deployed services. The lead must coordinate overlapping changes through one writer and the existing composition root.

## 5. Unknowns and explicit non-claims

- Swiggy's complete current 2026 microservice topology, service names, database models, broker configuration, cloud layout and internal APIs are not public in the sources used here.
- Public blog posts are not proof that Swiggy still runs every described design unchanged.
- Faltu's full pre-order serviceability decision is not yet established as a single canonical module in the inspected source; the serviceability role must first map current wiring and propose a bounded integration.
- Faltu's actual map provider availability, production traffic profile, picker staffing distribution, route quality, ETA calibration and marketplace unit economics are not established by repository code alone. They require local/staging/operational evidence.
- No recommendation here authorizes production changes, live money operations, new paid vendors, microservice extraction or collection of additional personal/location data.

## Sources

1. Swiggy Bytes, “What Serviceability means at Swiggy?”, Dec 16, 2020: https://medium.com/swiggy-bytes/what-serviceability-means-at-swiggy-c94c1aad352a
2. Swiggy Bytes, “Designing the Serviceability Platform at Swiggy for High Scale — Part 1”, Jun 28, 2021: https://medium.com/swiggy-bytes/designing-the-serviceability-platform-at-swiggy-for-high-scale-part-1-751a631f0379
3. Swiggy Bytes, “Designing the Serviceability Platform at Swiggy for High Scale — Part 2”, Sep 5, 2021: https://medium.com/swiggy-bytes/designing-the-serviceability-platform-at-swiggy-for-high-scale-part-2-ab20365fbc23
4. Swiggy Bytes, “A brief introduction to Engineering challenges at Swiggy”, Mar 15, 2021: https://medium.com/swiggy-bytes/engineering-challenges-at-swiggy-430dea6c86a3
5. Swiggy Bytes, “Designing Resilient Microservices — Part 1”, Nov 24, 2021: https://medium.com/swiggy-bytes/designing-resilient-microservices-part-1-6a72fe964759
6. Swiggy Bytes, “Optimising the picking process to enable faster deliveries for Instamart”, Jul 10, 2024: https://medium.com/swiggy-bytes/optimizing-the-picking-process-to-enable-faster-deliveries-for-instamart-93de0fe9d819
7. Swiggy Bytes, “Where is my order? — Part I”, May 22, 2023: https://medium.com/swiggy-bytes/how-ml-powers-when-is-my-order-coming-part-i-4ef24eae70da
8. Swiggy Bytes, “Solving Regional Consistency of Delivery ETA with a Deep Probabilistic Framework”, Oct 7, 2026: https://medium.com/swiggy-bytes/solving-regional-consistency-of-delivery-eta-with-a-deep-probabilistic-framework-8d82d6abdf41
9. Swiggy Bytes, “Search That Gets You: Inside Instamart's LLM-Powered Search”, Oct 28, 2026: https://medium.com/swiggy-bytes/search-that-gets-you-inside-instamarts-llm-powered-search-b95b6a93ed60
10. Swiggy Bytes, “Architecture and Design Principles Behind the Swiggy’s Delivery Partners app”, Nov 13, 2019: https://medium.com/swiggy-bytes/architecture-and-design-principles-behind-the-swiggys-delivery-partners-app-4db1d87a048a
