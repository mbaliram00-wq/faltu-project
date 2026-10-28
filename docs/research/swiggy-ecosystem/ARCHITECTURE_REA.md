# REA: Swiggy Architecture — Evidence-Based Research

**Research date:** 2026-10-28  
**Scope:** Food delivery, grocery/quick commerce, partner workflows, dispatch, rider app, payments, reliability, and AI commerce.  
**Status:** Initial architecture research. This is not a claim of access to Swiggy's private source code or production infrastructure.

## Executive summary

Public Swiggy engineering material describes:
- A microservices-based backend with hundreds of services at the time of the published 2021 article.
- High fan-out on customer-facing requests and the need to contain dependency failures.
- Shared hyperlocal e-commerce primitives across distinct business lines.
- Serviceability computed from more than straight-line distance: road access, traffic, travel time and nearby delivery capacity.
- Delivery-partner app architecture using a native synchronization layer, persisted state, events/pub-sub, and finite state machines.
- Public corporate disclosures describing data-driven demand forecasting, rider allocation, real-time tracking and reusable technology infrastructure.
- Publicly announced 2026 AI commerce interfaces, including MCP tools for Food and Instamart and multilingual voice-led commerce.

Historical statements are labelled with their publication dates. No published evidence reviewed here fully reveals the current Swiggy internal deployment graph, databases, event buses, API contracts, ranking model or service ownership.

## Evidence classification

- **VERIFIED PUBLIC:** Direct statement in Swiggy engineering / corporate publications or the public Swiggy GitHub repository.
- **OBSERVED PRODUCT:** Publicly available product or authorized app flow; supports user-facing behavior, not the backend implementation.
- **INFERENCE:** A technically plausible conclusion consistent with evidence, but not confirmed by Swiggy.
- **UNKNOWN:** Public evidence is insufficient.
- **FALTU VERIFIED:** A repo source file, test or evidence document in this repository supports a statement. This does not imply we ran that test during this research session.

## Primary sources

1. Swiggy Bytes, “A brief introduction to Engineering challenges at Swiggy”, 2021-03-15: https://medium.com/swiggy-bytes/engineering-challenges-at-swiggy-430dea6c86a3
   - VERIFIED PUBLIC (historical): Swiggy described hundreds of microservices, request fan-out, resilience and shared hyperlocal e-commerce primitives.
   - VERIFIED PUBLIC: serviceability accounts for road accessibility, traffic, travel time and available delivery capacity.
   - VERIFIED PUBLIC: food catalogue/pricing and fixed-inventory store flows have different fulfilment properties.

2. Swiggy Bytes, “Designing Resilient Microservices — Part 1”, 2021-11-24: https://medium.com/swiggy-bytes/designing-resilient-microservices-part-1-6a72fe964759
   - VERIFIED PUBLIC (historical): article stated 400+ services in production and 130+ in the fulfilment path at that time.
   - VERIFIED PUBLIC: dependency timeouts should account for observed latency distributions; enforce an end-to-end deadline so slow dependencies do not consume unlimited time.

3. Swiggy Bytes, “Architecture and Design Principles Behind the Swiggy’s Delivery Partners app”, 2019-11-13: https://medium.com/swiggy-bytes/architecture-and-design-principles-behind-the-swiggys-delivery-partners-app-4db1d87a048a
   - VERIFIED PUBLIC (historical): mobile synchronization layer coordinates server mutations with persisted storage and state update; events/pub-sub and finite state machines drive delivery-related UI events, device feedback, diagnostics and background activity.
   - This 2019 mobile design must not be represented as the exact current app implementation.

4. Swiggy prospectus, dated 2024-11-08: https://www.swiggy.com/corporate/wp-content/uploads/2025/01/Swiggy-Limited-Prospectus-Final-filing1.pdf
   - VERIFIED PUBLIC: Swiggy describes data-driven demand forecasting, rider allocation and earnings optimization, delivery-time reduction and real-time tracking.
   - Corporate descriptions are high-level capability statements, not implementation details.

5. Swiggy announcement, Builders Club / AI commerce, 2026-04-23: https://www.swiggy.com/corporate/press-release/swiggy-to-launch-builders-club-giving-developers-and-enterprises-access-to-its-ai-commerce-stack/
   - VERIFIED PUBLIC: announces developer-facing commerce capabilities across Food and Instamart, with MCP/API integrations and AWS Bedrock/AgentCore mentioned for Builders Club.
   - Do not infer that every core Swiggy backend service runs on this specific AI stack.

6. Swiggy + Sarvam multilingual voice-led commerce announcement, 2026-04-08: https://www.swiggy.com/corporate/press-release/swiggy-partners-with-sarvam-to-bring-indias-first-multilingual-voice-led-commerce-to-food-delivery-instamart-and-dineout/
   - VERIFIED PUBLIC: announced voice-led food and grocery discovery, ordering and checkout for Indian-language users.
   - This is evidence of a public initiative, not measured adoption, quality or unit economics.

7. Public Swiggy MCP manifest: https://github.com/Swiggy/swiggy-mcp-server-manifest
   - VERIFIED PUBLIC: public MCP tool surface describes Food and Instamart actions such as search, cart operations, checkout/order placement and order tracking.
   - Read the repository's current limitations and access restrictions before attempting integration. Do not probe or bypass protected endpoints.

## Evidence-based conceptual architecture

This is a conceptual view, not Swiggy's internal deployment diagram.

```text
Customer / partner / delivery-partner apps
                 |
                 v
     Public/API edge (exact topology UNKNOWN)
                 |
                 v
        Shared commerce capabilities
     - discovery and serviceability
     - catalog, pricing and promotions
     - order lifecycle and payment
     - partner/vendor management
     - delivery capacity and dispatch
     - tracking and customer communication
                 |
                 v
       Business-specific fulfilment
        /                         \
 Food: menu/order              Grocery: fixed stock
 kitchen/preparation           store picking/packing
        \                         /
                 v
       Delivery partner assignment
                 |
                 v
       Order tracking and closure
```

Public engineering evidence supports the shared-capabilities pattern and different fulfilment workflows. Exact service boundaries, databases, queues, caches, orchestration, data ownership and runtime infrastructure in current Swiggy remain UNKNOWN unless a source explicitly establishes them.

## Faltu comparison (repo review)

Repository reviewed: https://github.com/mbaliram00-wq/faltu-project  
Default branch at review: `master`  
Implementation truth: `docs/IMPLEMENTATION_STATUS.md` says source code wins over architecture documents.

### Faltu facts backed by repository files

- `README.md`, `docs/MONOREPO.md`: Stage 1 uses an Express modular monolith (port 3000), a separate WebSocket gateway (port 3001), PostgreSQL/Prisma and Redis.
- `packages/modules/order/src/state-machine.ts`: explicit order transition state machine.
- `packages/modules/inventory/src/service.ts`: inventory reservation uses a database transaction and conditional decrement, with idempotency support through operation keys.
- `packages/modules/dispatch/src/service.ts`: candidate location indexing, H3-related helpers, rider ranking, availability and offer/batch assignment capabilities.
- `packages/modules/order/src/access.ts`: role and store transition policy helpers, including rider assignment ownership.
- `docs/research/swiggy-ecosystem/E2E_TEST_PLAN.md`: describes integration journeys and records prior buyer-device evidence for one grocery journey; the document also reports unresolved Faltu UI / push-notification validation items.
- `docs/IMPLEMENTATION_STATUS.md`: explicitly states production requirements such as HTTPS, real PSP production setup, push, multi-region and alerting are incomplete.
- `docs/audit/swiggy-partner-auth-evidence.md`: historical evidence-backed note about phone/OTP partner flows and an earlier dispatch/device exercise. It is not proof that Swiggy uses Faltu's JWT/Redis design.

### Differences and recommended decisions

| Domain | Swiggy public evidence | Faltu repo fact | Recommended Faltu action |
|---|---|---|---|
| Backend topology | Public historical articles describe microservices and federated ownership | Modular monolith + WS gateway | KEEP modular monolith until measured independent scaling, deployment or isolation needs justify extraction |
| Serviceability | Considers roads, traffic, ETA and delivery capacity | Faltu has geo/ranking components; production traffic/model quality not proven | TEST with real Bihar-area road-time samples and delivery success rates; do not promise p95 10 minutes without measurements |
| Food and grocery | Shared commerce primitives, distinct fulfilment workflows | Order/inventory/catalog/dispatch modules and food/grocery E2E plans | KEEP shared primitives; preserve separate kitchen and picking state rules |
| Dispatch | Publicly described driver allocation and tracking capabilities | Ranking, H3/geo helpers, offers and watchdog documented | TEST location freshness, offer expiry, offline rider recovery, reassignment and oversubscription |
| Mobile reliability | 2019 public app design used sync/persistence/events/state machine | Expo app paths plus API and state-machine logic | TEST offline mutation handling, cache reconciliation, app restart, duplicate tap and stale status |
| Reliability | Swiggy publishes dependency deadline and resilience principles | Faltu has tests/idempotency/CAS in some domains; overall production controls incomplete | ADOPT bounded timeouts, fail-closed money transitions, idempotency and actionable alerts; measure before adding infrastructure |
| Data / search | Public article describes per-customer/per-restaurant computation; internals unknown | PostgreSQL default search; Typesense described as optional/prototype | TEST relevance and latency on real data; don't add a search service without a measured need |
| AI commerce | Public 2026 MCP and voice announcements | Faltu has AI seams/design documents, some not production-backed | TEST a read-only Hindi/Bhojpuri grocery/food assistant first; require server authorization and confirmation before cart/order/payment changes |
| Production readiness | Swiggy public disclosures describe scale-oriented operations; not a direct benchmark | Faltu's own status declares key production infrastructure incomplete | BLOCK production launch until security, money, notifications, monitoring, backup/restore and load tests are demonstrated |

## Prioritized work for Faltu

### P0: Correctness and safety
1. Verify every order state mutation uses server-side role, resource ownership, store scope and current rider assignment checks.
2. Ensure payment, refund, stock, COD and payout actions are idempotent under retries and concurrent requests.
3. Exercise the delivery proof and store-to-rider handover paths end-to-end before enabling gated features.
4. Review access tokens, refresh-token rotation, logout revocation, cookie CSRF and client-side token storage per app.

### P1: Operational reliability
1. Run buyer-to-kitchen/picker-to-rider-to-delivered E2E flows with actual app-driven mutation paths.
2. Inject dependency timeouts, Redis disconnects, delayed/duplicate PSP callbacks, lost location and expired rider offers.
3. Make notification/push failures visible, retriable and observable; do not mark push as verified without actual device delivery.
4. Measure p50/p95/p99 endpoint latency, order completion, stockout, failed delivery, dispatch time and refund reconciliation.

### P2: Scale only as needed
1. Add deadline propagation and bounded retry policies for downstream calls.
2. Add queue/event infrastructure only when measured workloads require asynchronous decoupling.
3. Extract a module to a service only after defining its owner, data boundary, SLO, deployment benefit and rollback plan.
4. Evaluate AI commerce through a permission-limited assistant that cannot bypass normal pricing, inventory, payment or order policies.

## Research gaps / next REA evidence to collect

- Live authorized Swiggy app walkthroughs for search/serviceability, checkout, tracking, partner acceptance, stockout/substitution, rider offer expiry, cancellation and refund.
- Capture date, app version, device/network, entry conditions, UI states, error and retry behavior; redact account and address data.
- Compare only observable behavior. Do not intercept private traffic, probe APIs, bypass controls or infer proprietary backend details from UI alone.
- For every conclusion, link either an official public source, timestamped observation, or exact Faltu code/test path.

## Bottom line

The transferable lesson is not “copy Swiggy's microservices.” It is: share stable commerce primitives, keep food and grocery fulfilment rules distinct, enforce authoritative order/money state, build resilient clients, instrument serviceability and dispatch, and scale only where evidence justifies cost and complexity.
