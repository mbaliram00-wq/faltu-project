# Product Requirements Document

**Last Updated:** 2026-12-29
**Status:** Planned

> **Product boundary:** Faltu serves two commerce verticals only: grocery / quick commerce and restaurant food delivery. Dine-in, table booking, pharmacy, travel, rides, events and unrelated service verticals are out of scope.
>
> **Implementation authority:** Current behavior is defined by source code and [IMPLEMENTATION_STATUS.md](./IMPLEMENTATION_STATUS.md). This PRD does not certify any feature as implemented.
>
> Read the [Food and Grocery guide](ECOSYSTEM_SERVICES.md) for Swiggy's public examples, Faltu's implementation and checkout test results. The journeys below define product requirements.
>
> [Architecture](./ARCHITECTURE.md) · [API contract](./API.md) · [Roadmap](./ROADMAP.md) · [Documentation index](./README.md).

## 1. Product direction

Faltu is a Bihar-first hyperlocal commerce product. It helps buyers order everyday groceries and prepared food from serviceable local stores and restaurants, with fulfilment coordinated by the relevant store, partner, picker, kitchen and delivery operations.

The product objective includes fast, dependable delivery. The often-used **10-minute objective is a target, not a universal promise or measured SLO**. Do not display or market a guaranteed delivery time unless serviceability, capacity and production telemetry support that claim for the specific order.

The initial launch city, service areas, store coverage, operating hours, delivery fees and capacity limits require explicit product and operations approval. Do not infer them from old planning documents or hard-code a city based on historical PRD text.

## 2. Product principles

1. **Two verticals, distinct fulfilment:** grocery picking and restaurant preparation have different catalog, availability, preparation and handoff requirements.
2. **Local serviceability first:** show only stores and restaurants that can serve the buyer's selected delivery location under current operating constraints.
3. **Honest availability and ETA:** communicate unavailable items, closed outlets, capacity limits and uncertain delivery estimates clearly.
4. **Reliable money movement:** represent money in integer paisa; keep payment, refund, settlement and payout decisions server-authoritative.
5. **Operational visibility:** buyers, partners, store staff, riders, support and administrators need role-appropriate status and recovery paths.
6. **Low-end Android and variable networks:** prioritize responsive screens, recoverable requests, accessible controls and useful offline/error states.
7. **Measured simplicity:** do not add services, infrastructure or AI features without evidence of user value, operational ownership and acceptable unit economics.

## 3. Users and operational roles

| Role | Primary responsibility |
|---|---|
| Buyer | Discover serviceable groceries or restaurants, manage a cart, pay, track and raise an issue |
| Restaurant partner / kitchen staff | Maintain food availability, accept and prepare orders, hand orders to riders |
| Store / picker / packer staff | Maintain grocery availability, pick and pack items, report shortages and hand over orders |
| Rider | Receive eligible delivery work, collect orders, deliver and report exceptions |
| Support staff | Investigate order/payment/fulfilment issues and apply authorized resolutions |
| Manager / administrator | Monitor operations, manage access and configuration, investigate exceptions |
| Supplier | Support store replenishment and supplier workflows where implemented |

Role names describe product responsibilities, not a guarantee that a dedicated app or complete workflow exists. Check [MONOREPO.md](./MONOREPO.md) and [IMPLEMENTATION_STATUS.md](./IMPLEMENTATION_STATUS.md) for actual workspace and capability status.

## 4. Buyer journeys

### 4.1 Grocery / quick commerce

1. Confirm the delivery address and identify an eligible store. Show categories, product search and repeat purchases from that store's current catalogue.
2. Let the buyer compare the brand, pack size, unit price when available and selling price. Keep two 500 ml packs distinct from one 1 L pack, even when the total volume matches.
3. Check the requested quantity against available units and the buyer's own valid hold. If stock changes, identify the short line, offer a quantity edit or removal and show the revised total before confirmation.
4. After order confirmation, show picking, packing, pickup and delivery progress. If a picker reports a shortage, explain the affected quantity and any proposed replacement. A different brand or pack requires the buyer's agreement. If agreement is unavailable, keep the exception visible for resolution.
5. Let the buyer report a missing, damaged, expired or incorrect pack against the affected line. Show the recorded outcome and any confirmed financial adjustment separately.

### 4.2 Restaurant food delivery

1. Confirm the address. Let the buyer search by restaurant, cuisine or dish and see which outlet serves it. Distinguish a closed or paused kitchen from a failed availability check.
2. Show the current menu, portion information where supplied, applicable add-ons and the price of each selection. Keep differently customized servings distinguishable when quantities change.
3. Recheck the outlet's intake, dish visibility and active add-ons at quote and placement. If the kitchen withdraws a dish, explain which line changed and let the buyer edit the basket. A sellable dish must work without a grocery stock row.
4. Distinguish order placement, restaurant acceptance, preparation, food ready, rider pickup and delivery. For a refusal or timeout, show the actual order result and recovery options. While a cancellation awaits the kitchen's answer, keep showing the active order.
5. Let the buyer report missing dishes, wrong extras, food quality or delivery problems against the order. Keep the restaurant's decision separate from any payment resolution.

### 4.3 Shared buyer expectations

- Keep the selected destination when browsing the other service. Recheck eligibility and invalidate an old quote after an address change. A city-level listing alone cannot establish delivery to that address.
- Keep one outlet per basket. Before replacing a basket, explain what will be removed and let the buyer decline without losing items. If adding to the new basket fails, show the actual cart and a recovery action.
- Show quantities, item and add-on prices, delivery fees, discounts, tip, payment method and final total from a fresh quote. On expiry or a change, require review again. Apply the same checks to repeat purchases.
- For cash on delivery, distinguish an accepted order from collected cash. On a lost checkout response, recover the original order before offering another purchase.
- Explain when a store or restaurant is unavailable or outside the delivery area.
- Prevent duplicate payment/order effects through server-side idempotency appropriate to the operation.
- Preserve a clear distinction between pending, confirmed, failed and cancelled outcomes using the canonical order/payment contracts.
- Show loading, empty, error, retry, stale-data and offline states.
- Do not claim live tracking, push delivery, substitutions, partial fulfilment or refunds are available unless the current implementation status and API contract confirm them.

## 5. Operational journeys

### Restaurant partner and kitchen

The intended workflow covers menu/availability maintenance, order visibility, acceptance or rejection, preparation progress, ready-for-pickup handoff and operational issue reporting. Exact states and permitted actions must follow the canonical order state machine and implemented partner routes.

### Store, picker and packer

The intended workflow covers store-scoped catalog/stock visibility, picking, quantity verification, shortage reporting, packing and rider handoff. Inventory changes must use the authoritative inventory operations; a UI action or mock screen is not proof that stock has been committed.

### Rider

The intended workflow covers eligibility, availability, delivery offer handling, pickup, transit, proof/completion and exception reporting. Dispatch assignment, location access and order transitions must be authorized and server-controlled. Do not assume an onboarding or KYC workflow is live solely because a package or screen exists.

### Support, manager and administrator

These roles need scoped access to order investigations, payment/refund context, operational exceptions, configuration and audit history. Sensitive actions require explicit authorization, traceability and safe failure behavior. Do not promise automated refunds, payout execution or privileged overrides unless verified in current code and policy.

## 6. Cross-cutting requirements

| Area | Requirement |
|---|---|
| Serviceability | Resolve location, eligible vertical, outlet/store and delivery capacity before promising fulfilment |
| Catalog | Enforce store/restaurant scope and current availability at read and checkout boundaries |
| Cart and checkout | Revalidate price, quantity, availability, fees and eligibility server-side |
| Orders | Use the canonical state machine; preserve append-only order event history |
| Payments | Verify provider callbacks, authenticate webhooks and make processing idempotent |
| Money | Store and calculate integer paisa; format currency only at presentation boundaries |
| Inventory | Prevent oversell through authoritative transactional stock operations |
| Dispatch | Enforce rider/order eligibility and server-side assignment rules |
| Realtime | Treat PostgreSQL as durable business truth; Redis and WebSocket delivery are coordination/notification mechanisms, not a replacement for durable state |
| Security | Apply role- and resource-scoped authorization, rate limits, secret handling and audit trails |
| Privacy | Minimize personal/location data, restrict access and document retention before launch |
| Reliability | Handle retries, duplicate requests, provider timeouts, network loss and stale client state safely |
| Accessibility | Support readable contrast, scalable text, touch targets, screen readers and clear validation |
| Localization | Design for Bihar users and support Hindi and relevant regional-language experiences where actually implemented |

## 7. Product metrics and launch gates

The following are measurement requirements, not claims that targets are already achieved. Product and operations owners must approve numeric thresholds and baselines before launch.

| Metric | Measurement definition | Gate |
|---|---|---|
| Order completion | Successfully delivered orders / eligible confirmed orders | Establish baseline and approved target |
| Delivery duration | Confirmed order timestamp to delivery completion, segmented by vertical and service area | Report p50/p90/p95; approve a realistic service promise |
| Cancellation | Cancelled orders / eligible created orders, with reason breakdown | Establish baseline and owner-approved threshold |
| Payment reliability | Successful verified payment outcomes / valid payment attempts | Include pending, timeout, duplicate and webhook reconciliation |
| Food acceptance | Accepted orders / orders offered to restaurants | Break out refusals and timeouts by outlet and meal period |
| Food preparation | Time from restaurant acceptance to food ready | Report p50/p90 by outlet and meal period, with cancellations reported separately |
| Grocery fill rate | Original units picked divided by units requested, capping each line at its requested quantity | Report shortages and substitutions separately by store and pack |
| Grocery inventory accuracy | Share of audited packs whose physical count matches the recorded quantity at the time of the count | Report discrepancies by store and pack |
| Grocery picking and packing | Time from automatic store acceptance to packed | Report p50/p90 by store and basket size, with unresolved shortages counted separately |
| Dispatch reliability | Eligible orders assigned within the approved operating window | Segment by area, time and rider supply |
| Refund and settlement accuracy | Reconciled financial entries with no duplicate or unexplained movement | Zero unexplained ledger imbalance; prove with reconciliation |
| App performance | Cold start, screen responsiveness and crash-free sessions on representative Android devices | Set device-specific budgets and measure |
| Support quality | Resolution time, reopen rate and reason distribution | Establish baseline before automation |

A 10-minute delivery objective may be evaluated only for eligible service areas and order types with measured operational capacity. Do not aggregate grocery and restaurant results in a way that hides different fulfilment constraints.

## 8. Explicit non-goals

Faltu is not a general-purpose super-app. The following are excluded from this product scope:

- Dine-in discovery, table booking or restaurant reservations.
- Pharmacy or prescription fulfilment.
- Travel, ride-hailing, events or ticketing.
- Unrelated financial, social or utility marketplaces.
- New microservices, databases, message brokers, maps vendors or AI infrastructure without a documented Faltu-specific business and engineering case.

Future ideas belong in a clearly labeled proposal or roadmap entry and require product, engineering, security and operations review before becoming requirements.

## 9. Prioritization

Prioritize work in this order:

1. Correct and safe grocery and restaurant order lifecycles.
2. Serviceability, catalog, pricing, cart and checkout correctness.
3. Inventory, payment, refund, settlement and dispatch integrity.
4. Buyer, partner, store, rider, support and admin failure recovery.
5. Security, privacy, observability, accessibility and low-end Android reliability.
6. Unit economics, operational efficiency and measured conversion improvements.
7. Experiments and optional intelligence features only after their owners, costs, guardrails and success metrics are defined.

The [ROADMAP](./ROADMAP.md) is a planning artifact, not evidence of delivery. Reconcile every proposed milestone with [IMPLEMENTATION_STATUS.md](./IMPLEMENTATION_STATUS.md) before treating it as available.

## 10. Change control

A requirement is ready for implementation only when it has:

- A named product and engineering owner.
- A user problem and measurable outcome.
- Buyer and operational workflows, including failure and recovery paths.
- Authorization, privacy and financial implications.
- Acceptance criteria that can be tested.
- Explicit dependencies and rollout/rollback considerations.
- A source-backed implementation-status update when behavior changes.

For live behavior, source code and executed tests outrank this PRD. Keep API, environment, schema, operational and implementation-status documentation synchronized in the same change that alters those contracts.
